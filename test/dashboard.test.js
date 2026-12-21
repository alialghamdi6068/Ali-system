const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dashboardSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'dashboard.js'), 'utf8');
const dashboardHtml = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'index.html'), 'utf8');

test('dashboard login is restricted to the owner or explicitly stored managers', () => {
  assert.match(dashboardSource, /const ALLOWED_DASHBOARD_USER_ID\s*=/);
  assert.match(dashboardSource, /SELECT user_id FROM dashboard_managers WHERE user_id=\?/);
  assert.match(dashboardSource, /\(!isOwner&&!manager\)/);
  assert.match(dashboardSource, /session\.userId===ALLOWED_DASHBOARD_USER_ID/);
  assert.match(dashboardSource, /if\(!isOwner\)return send\(res,403/);
});

test('dashboard manager access can only be changed by the owner', () => {
  assert.match(dashboardSource, /url\.pathname==='\/api\/managers'/);
  assert.match(dashboardSource, /url\.pathname\.startsWith\('\/api\/managers\/'\)/);
  assert.match(dashboardSource, /إضافة المدراء متاحة لمالك اللوحة فقط/);
  assert.match(dashboardSource, /إزالة المدراء متاحة لمالك اللوحة فقط/);
});

test('dashboard navigation displays one focused page at a time', () => {
  assert.match(dashboardHtml, /function showDashboardPage\(id,updateHash=true\)/);
  assert.match(dashboardHtml, /pageSections\.forEach\(section=>\{section\.hidden=section\.id!==id\}\)/);
  assert.match(dashboardHtml, /event\.preventDefault\(\);\s*showDashboardPage\(link\.hash\.slice\(1\)\)/);
  assert.match(dashboardHtml, /\.content>\.panel:not\(\[hidden\]\)\{display:block\}/);
  assert.match(dashboardHtml, /showDashboardPage\(location\.hash\.slice\(1\)\|\|'overview',false\)/);
});
