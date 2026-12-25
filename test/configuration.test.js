'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { createConfigurationService, SETTING_REGISTRY, GLOBAL_KEYS, GUILD_KEYS } = require('../src/configuration');

function fixture() {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE settings(guild TEXT NOT NULL,key TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(guild,key));');
  return { db, config: createConfigurationService({ db }) };
}

test('registry classifies every supported setting into exactly one scope', () => {
  assert.deepEqual(Object.keys(SETTING_REGISTRY).sort(), [...GLOBAL_KEYS, ...GUILD_KEYS].sort());
  for (const key of GLOBAL_KEYS) assert.equal(SETTING_REGISTRY[key].scope, 'global');
  for (const key of GUILD_KEYS) assert.equal(SETTING_REGISTRY[key].scope, 'guild');
});

test('shared presentation is global while Discord resources and system switches stay per guild', () => {
  const { db, config } = fixture();
  try {
    config.setGlobal({ activity_text: 'Ali System', activity_type: 'Watching', ticket_panel_title: 'Shared support', welcome_title: 'Welcome everyone' });
    config.setGuild('11111111111111111', { logs: '22222222222222222', tickets_enabled: 'false' });
    config.setGuild('33333333333333333', { logs: '44444444444444444' });
    assert.equal(config.getGlobal('activity_text'), 'Ali System');
    assert.equal(config.resolveConfig('11111111111111111').activity_text, 'Ali System');
    assert.equal(config.resolveConfig('33333333333333333').activity_text, 'Ali System');
    assert.equal(config.getGlobal('ticket_panel_title'), 'Shared support');
    assert.equal(config.resolveConfig('11111111111111111').ticket_panel_title, 'Shared support');
    assert.equal(config.resolveConfig('33333333333333333').ticket_panel_title, 'Shared support');
    assert.equal(config.resolveConfig('11111111111111111').welcome_title, 'Welcome everyone');
    assert.throws(() => config.getGuild('11111111111111111', 'ticket_panel_title'), /Unknown guild setting/);
    assert.equal(config.getGuild('11111111111111111', 'logs'), '22222222222222222');
    assert.equal(config.getGuild('33333333333333333', 'logs'), '44444444444444444');
  } finally { db.close(); }
});

test('scope violations and unknown settings are rejected', () => {
  const { db, config } = fixture();
  try {
    assert.throws(() => config.setGlobal({ logs: '22222222222222222' }), /wrong scope/);
    assert.throws(() => config.setGuild('11111111111111111', { ticket_panel_title: 'Wrong scope' }), /wrong scope/);
    assert.throws(() => config.setGuild('11111111111111111', { activity_text: 'Wrong scope' }), /wrong scope/);
    assert.equal(config.getGlobal('ticket_panel_title'), '');
    assert.throws(() => config.setGlobal({ not_a_setting: 'x' }), /Unknown setting/);
  } finally { db.close(); }
});

test('multi-setting writes validate completely before changing stored values', () => {
  const { db, config } = fixture();
  try {
    assert.throws(() => config.setGlobal({ ticket_panel_title: 'Should not persist', welcome_color: 'not-a-color' }), /Invalid value/);
    assert.equal(config.getGlobal('ticket_panel_title'), '');
  } finally { db.close(); }
});

test('registry defaults are returned when no value has been saved', () => {
  const { db, config } = fixture();
  try {
    assert.equal(config.getGlobal('activity_status'), 'online');
    assert.equal(config.getGlobal('ticket_panel_color'), '#5865F2');
    assert.equal(config.getGuild('11111111111111111', 'logs'), '');
  } finally { db.close(); }
});

test('system switches and message templates are independent per guild', () => {
  const { db, config } = fixture();
  try {
    assert.equal(config.getGuild('11111111111111111', 'tickets_enabled'), 'true');
    assert.equal(config.getGuild('11111111111111111', 'antiraid_enabled'), 'true');
    assert.equal(config.getGuild('11111111111111111', 'antispam_enabled'), 'true');
    assert.equal(config.getGuild('11111111111111111', 'goodbye_enabled'), 'true');
    assert.equal(config.getGuild('11111111111111111', 'levels_enabled'), 'true');
    assert.equal(config.getGuild('11111111111111111', 'levelup_channel'), '');
    assert.ok(config.getGuild('11111111111111111', 'levelup_message').includes('{level}'));
    assert.equal(config.getGuild('11111111111111111', 'goodbye_channel'), '');
    assert.ok(config.getGuild('11111111111111111', 'goodbye_message').includes('{user}'));
    assert.equal(config.getGuild('33333333333333333', 'tickets_enabled'), 'true');
    config.setGuild('11111111111111111', { tickets_enabled: 'false', giveaway_title: 'A giveaway' });
    assert.equal(config.getGuild('11111111111111111', 'tickets_enabled'), 'false');
    assert.equal(config.getGuild('33333333333333333', 'tickets_enabled'), 'true');
    assert.equal(config.getGuild('11111111111111111', 'giveaway_title'), 'A giveaway');
    assert.equal(config.getGuild('33333333333333333', 'giveaway_title'), '🎉 قيف أواي');
    assert.throws(() => config.setGuild('11111111111111111', { tickets_enabled: 'yes' }), /Invalid value/);
  } finally { db.close(); }
});
