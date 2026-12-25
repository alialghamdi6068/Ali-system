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
  assert.match(dashboardHtml, /id="manager-nav"[^>]*class="[^"]*manager-access/);
  assert.match(dashboardHtml, /class="panel reveal owner-only" id="dashboard-access" hidden/);
  assert.match(dashboardHtml, /dashboardIsOwner=false/);
  assert.match(dashboardHtml, /ownerOnlyPages=new Set\(\[[\s\S]*?'owner-studio'\]\)/);
  assert.ok(dashboardHtml.includes('!dashboardIsOwner'));
  assert.match(dashboardHtml, /dashboardIsOwner=data\.isOwner===true/);
  assert.match(dashboardHtml, /document\.querySelectorAll\('\.owner-only'\)\.forEach/);
});

test('dashboard login failure hides protected app and shows the login error', () => {
  assert.match(dashboardHtml, /async function boot\(\)\{\s*try\{/);
  assert.match(dashboardHtml, /catch\(e\)\{[\s\S]*?\$\('app'\)\.style\.display='none'/);
  assert.match(dashboardHtml, /credentials:'same-origin'/);
});


test('guild system toggles synchronize actual slash commands and no duplicate command editor remains', () => {
  assert.ok(dashboardSource.includes('SYSTEM_COMMANDS'));
  assert.ok(dashboardSource.includes('await syncGuildCommands(guildId)'));
  assert.equal(dashboardSource.includes("url.pathname==='/api/commands'"), false);
  assert.ok(dashboardHtml.includes('function applySystemVisibility(settings)'));
  assert.equal(/commands-center|save-commands|command-list/.test(dashboardHtml), false);
});

test('dashboard keeps port 1748 fixed and validates the configurable OAuth callback URL', () => {
  assert.match(dashboardSource, /const DASHBOARD_PORT\s*=\s*1748/);
  assert.match(dashboardSource, /const DEFAULT_DASHBOARD_REDIRECT_URI\s*=\s*'http:\/\/92\.6\.87\.12:1748\/auth\/callback'/);
  assert.match(dashboardSource, /process\.env\.DASHBOARD_REDIRECT_URI\s*\|\|\s*DEFAULT_DASHBOARD_REDIRECT_URI/);
  assert.match(dashboardSource, /parsedRedirect\.pathname\s*!==\s*'\/auth\/callback'/);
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

test('manager area is available to Managers while website design studio is owner-only', () => {
  assert.match(dashboardHtml, /id="manager-area" hidden/);
  assert.match(dashboardHtml, /id="manager-nav" class="manager-access"/);
  assert.match(dashboardHtml, /id="owner-studio" hidden/);
  assert.match(dashboardHtml, /id="owner-studio-nav" class="owner-only"/);
  assert.match(dashboardSource, /url\.pathname==='\/api\/owner\/site-design'/);
  assert.match(dashboardSource, /if\(!isOwner\)return send\(res,403,\{error:'Owner access required\.'/);
  assert.match(dashboardSource, /CREATE TABLE IF NOT EXISTS dashboard_site_design/);
});

test('Managers cannot read or mutate any user-server dashboard APIs', () => {
  assert.match(dashboardSource, /const ownerOnlyGuildRoutes=new Set\(\[/);
  for (const route of [
    'GET /api/resources','GET /api/overview','GET /api/members','POST /api/moderation',
    'GET /api/suggestions','GET /api/applications','POST /api/community/action',
    'GET /api/giveaways','POST /api/giveaways/action','GET /api/tickets','POST /api/tickets/action',
    'GET /api/config/guild','POST /api/config/guild','GET /api/settings','POST /api/settings',
    'GET /api/history','POST /api/announce','POST /api/publish-embed','POST /api/publish-ticket'
  ]) assert.ok(dashboardSource.includes("'" + route + "'"), 'missing owner-only route: ' + route);
  assert.match(dashboardSource, /authenticated&&!isOwner&&\(ownerOnlyGuildRoutes\.has\(req\.method\+' '\+url\.pathname\)/);
  assert.match(dashboardSource, /guilds:isOwner\?guilds:\[\]/);
});

test('Managers cannot access backups but can upload images for shared bot settings', () => {
  const routeBlock = dashboardSource.slice(dashboardSource.indexOf('const ownerOnlyGuildRoutes'), dashboardSource.indexOf('if(authenticated&&!isOwner'));
  assert.ok(routeBlock.includes("'GET /api/backups'"));
  assert.ok(routeBlock.includes("'POST /api/backups'"));
  assert.ok(!routeBlock.includes("'POST /api/upload-image'"));
  assert.match(dashboardSource, /url\.pathname\.startsWith\('\/api\/backups\/'\)/);
  assert.match(dashboardSource, /url\.pathname==='\/api\/upload-image'/);
});

test('Owner Studio accepts locally uploaded logo and background images', () => {
  assert.ok(dashboardSource.includes('[a-f0-9]{36}'));
  assert.ok(dashboardHtml.includes('id="studio-logo-file"'));
  assert.ok(dashboardHtml.includes('id="studio-background-file"'));
  assert.ok(dashboardHtml.includes("uploadStudioImage(event.target.files[0],'studio-logo')"));
  assert.ok(dashboardHtml.includes("uploadStudioImage(event.target.files[0],'studio-background-image')"));
});

test('Overview homepage remains available to Managers', () => {
  assert.ok(dashboardHtml.includes('<section class="hero command-hero" id="overview">'));
  assert.ok(!dashboardHtml.includes('<section class="hero owner-only" id="overview">'));
  assert.match(dashboardHtml, /const ownerOnlyPages=new Set\(\[[\s\S]*?'owner-studio'\]\)/);
  assert.match(dashboardHtml, /if\(!dashboardIsOwner&&ownerOnlyPages\.has\(id\)\)id='overview'/);
  assert.match(dashboardHtml, /showDashboardPage\(location\.hash\.slice\(1\)\|\|'overview',false\)/);
});

test('Manager dashboard is limited to global bot settings and Manager Area', () => {
  assert.match(dashboardHtml, /async function loadGlobalBotSettings\(\)/);
  assert.ok(dashboardHtml.includes("const endpoint=dashboardIsOwner?'/api/settings':'/api/config/global'"));
  assert.match(dashboardHtml, /dashboardIsOwner\?settings:Object\.fromEntries\(Object\.entries\(settings\)\.filter\(\(\[key\]\)=>globalSettingIds\.includes\(key\)\)\)/);
  assert.ok(dashboardHtml.includes("const globalPresentationIds=['welcome_title'"));
  assert.ok(dashboardHtml.includes('id="global-presentation-fields"'));
  assert.match(dashboardHtml, /showDashboardPage\(location\.hash\.slice\(1\)\|\|'overview',false\)/);
  assert.match(dashboardHtml, /\$\('guild-system-controls'\)\.hidden=true/);
  assert.ok(dashboardHtml.includes("$('guild').closest('.smart-select').style.display='none'"));
  assert.ok(dashboardHtml.includes("(select.closest('.smart-select')||select).style.display=dashboardIsOwner&&data.guilds.length?'block':'none'"));
  for (const page of ['tickets','giveaways','suggestions-center','applications-center','moderation','embed-editor','announce-editor','welcome-section','goodbye-section','leveling','security-center','channels','analytics','history-backups']) {
    assert.ok(dashboardHtml.includes('class="owner-only" href="#' + page + '"'), 'missing owner-only navigation: ' + page);
  }
});
