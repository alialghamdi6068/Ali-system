'use strict';
const fs = require('node:fs');
const path = require('node:path');

async function createDatabaseBackup(db, { directory, keep = 10, now = Date.now() } = {}) {
  if (!db || !db.name || db.name === ':memory:' || typeof db.backup !== 'function') {
    throw new Error('A file-backed SQLite database is required for backup.');
  }
  if (!Number.isInteger(keep) || keep < 1) throw new TypeError('keep must be a positive integer');
  const backupDir = path.resolve(directory || path.join(path.dirname(path.resolve(db.name)), 'backups'));
  fs.mkdirSync(backupDir, { recursive: true });
  let timestamp = Math.floor(Number(now));
  if (!Number.isSafeInteger(timestamp) || timestamp < 0) throw new TypeError('now must be a valid timestamp');
  let name;
  do { name = 'backup-' + timestamp + '.sqlite'; timestamp += 1; }
  while (fs.existsSync(path.join(backupDir, name)));
  const destination = path.join(backupDir, name);
  await db.backup(destination);
  const snapshots = fs.readdirSync(backupDir)
    .filter(file => /^backup-\d{13}\.sqlite$/.test(file))
    .map(file => ({ file, timestamp: Number(file.slice(7, -7)) }))
    .sort((a, b) => b.timestamp - a.timestamp);
  for (const old of snapshots.slice(keep)) fs.unlinkSync(path.join(backupDir, old.file));
  const stat = fs.statSync(destination);
  return { name, size: stat.size, createdAt: stat.mtimeMs };
}

module.exports = { createDatabaseBackup };
