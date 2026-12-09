const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');

function makeStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
    values
  };
}

function createAuthHarness(initialConfig = {}) {
  const localStorage = makeStorage({
    'marklend-web-config': JSON.stringify(initialConfig)
  });
  const sessionStorage = makeStorage();
  const window = { location: { href: 'https://marklend.test/' } };
  const context = vm.createContext({
    window,
    localStorage,
    sessionStorage,
    URL,
    URLSearchParams,
    fetch: async url => ({
      ok: true,
      json: async () => url.includes('grant_type=password')
        ? { access_token: 'access-secret', refresh_token: 'refresh-secret', expires_in: 3600 }
        : url.includes('grant_type=refresh_token')
          ? { access_token: 'rotated-access-secret', refresh_token: 'rotated-refresh-secret', expires_in: 3600 }
          : {},
      text: async () => ''
    })
  });

  vm.runInContext(fs.readFileSync(path.join(root, 'public/web-bridge.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/src/api.js'), 'utf8'), context);
  context.client = vm.runInContext(
    'new SupaClient("https://supabase.test", "anon-public-key", {})', context
  );
  return { context, localStorage, sessionStorage, window };
}

test('non-remembered sign-in keeps tokens only in session storage and clears stale persisted tokens', async () => {
  const { context, localStorage, sessionStorage } = createAuthHarness({
    accessToken: 'old-access-secret',
    refreshToken: 'old-refresh-secret',
    rememberSession: true
  });

  await context.client.signIn('person@example.com', 'password', false);

  const persisted = localStorage.getItem('marklend-web-config');
  assert.doesNotMatch(persisted, /access-secret|refresh-secret/);
  assert.equal(sessionStorage.getItem('marklend-access-token'), 'access-secret');
  assert.equal(sessionStorage.getItem('marklend-refresh-token'), 'refresh-secret');
});

test('remembered sign-in persists the refreshable session', async () => {
  const { context, localStorage, sessionStorage } = createAuthHarness();

  await context.client.signIn('person@example.com', 'password', true);

  const persisted = JSON.parse(localStorage.getItem('marklend-web-config'));
  assert.equal(persisted.accessToken, 'access-secret');
  assert.equal(persisted.refreshToken, 'refresh-secret');
  assert.equal(sessionStorage.getItem('marklend-access-token'), null);
  assert.equal(sessionStorage.getItem('marklend-refresh-token'), null);
});

test('sign-out removes local and session credentials', async () => {
  const { context, localStorage, sessionStorage } = createAuthHarness();

  await context.client.signIn('person@example.com', 'password', false);
  assert.equal(sessionStorage.getItem('marklend-access-token'), 'access-secret');
  await context.client.signOut();

  const persisted = localStorage.getItem('marklend-web-config');
  assert.doesNotMatch(persisted, /access-secret|refresh-secret/);
  assert.equal(sessionStorage.getItem('marklend-access-token'), null);
  assert.equal(sessionStorage.getItem('marklend-refresh-token'), null);
});

test('rotated non-remembered tokens stay out of local storage after later config saves', async () => {
  const { context, window, localStorage, sessionStorage } = createAuthHarness();

  await context.client.signIn('person@example.com', 'password', false);
  await context.client.refresh();
  await window.marklendAPI.saveConfig(context.client.config);

  const persisted = localStorage.getItem('marklend-web-config');
  assert.doesNotMatch(persisted, /rotated-access-secret|rotated-refresh-secret/);
  assert.equal(sessionStorage.getItem('marklend-access-token'), 'rotated-access-secret');
  assert.equal(sessionStorage.getItem('marklend-refresh-token'), 'rotated-refresh-secret');
});

test('configuration saves never persist a non-remembered token even when supplied', async () => {
  const { window, localStorage } = createAuthHarness();

  await window.marklendAPI.saveConfig({
    rememberSession: false,
    accessToken: 'temporary-access-secret',
    refreshToken: 'temporary-refresh-secret'
  });

  const persisted = localStorage.getItem('marklend-web-config');
  assert.doesNotMatch(persisted, /temporary-access-secret|temporary-refresh-secret/);
});
