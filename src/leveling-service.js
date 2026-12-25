'use strict';

const { randomInt } = require('node:crypto');

function xpRequiredForLevel(level) {
  const next = Math.max(1, Math.floor(Number(level) || 0) + 1);
  return 100 * next + 25 * next * (next - 1);
}

function levelForXp(xp) {
  let level = 0;
  while (xp >= xpRequiredForLevel(level)) level++;
  return level;
}

function createLevelingService({ db, now = Date.now, randomXp = () => randomInt(15, 26), cooldownMs = 60_000 } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A better-sqlite3 database instance is required.');
  db.exec('CREATE TABLE IF NOT EXISTS member_levels(guild TEXT NOT NULL,user TEXT NOT NULL,xp INTEGER NOT NULL DEFAULT 0,level INTEGER NOT NULL DEFAULT 0,last_message_at INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(guild,user)); CREATE INDEX IF NOT EXISTS idx_member_levels_leaderboard ON member_levels(guild,level DESC,xp DESC);');
  const getRow = db.prepare('SELECT guild,user,xp,level,last_message_at FROM member_levels WHERE guild=? AND user=?');
  const upsert = db.prepare('INSERT INTO member_levels(guild,user,xp,level,last_message_at) VALUES(?,?,?,?,?) ON CONFLICT(guild,user) DO UPDATE SET xp=excluded.xp,level=excluded.level,last_message_at=excluded.last_message_at');

  function recordMessage(guildId, userId) {
    if (typeof guildId !== 'string' || !/^\d{17,20}$/.test(guildId) || typeof userId !== 'string' || !/^\d{17,20}$/.test(userId)) throw new TypeError('Valid guild and user IDs are required.');
    const timestamp = Number(now());
    const current = getRow.get(guildId, userId) || { xp: 0, level: 0, last_message_at: 0 };
    if (getRow.get(guildId, userId) && timestamp - current.last_message_at < cooldownMs) return { awarded: false, reason: 'cooldown', xp: current.xp, level: current.level, gained: 0, levelUp: false };
    const gained = Math.max(1, Math.min(100, Math.floor(Number(randomXp()) || 0)));
    const xp = current.xp + gained;
    const level = levelForXp(xp);
    upsert.run(guildId, userId, xp, level, timestamp);
    return { awarded: true, reason: null, xp, level, gained, previousLevel: current.level, levelUp: level > current.level, nextLevelXp: xpRequiredForLevel(level) };
  }

  function getRank(guildId, userId) {
    const row = getRow.get(guildId, userId);
    if (!row) return null;
    const rank = db.prepare('SELECT COUNT(*) + 1 AS rank FROM member_levels WHERE guild=? AND (level>? OR (level=? AND xp>?))').get(guildId, row.level, row.level, row.xp).rank;
    return { ...row, rank, nextLevelXp: xpRequiredForLevel(row.level) };
  }

  function getLeaderboard(guildId, limit = 10) {
    const safeLimit = Math.max(1, Math.min(25, Math.floor(Number(limit) || 10)));
    return db.prepare('SELECT user AS userId,xp,level FROM member_levels WHERE guild=? ORDER BY level DESC,xp DESC,user ASC LIMIT ?').all(guildId, safeLimit);
  }

  return { recordMessage, getRank, getLeaderboard, xpRequiredForLevel, levelForXp };
}

module.exports = { createLevelingService, xpRequiredForLevel, levelForXp };
