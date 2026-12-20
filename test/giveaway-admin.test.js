'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { manageGiveaway } = require('../src/giveaway-admin');

function fixture() {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE giveaways(message_id TEXT PRIMARY KEY,guild TEXT NOT NULL,channel TEXT NOT NULL,host TEXT NOT NULL,prize TEXT NOT NULL,winners INTEGER NOT NULL,end_at INTEGER NOT NULL,ended INTEGER NOT NULL DEFAULT 0)');
  db.prepare('INSERT INTO giveaways(message_id,guild,channel,host,prize,winners,end_at,ended) VALUES(?,?,?,?,?,?,?,?)').run('11111111111111111','22222222222222222','33333333333333333','44444444444444444','Nitro',1,Date.now()+60000,0);
  return db;
}

test('dashboard giveaway actions are scoped to the selected guild', async () => {
  const db = fixture();
  try {
    let called = 0;
    await assert.rejects(manageGiveaway({db,guildId:'99999999999999999',messageId:'11111111111111111',action:'end',finishGiveaway:async()=>{called++}}), /غير موجود/);
    assert.equal(called,0);
  } finally { db.close(); }
});

test('dashboard can end and reroll a giveaway through the bot runtime handler', async () => {
  const db = fixture();
  try {
    const calls = [];
    const finishGiveaway = async (id, reroll) => { calls.push([id,reroll]); return { winners: ['55555555555555555'] }; };
    await manageGiveaway({db,guildId:'22222222222222222',messageId:'11111111111111111',action:'end',finishGiveaway});
    await manageGiveaway({db,guildId:'22222222222222222',messageId:'11111111111111111',action:'reroll',finishGiveaway});
    assert.deepEqual(calls,[['11111111111111111',false],['11111111111111111',true]]);
  } finally { db.close(); }
});

test('dashboard giveaway rejects unsupported actions and failed runtime results', async () => {
  const db = fixture();
  try {
    await assert.rejects(manageGiveaway({db,guildId:'22222222222222222',messageId:'11111111111111111',action:'delete',finishGiveaway:async()=>({})}), /غير مدعوم/);
    await assert.rejects(manageGiveaway({db,guildId:'22222222222222222',messageId:'11111111111111111',action:'end',finishGiveaway:async()=>({error:'already ended'})}), /already ended/);
  } finally { db.close(); }
});
