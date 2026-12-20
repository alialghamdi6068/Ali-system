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

test('global settings are shared across guilds while resource settings remain isolated', () => {
  const { db, config } = fixture();
  try {
    config.setGlobal({ ticket_panel_title: 'Support' });
    config.setGuild('11111111111111111', { logs: '22222222222222222' });
    config.setGuild('33333333333333333', { logs: '44444444444444444' });
    assert.equal(config.getGlobal('ticket_panel_title'), 'Support');
    assert.equal(config.resolveConfig('11111111111111111').ticket_panel_title, 'Support');
    assert.equal(config.resolveConfig('33333333333333333').ticket_panel_title, 'Support');
    assert.equal(config.getGuild('11111111111111111', 'logs'), '22222222222222222');
    assert.equal(config.getGuild('33333333333333333', 'logs'), '44444444444444444');
  } finally { db.close(); }
});

test('scope violations and unknown settings are rejected', () => {
  const { db, config } = fixture();
  try {
    assert.throws(() => config.setGlobal({ logs: '22222222222222222' }), /wrong scope/);
    assert.throws(() => config.setGuild('11111111111111111', { ticket_title: 'Wrong scope' }), /wrong scope/);
    assert.throws(() => config.getGlobal('not_a_setting'), /Unknown global setting/);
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
    assert.equal(config.getGlobal('ticket_panel_color'), '#5865F2');
    assert.equal(config.getGuild('11111111111111111', 'logs'), '');
  } finally { db.close(); }
});

test('global system switches are shared by every guild and default to enabled', () => {
  const { db, config } = fixture();
  try {
    assert.equal(config.getGlobal('tickets_enabled'), 'true');
    assert.equal(config.resolveConfig('11111111111111111').tickets_enabled, 'true');
    assert.equal(config.resolveConfig('33333333333333333').tickets_enabled, 'true');
    config.setGlobal({ tickets_enabled: 'false', welcome_enabled: 'false' });
    assert.equal(config.resolveConfig('11111111111111111').tickets_enabled, 'false');
    assert.equal(config.resolveConfig('33333333333333333').tickets_enabled, 'false');
    assert.equal(config.resolveConfig('33333333333333333').welcome_enabled, 'false');
    assert.throws(() => config.setGlobal({ tickets_enabled: 'yes' }), /Invalid value/);
  } finally { db.close(); }
});

test('shared community and giveaway message templates resolve identically in every guild', () => {
  const { db, config } = fixture();
  try {
    config.setGlobal({ giveaway_title: 'Weekly giveaway', suggestion_title: 'Community idea', application_panel_title: 'Join the team' });
    for (const guildId of ['11111111111111111','33333333333333333']) {
      const resolved = config.resolveConfig(guildId);
      assert.equal(resolved.giveaway_title, 'Weekly giveaway');
      assert.equal(resolved.suggestion_title, 'Community idea');
      assert.equal(resolved.application_panel_title, 'Join the team');
    }
  } finally { db.close(); }
});
