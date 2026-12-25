'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { createConfigurationService } = require('../src/configuration');

function fixture(rows = []) {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE settings(guild TEXT NOT NULL,key TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(guild,key));');
  const insert = db.prepare('INSERT INTO settings(guild,key,value) VALUES(?,?,?)');
  for (const row of rows) insert.run(...row);
  return { db, config: createConfigurationService({ db }) };
}

test('migration moves only bot-wide legacy values and preserves all old guild rows', () => {
  const rows = [
    ['33333333333333333', 'activity_text', 'Third server activity'],
    ['11111111111111111', 'activity_text', 'First server activity'],
    ['22222222222222222', 'ticket_panel_title', 'Server-specific title'],
    ['22222222222222222', 'logs', '55555555555555555']
  ];
  const { db, config } = fixture(rows);
  try {
    const before = db.prepare('SELECT guild,key,value FROM settings ORDER BY guild,key').all();
    const result = config.migrateLegacySettings();
    const after = db.prepare('SELECT guild,key,value FROM settings ORDER BY guild,key').all();
    assert.equal(config.getGlobal('activity_text'), 'First server activity');
    assert.equal(result.migratedKeys, 2);
    assert.equal(result.conflicts, 1);
    assert.deepEqual(after, before);
    assert.equal(config.getGlobal('ticket_panel_title'), 'Server-specific title');
    assert.throws(() => config.getGuild('22222222222222222', 'ticket_panel_title'), /Unknown guild setting/);
    const conflict = db.prepare('SELECT selected_guild,competing_guilds FROM configuration_migration_conflicts WHERE key=?').get('activity_text');
    assert.equal(conflict.selected_guild, '11111111111111111');
    assert.deepEqual(JSON.parse(conflict.competing_guilds), ['33333333333333333']);
  } finally { db.close(); }
});

test('migration is idempotent', () => {
  const { db, config } = fixture([['11111111111111111', 'activity_text', 'Legacy status']]);
  try {
    const first = config.migrateLegacySettings();
    const second = config.migrateLegacySettings();
    assert.equal(first.alreadyApplied, false);
    assert.equal(second.alreadyApplied, true);
    assert.equal(config.getGlobal('activity_text'), 'Legacy status');
  } finally { db.close(); }
});

test('legacy shared feature settings seed each guild without overwriting existing custom values', () => {
  const { db, config } = fixture([['11111111111111111', 'ticket_panel_title', 'Custom A']]);
  try {
    db.prepare('INSERT INTO global_settings(key,value,updated_at) VALUES(?,?,?)').run('ticket_panel_title', 'Legacy shared panel', Date.now());
    db.prepare('INSERT INTO global_settings(key,value,updated_at) VALUES(?,?,?)').run('giveaway_title', 'Legacy giveaway', Date.now());
    const inserted = config.seedGuildFromGlobal(['11111111111111111', '22222222222222222']);
    assert.equal(inserted, 2);
    assert.equal(config.seedGuildFromGlobal(['33333333333333333']), 0);
    assert.equal(config.getGlobal('ticket_panel_title'), 'Legacy shared panel');
    assert.throws(() => config.getGuild('11111111111111111', 'ticket_panel_title'), /Unknown guild setting/);
    assert.equal(config.getGuild('11111111111111111', 'giveaway_title'), 'Legacy giveaway');
    assert.equal(config.getGuild('22222222222222222', 'giveaway_title'), 'Legacy giveaway');
  } finally { db.close(); }
});

test('empty legacy database migrates safely', () => {
  const { db, config } = fixture();
  try {
    const result = config.migrateLegacySettings();
    assert.equal(result.migratedKeys, 0);
    assert.equal(result.conflicts, 0);
    assert.equal(result.preservedRows, 0);
  } finally { db.close(); }
});
