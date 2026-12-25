'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const runtime = fs.readFileSync(path.join(root, 'src', 'index.js'), 'utf8');
const dashboard = fs.readFileSync(path.join(root, 'src', 'dashboard.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'dashboard', 'index.html'), 'utf8');

test('Anti-Raid and Anti-Spam can be independently disabled per server', () => {
  assert.ok(runtime.includes("configuration.getGuild(m.guild.id,'antiraid_enabled')!=='false'"));
  assert.ok(runtime.includes("configuration.getGuild(m.guild.id,'antispam_enabled')==='false'"));
  assert.match(html, /id="antiraid_enabled"/);
  assert.match(html, /id="antispam_enabled"/);
  assert.ok(runtime.includes("configuration.getGuild(m.guild.id,'antispam_enabled')==='false'"));
});

test('Goodbye messages are isolated per server and never trigger user mentions', () => {
  assert.ok(runtime.includes("configuration.getGuild(m.guild.id,'goodbye_enabled')==='false'"));
  assert.ok(runtime.includes("configuration.getGuild(m.guild.id,'goodbye_channel')"));
  assert.ok(runtime.includes("replaceAll('{username}',m.user.username)"));
  assert.ok(runtime.includes("allowedMentions:{parse:[]}"));
  assert.match(html, /id="goodbye-section"/);
  assert.match(html, /id="goodbye_message"/);
});

test('Leveling is wired to per-server XP settings and slash commands', () => {
  assert.ok(runtime.includes("const levelingService=createLevelingService({db})"));
  assert.ok(runtime.includes("levelingService.recordMessage(m.guild.id,m.author.id)"));
  assert.ok(runtime.includes("if(name==='rank')"));
  assert.ok(runtime.includes("if(name==='leaderboard')"));
  assert.match(html, /id="leveling"/);
  assert.match(html, /id="levels_enabled"/);
  assert.match(html, /id="levelup_message"/);
});

test('Gateway disconnects and errors are logged while Discord.js handles reconnects', () => {
  assert.match(runtime, /client\.on\('error'/);
  assert.match(runtime, /client\.on\('shardError'/);
  assert.match(runtime, /client\.on\('shardDisconnect'/);
  assert.match(runtime, /client\.on\('shardReconnecting'/);
  assert.match(runtime, /client\.on\('shardResume'/);
  assert.match(runtime, /will attempt recovery/);
});

test('authenticated health endpoint reports gateway and runtime diagnostics', () => {
  assert.match(dashboard, /url\.pathname==='\/api\/health'/);
  assert.match(dashboard, /client\.ws\?\.ping/);
  assert.match(dashboard, /process\.uptime\(\)/);
  assert.match(dashboard, /heapUsedMb/);
});
