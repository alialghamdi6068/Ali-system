'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const Database = require('better-sqlite3');
const { startDashboard } = require('../src/dashboard');
const { createConfigurationService } = require('../src/configuration');

test('dashboard keeps feature settings per guild and restricts manager administration to owner', async t => {
  const previous = {
    CLIENT_ID: process.env.CLIENT_ID,
    CLIENT_SECRET: process.env.CLIENT_SECRET,
    DASHBOARD_REDIRECT_URI: process.env.DASHBOARD_REDIRECT_URI,
    DASHBOARD_PORT: process.env.DASHBOARD_PORT,
    fetch: global.fetch
  };
  process.env.CLIENT_ID = 'test-client';
  process.env.CLIENT_SECRET = 'test-secret';
  process.env.DASHBOARD_REDIRECT_URI = 'http://localhost/auth/callback';
  process.env.DASHBOARD_PORT = '0';

  const originalFetch = global.fetch;
  const ownerId = '1293157778030071920';
  const managerId = '987654321098765432';
  let activeUserId = ownerId;
  global.fetch = async (url, options) => {
    if (String(url).includes('/api/oauth2/token')) return new Response(JSON.stringify({ access_token: 'test-access-token' }), { status: 200 });
    if (String(url).includes('/api/users/@me')) return new Response(JSON.stringify({ id: activeUserId, username: activeUserId===ownerId?'owner':'manager', global_name: activeUserId===ownerId?'Owner':'Manager' }), { status: 200 });
    return originalFetch(url, options);
  };

  const db = new Database(':memory:');
  db.exec('CREATE TABLE settings(guild TEXT NOT NULL,key TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(guild,key));');
  const configuration = createConfigurationService({ db });
  const channelA = { id: '55555555555555555', type: 0 };
  const channelB = { id: '66666666666666666', type: 0 };
  const roleA = { id: '77777777777777777' };
  const roleB = { id: '88888888888888888' };
  const makeGuild = (id, channel, role) => ({
    id, name: 'Guild ' + id, iconURL: () => null,
    channels: { cache: new Map([[channel.id, channel]]) },
    roles: { cache: new Map([[role.id, role]]) }
  });
  const guildA = makeGuild('11111111111111111', channelA, roleA);
  const guildB = makeGuild('22222222222222222', channelB, roleB);
  const client = {
    guilds: { cache: new Map([[guildA.id, guildA], [guildB.id, guildB]]) },
    user: { id: '99999999999999999', username: 'Ali System' },
    ws: { ping: 20 },
    isReady: () => true
  };
  const server = await startDashboard({ client, get: () => '', set: () => {}, db, configuration, logger: { log() {}, warn() {}, error() {} } });
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
    global.fetch = previous.fetch;
    for (const key of ['CLIENT_ID','CLIENT_SECRET','DASHBOARD_REDIRECT_URI','DASHBOARD_PORT']) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
  });

  const base = 'http://127.0.0.1:' + server.address().port;
  const login = async () => {
    const response = await originalFetch(base + '/auth/discord', { redirect: 'manual' });
    const state = new URL(response.headers.get('location')).searchParams.get('state');
    const callback = await originalFetch(base + '/auth/callback?state=' + encodeURIComponent(state) + '&code=test-code', { redirect: 'manual' });
    assert.equal(callback.status, 302);
    return callback.headers.get('set-cookie').split(';')[0];
  };
  const ownerCookie = await login();
  const request = (cookie, url, options = {}) => originalFetch(base + url, {
    ...options,
    headers: { cookie, ...(options.headers || {}) }
  });
  const post = (cookie, url, body) => request(cookie, url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  const globalSave = await post(ownerCookie, '/api/config/global', { settings: { activity_text: 'Ali System', ticket_panel_title: 'Shared support' } });
  assert.equal(globalSave.status, 200);
  const invalidGlobalScope = await post(ownerCookie, '/api/config/global', { settings: { logs: '55555555555555555' } });
  assert.equal(invalidGlobalScope.status, 400);

  const compatibilitySave = await post(ownerCookie, '/api/settings', { guildId: guildA.id, settings: { ticket_panel_title: 'Shared panel from compatibility API', logs: channelA.id } });
  assert.equal(compatibilitySave.status, 200);
  const guildASave = await post(ownerCookie, '/api/config/guild', { guildId: guildA.id, settings: { logs: channelA.id, ticketstaff: roleA.id } });
  const guildBSave = await post(ownerCookie, '/api/config/guild', { guildId: guildB.id, settings: { logs: channelB.id, ticketstaff: roleB.id } });
  assert.equal(guildASave.status, 200);
  assert.equal(guildBSave.status, 200);

  const mergedA = await (await request(ownerCookie, '/api/settings?guild=' + guildA.id)).json();
  const mergedB = await (await request(ownerCookie, '/api/settings?guild=' + guildB.id)).json();
  assert.equal(mergedA.settings.activity_text, 'Ali System');
  assert.equal(mergedB.settings.activity_text, 'Ali System');
  assert.equal(mergedA.settings.ticket_panel_title, 'Shared panel from compatibility API');
  assert.equal(mergedB.settings.ticket_panel_title, 'Shared panel from compatibility API');
  assert.equal(mergedA.settings.logs, channelA.id);
  assert.equal(mergedB.settings.logs, channelB.id);

  const wrongScope = await post(ownerCookie, '/api/config/guild', { guildId: guildA.id, settings: { activity_text: 'Wrong scope' } });
  assert.equal(wrongScope.status, 400);
  const invalidChannel = await post(ownerCookie, '/api/config/guild', { guildId: guildA.id, settings: { logs: channelB.id } });
  assert.equal(invalidChannel.status, 400);
  const unauthorized = await originalFetch(base + '/api/config/global');
  assert.equal(unauthorized.status, 401);

  const added = await post(ownerCookie, '/api/managers', { userId: managerId });
  assert.equal(added.status, 200);
  const managerList = await (await request(ownerCookie, '/api/managers')).json();
  assert.equal(managerList.managers.length, 1);
  assert.equal(managerList.managers[0].userId, managerId);
  const ownerHistory = await (await request(ownerCookie, '/api/history?guild=' + guildA.id)).json();
  assert.ok(ownerHistory.items.some(item => item.action === 'manager_added' && item.actorId === ownerId));

  activeUserId = managerId;
  const managerCookie = await login();
  const managerStateResponse = await request(managerCookie, '/api/state');
  assert.equal(managerStateResponse.headers.get('x-frame-options'), 'DENY');
  const managerState = await managerStateResponse.json();
  assert.equal(managerState.role, 'manager');
  assert.equal(managerState.isOwner, false);
  assert.equal((await request(managerCookie, '/api/managers')).status, 403);
  assert.equal((await post(managerCookie, '/api/config/global', { settings: { activity_status: 'idle' } })).status, 200);
  const managerAudit = db.prepare("SELECT user_id AS userId FROM dashboard_audit WHERE guild='global' AND action='global_settings_updated' ORDER BY id DESC LIMIT 1").get();
  assert.equal(managerAudit.userId, managerId);
  const healthResponse = await request(managerCookie, '/api/health');
  assert.equal(healthResponse.status, 200);
  const health = await healthResponse.json();
  assert.equal(health.status, 'online');
  assert.equal(health.bot.guildCount, 2);
  assert.equal(typeof health.runtime.heapUsedMb, 'number');
  const crossSiteMutation = await request(managerCookie, '/api/config/global', { method: 'POST', headers: { origin: 'https://attacker.example', 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' }, body: JSON.stringify({ settings: { activity_status: 'dnd' } }) });
  assert.equal(crossSiteMutation.status, 403);

  assert.equal((await request(managerCookie, '/api/owner/site-design')).status, 403);
  assert.equal((await post(managerCookie, '/api/community/action', { guildId: guildA.id, kind: 'suggestions', messageId: '12345678901234567', action: 'accepted' })).status, 403);
  assert.equal((await post(managerCookie, '/api/owner/site-design', { design: { brand: 'Manager attempt' } })).status, 403);
  const ownerDesignSave = await post(ownerCookie, '/api/owner/site-design', { design: { brand: 'Qevora Custom', accent: '#123456', background: '#101010', surface: '#202020', text: '#ffffff', font: 'Inter', radius: '20', width: '1440', sidebar: '250', tagline: 'CUSTOM CONTROL', heroTitle: 'Owner title', heroDescription: 'Owner description', buttonRadius: '12', logo: '/brand.jpg', backgroundImage: '' } });
  assert.equal(ownerDesignSave.status, 200);
  const ownerDesign = await (await request(ownerCookie, '/api/owner/site-design')).json();
  assert.equal(ownerDesign.design.brand, 'Qevora Custom');
  assert.equal(ownerDesign.design.accent, '#123456');

  activeUserId = ownerId;
  const removed = await request(ownerCookie, '/api/managers/' + managerId, { method: 'DELETE' });
  assert.equal(removed.status, 200);
  assert.equal((await request(managerCookie, '/api/state')).status, 401);
});
