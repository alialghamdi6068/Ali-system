'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDatabaseBackup } = require('../src/backup-service');

test('database backup contains a consistent copy of the live SQLite data', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qevora-backup-'));
  const db = { name: path.join(root, 'live.sqlite'), backup: async destination => fs.writeFileSync(destination, 'consistent snapshot') };
  try {
    const backup = await createDatabaseBackup(db, { directory: path.join(root, 'backups'), now: 1700000000000 });
    assert.equal(fs.readFileSync(path.join(root, 'backups', backup.name), 'utf8'), 'consistent snapshot');
    assert.equal(backup.name, 'backup-1700000000000.sqlite');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('database backup retention keeps only the newest configured snapshots', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qevora-retention-'));
  const backupDir = path.join(root, 'backups');
  fs.mkdirSync(backupDir);
  const db = { name: path.join(root, 'live.sqlite'), backup: async destination => fs.writeFileSync(destination, 'snapshot') };
  for (let i = 0; i < 10; i++) fs.writeFileSync(path.join(backupDir, `backup-${1700000000000 + i}.sqlite`), 'old');
  try {
    await createDatabaseBackup(db, { directory: backupDir, keep: 10, now: 1700000000010 });
    const names = fs.readdirSync(backupDir).sort();
    assert.equal(names.length, 10);
    assert.ok(names.includes('backup-1700000000010.sqlite'));
    assert.ok(!names.includes('backup-1700000000000.sqlite'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('in-memory databases are rejected because they cannot be backed up as files', async () => {
  const db = { name: ':memory:', backup: async () => {} };
  await assert.rejects(createDatabaseBackup(db), /file-backed SQLite database/);
});
