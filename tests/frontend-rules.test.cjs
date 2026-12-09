const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');

function loadBrowserSources(files) {
  const context = vm.createContext({ console });
  for (const file of files) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  return context;
}

test('client permissions keep borrowers out of staff loan actions', () => {
  const context = loadBrowserSources(['public/src/core.js']);
  const allowed = vm.runInContext(`
    state.userProfile = { role: 'Borrower' };
    state.permissions = { loans: { can_view: true, can_create: true } };
    [can('dashboard'), can('loans'), can('loans', 'create')]
  `, context);

  assert.deepEqual(Array.from(allowed), [true, false, false]);
});

test('administrators retain access even without permission rows', () => {
  const context = loadBrowserSources(['public/src/core.js']);
  const allowed = vm.runInContext(`
    state.userProfile = { role: 'Admin' };
    state.permissions = {};
    [can('loans'), can('capital', 'create'), can('reports', 'view')]
  `, context);

  assert.deepEqual(Array.from(allowed), [true, true, true]);
});

test('KYC verification requires identity fields and rejection requires a reason', () => {
  const context = loadBrowserSources(['public/src/core.js', 'public/src/modals.js']);
  const result = vm.runInContext(`[
    kycProblem('Verified', {}, ''),
    kycProblem('Verified', { id_type: 'Passport', id_number: 'P123', address: 'Main Road' }, ''),
    kycProblem('Rejected', {}, 'Unreadable ID'),
    kycProblem('Rejected', {}, '   ')
  ]`, context);

  assert.match(result[0], /ID type, ID number and address/);
  assert.equal(result[1], '');
  assert.equal(result[2], '');
  assert.match(result[3], /reason/);
});

test('borrower records render untrusted names and contact fields as text', () => {
  const context = loadBrowserSources(['public/src/core.js']);
  vm.runInContext('class SupaClient {}', context);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/src/data.js'), 'utf8'), context, {
    filename: 'public/src/data.js'
  });
  context.branchName = () => '';
  context.canAssignBranch = () => false;

  const rendered = vm.runInContext(`
    state.userProfile = { role: 'Admin' };
    tableHTML(COLS.borrowers, [{
      id: '00000000-0000-0000-0000-000000000001',
      full_name: '<img src=x onerror=alert(1)>',
      phone: '\"><svg/onload=alert(2)>', email: 'safe@example.com',
      risk_level: 'Low', kyc_status: 'Pending', active_loans: 0
    }])
  `, context);

  assert.match(rendered, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(rendered, /&quot;&gt;&lt;svg\/onload=alert\(2\)&gt;/);
  assert.doesNotMatch(rendered, /<img src=x|<svg\/onload/);
});
