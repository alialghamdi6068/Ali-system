const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dashboardSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'dashboard.js'), 'utf8');
const dashboardHtml = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'index.html'), 'utf8');
const dashboardHome = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'home.html'), 'utf8');

test('dashboard login is restricted to the owner or explicitly stored managers', () => {
  assert.match(dashboardSource, /const ALLOWED_DASHBOARD_USER_ID\s*=\s*String\(process\.env\.DASHBOARD_OWNER_ID/);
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


test('manager administration is isolated behind owner-only navigation and page guards', () => {
  assert.match(dashboardHtml, /id="manager-nav"[^>]*class="[^"]*owner-only/);
  assert.match(dashboardHtml, /class="panel reveal owner-only" id="dashboard-access" hidden/);
  assert.match(dashboardHtml, /dashboardIsOwner=false/);
  assert.match(dashboardHtml, /if\(!target\|\|\(id==='dashboard-access'&&!dashboardIsOwner\)\)id='overview'/);
  assert.match(dashboardHtml, /dashboardIsOwner=data\.isOwner===true/);
  assert.match(dashboardHtml, /document\.querySelectorAll\('\.owner-only'\)\.forEach/);
});

test('dashboard login failure hides protected app and shows the login error', () => {
  assert.match(dashboardHtml, /async function boot\(\)\{\s*try\{/);
  assert.match(dashboardHtml, /catch\(e\)\{[\s\S]*?\$\('app'\)\.style\.display='none'/);
  assert.match(dashboardHtml, /credentials:'same-origin'/);
});


test('guild-scoped dashboard settings never use global configuration accessors', () => {
  assert.match(dashboardSource, /configuration\.getGuild\(guildId,'disabled_commands'\)/);
  assert.match(dashboardSource, /configuration\.setGuild\(guildId,\{disabled_commands:/);
  assert.match(dashboardSource, /configuration\?\.getGuild\(guildId,'moderation_enabled'\)/);
  assert.match(dashboardSource, /configuration\?\.getGuild\(guildId,'announce_enabled'\)/);
  assert.match(dashboardSource, /configuration\?\.getGuild\(guildId,'embed_enabled'\)/);
  assert.match(dashboardSource, /configuration\?\.getGuild\(guildId,'tickets_enabled'\)/);
  assert.match(dashboardSource, /configuration\.getGuild\(guild\.id,'ticket_panel_title'\)/);
  assert.match(dashboardHtml, /\/api\/commands\?guild=/);
  assert.match(dashboardHtml, /body:JSON\.stringify\(\{guildId,disabled\}\)/);
});

test('dashboard uses the configured public endpoint without requiring port or redirect environment variables', () => {
  assert.match(dashboardSource, /const DASHBOARD_PORT\s*=\s*1748/);
  assert.match(dashboardSource, /const DASHBOARD_REDIRECT_URI\s*=\s*'http:\/\/92\.6\.87\.12:1748\/auth\/callback'/);
});

test('dashboard homepage can start even when OAuth credentials are not configured yet', () => {
  assert.match(dashboardSource, /if\(!clientSecret\)return send\(res,503/);
  assert.doesNotMatch(dashboardSource, /if \(!clientId \|\| !clientSecret \|\| !redirectUri\)/);
});


test('dashboard sessions persist securely in the database across restarts', () => {
  assert.match(dashboardSource, /CREATE TABLE IF NOT EXISTS dashboard_sessions/);
  assert.match(dashboardSource, /createHash\(['"]sha256['"]\)/);
  assert.match(dashboardSource, /INSERT INTO dashboard_sessions/);
  assert.match(dashboardSource, /SELECT user_id AS userId,[\s\S]*?FROM dashboard_sessions/);
  assert.match(dashboardSource, /const SESSION_COOKIE_MAX_AGE = 30 \* 24 \* 60 \* 60/);
  assert.match(dashboardSource, /Max-Age='\+SESSION_COOKIE_MAX_AGE/);
});

test('authenticated visitors are redirected from the homepage to the dashboard', () => {
  assert.match(dashboardSource, /if\(authenticated\)\{res\.writeHead\(302,\{location:'\/dashboard'/);
  assert.match(dashboardSource, /location:'\/dashboard'/);
  assert.match(dashboardHome, /Morg Hosting/);
});


test('open dashboard dropdowns render above neighboring panels and header content', () => {
  assert.match(dashboardHtml, /\.content>\.panel:has\(\.smart-select\.open\)\{[^}]*z-index:10000/);
  assert.match(dashboardHtml, /\.topbar:has\(\.smart-select\.open\)\{[^}]*z-index:10000/);
  assert.match(dashboardHtml, /\.smart-select\.open\{[^}]*z-index:10001/);
});
