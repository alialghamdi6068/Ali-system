'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('dashboard inline scripts parse without syntax errors', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]).filter(source => source.trim());
  assert.ok(scripts.length > 0, 'dashboard should contain an inline script');
  for (const source of scripts) assert.doesNotThrow(() => new vm.Script(source));
});

test('dashboard clearly separates global activity from guild-specific settings', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'index.html'), 'utf8');
  assert.match(html, /Global bot presence/);
  assert.match(html, /system settings apply to the selected server/);
  assert.match(html, /selected server/);
  assert.match(html, /Save Settings/);
  assert.match(html, /Enable or disable systems for the selected server/);
  assert.match(html, /id="ticketcategory"/);
  assert.match(html, /id="ticketstaff"/);
});

test('dashboard exposes real controls for every implemented bot system', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'index.html'), 'utf8');
  for (const id of ['moderation-action','run-moderation','ticket-list','giveaway-list','suggestions-list','applications-list','announce-message','send-announce','tickets_enabled','giveaways_enabled','suggestions_enabled','applications_enabled','antiraid_enabled','antispam_enabled','goodbye_enabled','goodbye_title','goodbye_message','goodbye_image','goodbye_color','goodbye_channel','levels_enabled','levelup_message','levelup_channel','ticket_closed_title','giveaway_description','application_panel_title']) {
    assert.match(html, new RegExp('id="' + id + '"'), 'missing dashboard control: ' + id);
  }
});

test('dashboard has one system control surface and no duplicate command editor', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /commands-center|save-commands|command-list/);
  assert.match(html, /id="giveaways_enabled"/);
  assert.match(html, /id="tickets_enabled"/);
});

test('dashboard manager controls are owner-only and use Discord account IDs', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'index.html'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, '..', 'src', 'dashboard.js'), 'utf8');
  assert.match(html, /id="dashboard-access" hidden/);
  assert.match(html, /id="manager-nav"[^>]*hidden/);
  assert.match(html, /\[hidden\]\{display:none!important\}/);
  assert.match(html, /dashboardIsOwner=data\.isOwner===true/);
  assert.match(html, /id="manager-user-id"/);
  assert.match(html, /id="add-manager"/);
  assert.match(html, /data-remove-manager/);
  assert.match(html, /if\(dashboardIsOwner\)/);
  assert.match(server, /CREATE TABLE IF NOT EXISTS dashboard_managers/);
  assert.match(server, /req\.method==='POST' && url\.pathname==='\/api\/managers'/);
  assert.match(server, /if\(!isOwner\)return send\(res,403/);
  assert.match(server, /req\.method==='DELETE' && url\.pathname\.startsWith\('\/api\/managers\/'\)/);
  assert.match(server, /role:isOwner\?'owner':'manager'/);
});

test('dashboard uses distinct English labels for independent settings', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'index.html'), 'utf8');
  for (const label of [
    'Auto-role',
    'Auto-assigned role',
    'Ticket panel image',
    'Ticket message image',
    'Welcome image',
    'Approve button label',
    'Reject button label',
    'Accept application button label',
    'Reject application button label'
  ]) assert.ok(html.includes(label), 'missing distinct label: ' + label);
  assert.match(html, /Global bot presence/);
  assert.match(html, /system settings apply to the selected server/);
  assert.match(html, /<html lang="en" dir="ltr">/);
});

test('dashboard ticket close is direct and does not request a reason', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'index.html'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, '..', 'src', 'dashboard.js'), 'utf8');
  assert.match(html, /data-ticket-action="close"/);
  assert.doesNotMatch(html, /اكتب سبب إغلاق التذكرة|closeReason|سبب الإغلاق/);
  assert.doesNotMatch(server, /closeReason:body\.closeReason/);
});

test('dashboard and bot-facing embeds use the Qevora brand', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'dashboard', 'index.html'), 'utf8');
  const home = fs.readFileSync(path.join(root, 'dashboard', 'home.html'), 'utf8');
  const manifest = fs.readFileSync(path.join(root, 'dashboard', 'manifest.webmanifest'), 'utf8');
  const runtime = fs.readFileSync(path.join(root, 'src', 'index.js'), 'utf8');
  const ticketAdmin = fs.readFileSync(path.join(root, 'src', 'ticket-admin.js'), 'utf8');
  const communityAdmin = fs.readFileSync(path.join(root, 'src', 'community-admin.js'), 'utf8');
  const moderation = fs.readFileSync(path.join(root, 'src', 'moderation-service.js'), 'utf8');
  for (const content of [html, home, manifest, runtime, ticketAdmin, communityAdmin, moderation]) {
    assert.ok(content.includes('𝗤𝗲𝘃𝗼𝗿𝗮'), 'Qevora brand missing from a user-facing surface');
    assert.doesNotMatch(content, /Ali Studio|Ali System|ALI SYSTEM/);
  }
});
