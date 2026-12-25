'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { createLevelingService } = require('../src/leveling-service');

function fixture() {
  const db = new Database(':memory:');
  let timestamp = 1000;
  const service = createLevelingService({ db, now: () => timestamp, randomXp: () => 100 });
  return { db, service, advance: ms => { timestamp += ms; } };
}

test('awards XP once per cooldown and calculates level progression', () => {
  const f = fixture();
  try {
    const first = f.service.recordMessage('11111111111111111', '22222222222222222');
    assert.deepEqual({ awarded:first.awarded, gained:first.gained, xp:first.xp, level:first.level, levelUp:first.levelUp }, { awarded:true, gained:100, xp:100, level:1, levelUp:true });
    const blocked = f.service.recordMessage('11111111111111111', '22222222222222222');
    assert.equal(blocked.reason, 'cooldown');
    assert.equal(blocked.xp, 100);
    f.advance(60_001);
    const second = f.service.recordMessage('11111111111111111', '22222222222222222');
    assert.equal(second.xp, 200);
    assert.equal(second.level, 1);
    f.advance(60_001);
    const third = f.service.recordMessage('11111111111111111', '22222222222222222');
    assert.equal(third.level, 2);
    assert.equal(third.levelUp, true);
  } finally { f.db.close(); }
});

test('rank and leaderboard are isolated by guild and ordered by level then XP', () => {
  const f = fixture();
  try {
    f.service.recordMessage('11111111111111111', '22222222222222222');
    f.advance(60_001);
    f.service.recordMessage('11111111111111111', '22222222222222223');
    f.advance(60_001);
    f.service.recordMessage('11111111111111111', '22222222222222222');
    const board = f.service.getLeaderboard('11111111111111111');
    assert.equal(board[0].userId, '22222222222222222');
    assert.equal(f.service.getRank('11111111111111111', '22222222222222222').rank, 1);
    assert.deepEqual(f.service.getLeaderboard('33333333333333333'), []);
  } finally { f.db.close(); }
});

test('rejects malformed Discord IDs and bounds leaderboard size', () => {
  const f = fixture();
  try {
    assert.throws(() => f.service.recordMessage('bad', '22222222222222222'), /Valid guild and user IDs/);
    assert.equal(f.service.getLeaderboard('11111111111111111', 100).length, 0);
  } finally { f.db.close(); }
});
