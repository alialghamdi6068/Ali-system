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

test('migration picks a deterministic global value and records conflicts without changing legacy rows', () => {
  const rows = [
    ['33333333333333333', 'ticket_panel_title', 'Third server title'],
    ['11111111111111111', 'ticket_panel_title', 'First server title'],
    ['22222222222222222', 'logs', '55555555555555555']
  ];
  const { db, config } = fixture(rows);
  try {
    const before = db.prepare('SELECT guild,key,value FROM settings ORDER BY guild,key').all();
    const result = config.migrateLegacySettings();
    const after = db.prepare('SELECT guild,key,value FROM settings ORDER BY guild,key').all();
    assert.equal(config.getGlobal('ticket_panel_title'), 'First server title');
    assert.equal(result.migratedKeys, 1);
    assert.equal(result.conflicts, 1);
    assert.deepEqual(after, before);
    const conflict = db.prepare('SELECT selected_guild,competing_guilds FROM configuration_migration_conflicts WHERE key=?').get('ticket_panel_title');
    assert.equal(conflict.selected_guild, '11111111111111111');
    assert.deepEqual(JSON.parse(conflict.competing_guilds), ['33333333333333333']);
  } finally { db.close(); }
});

test('migration is idempotent', () => {
  const { db, config } = fixture([['11111111111111111', 'welcome_title', 'Welcome']]);
  try {
    const first = config.migrateLegacySettings();
    const second = config.migrateLegacySettings();
    assert.equal(first.alreadyApplied, false);
    assert.equal(second.alreadyApplied, true);
    assert.equal(config.getGlobal('welcome_title'), 'Welcome');
  } finally { db.close(); }
});

test('existing global values are not overwritten by legacy values', () => {
  const { db, config } = fixture([['11111111111111111', 'ticket_title', 'Legacy']]);
  try {
    config.setGlobal({ ticket_title: 'Already configured' });
    config.migrateLegacySettings();
    assert.equal(config.getGlobal('ticket_title'), 'Already configured');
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
