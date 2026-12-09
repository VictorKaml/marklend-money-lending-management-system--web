const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const next = require('next');
const { after, before, test } = require('node:test');

const root = path.resolve(__dirname, '..');
let app;
let server;
let baseUrl;

before(async () => {
  app = next({ dev: false, dir: root });
  await app.prepare();

  const handler = app.getRequestHandler();
  server = http.createServer((request, response) => handler(request, response));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (app) await app.close();
});

test('root route redirects to the browser application', async () => {
  const response = await fetch(`${baseUrl}/`, { redirect: 'manual' });
  assert.equal(response.status, 307);
  assert.equal(response.headers.get('location'), '/app.html');
});

test('browser application and its JavaScript and CSS assets are served', async () => {
  const response = await fetch(`${baseUrl}/app.html`);
  assert.equal(response.status, 200);

  const html = await response.text();
  assert.match(html, /<title>MarkLend<\/title>/);
  assert.match(html, /id="startupLoginForm"/);

  const assets = [...html.matchAll(/<(?:script[^>]*src|link[^>]*href)="([^"]+\.(?:js|css))"/g)]
    .map(match => match[1]);
  assert.ok(assets.length > 0, 'application should reference JavaScript or CSS assets');

  for (const asset of assets) {
    const assetResponse = await fetch(new URL(asset, `${baseUrl}/app.html`));
    assert.equal(assetResponse.status, 200, `${asset} should be served`);
  }
});
