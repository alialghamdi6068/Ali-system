'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const Database = require('better-sqlite3');
const { startDashboard } = require('../src/dashboard');
const { createConfigurationService } = require('../src/configuration');

test('dashboard separates global configuration from guild resource bindings', async t => {
  const previous = {
    CLIENT_ID: process.env.CLIENT_ID,
    CLIENT_SECRET: process.env.CLIENT_SECRET,
    DASHBOARD_REDIRECT_URI: process.env.DASHBOARD_REDIRECT_URI,
    DASHBOARD_PORT: process.env.DASHBOARD_PORT,
    fetch: global.fetch
  };
  process.env.CLIENT_ID = 'test-client';
  process.env.CLIENT_SECRET = 'test-secret';
  process.env.DASHBOARD_REDIRECT_URI = 'http://localhost/callback';
  process.env.DASHBOARD_PORT = '0';

  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    if (String(url).includes('/api/oauth2/token')) return new Response(JSON.stringify({ access_token: 'test-access-token' }), { status: 200 });
    if (String(url).includes('/api/users/@me')) return new Response(JSON.stringify({ id: '1293157778030071920', username: 'owner', global_name: 'Owner' }), { status: 200 });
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
  const login = await originalFetch(base + '/auth/discord', { redirect: 'manual' });
  const state = new URL(login.headers.get('location')).searchParams.get('state');
  const callback = await originalFetch(base + '/auth/callback?state=' + encodeURIComponent(state) + '&code=test-code', { redirect: 'manual' });
  assert.equal(callback.status, 302);
  const cookie = callback.headers.get('set-cookie').split(';')[0];
  const request = (url, options = {}) => originalFetch(base + url, {
    ...options,
    headers: { cookie, ...(options.headers || {}) }
  });
  const post = (url, body) => request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  const globalSave = await post('/api/config/global', { settings: { ticket_panel_title: 'Shared ticket panel' } });
  assert.equal(globalSave.status, 200);
  const compatibilitySave = await post('/api/settings', { guildId: guildA.id, settings: { ticket_panel_title: 'Updated through old API', logs: channelA.id } });
  assert.equal(compatibilitySave.status, 200);
  const guildASave = await post('/api/config/guild', { guildId: guildA.id, settings: { logs: channelA.id, ticketstaff: roleA.id } });
  const guildBSave = await post('/api/config/guild', { guildId: guildB.id, settings: { logs: channelB.id, ticketstaff: roleB.id } });
  assert.equal(guildASave.status, 200);
  assert.equal(guildBSave.status, 200);

  const mergedA = await (await request('/api/settings?guild=' + guildA.id)).json();
  const mergedB = await (await request('/api/settings?guild=' + guildB.id)).json();
  assert.equal(mergedA.settings.ticket_panel_title, 'Updated through old API');
  assert.equal(mergedB.settings.ticket_panel_title, 'Updated through old API');
  assert.equal(mergedA.settings.logs, channelA.id);
  assert.equal(mergedB.settings.logs, channelB.id);

  const wrongScope = await post('/api/config/guild', { guildId: guildA.id, settings: { ticket_panel_title: 'Wrong scope' } });
  assert.equal(wrongScope.status, 400);
  const invalidChannel = await post('/api/config/guild', { guildId: guildA.id, settings: { logs: channelB.id } });
  assert.equal(invalidChannel.status, 400);
  const unauthorized = await originalFetch(base + '/api/config/global');
  assert.equal(unauthorized.status, 401);
});
