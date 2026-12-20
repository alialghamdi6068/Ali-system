'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { EmbedBuilder } = require('discord.js');
const { manageCommunityRequest } = require('../src/community-admin');

function fixture(kind='suggestions') {
  const db = new Database(':memory:');
  db.exec("CREATE TABLE suggestions(message_id TEXT PRIMARY KEY,guild TEXT NOT NULL,author TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',channel TEXT,content TEXT,created_at INTEGER); CREATE TABLE applications(message_id TEXT PRIMARY KEY,guild TEXT NOT NULL,channel TEXT NOT NULL,applicant TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',created_at INTEGER,details TEXT NOT NULL DEFAULT '{}')");
  const table = kind;
  db.prepare(table==='suggestions'?'INSERT INTO suggestions(message_id,guild,author,status,channel,content,created_at) VALUES(?,?,?,?,?,?,?)':'INSERT INTO applications(message_id,guild,channel,applicant,status,created_at,details) VALUES(?,?,?,?,?,?,?)').run(...(table==='suggestions'?['11111111111111111','22222222222222222','33333333333333333','pending','44444444444444444','Good idea',1]:['11111111111111111','22222222222222222','44444444444444444','33333333333333333','pending',1,'{}']));
  const calls=[];
  const message={embeds:[new EmbedBuilder().setTitle('Request').setDescription('Details')],edit:async payload=>calls.push(['edit',payload])};
  const channel={id:'44444444444444444',guildId:'22222222222222222',isTextBased:()=>true,messages:{fetch:async id=>id===messageId?message:null}};
  const messageId='11111111111111111';
  const guild={id:'22222222222222222',channels:{fetch:async id=>id===channel.id?channel:null}};
  return {db,calls,guild,messageId,message,kind};
}

test('community admin accepts a suggestion and removes decision buttons', async () => {
  const f=fixture('suggestions');
  try {
    const result=await manageCommunityRequest({db:f.db,guild:f.guild,kind:'suggestions',messageId:f.messageId,action:'accepted'});
    assert.equal(result.status,'accepted');
    assert.equal(f.db.prepare('SELECT status FROM suggestions WHERE message_id=?').get(f.messageId).status,'accepted');
    assert.equal(f.calls[0][1].components.length,0);
  } finally { f.db.close(); }
});

test('community admin rejects an application and persists the decision', async () => {
  const f=fixture('applications');
  try {
    const result=await manageCommunityRequest({db:f.db,guild:f.guild,kind:'applications',messageId:f.messageId,action:'rejected'});
    assert.equal(result.status,'rejected');
    assert.equal(f.db.prepare('SELECT status FROM applications WHERE message_id=?').get(f.messageId).status,'rejected');
  } finally { f.db.close(); }
});

test('community admin prevents cross-guild actions and duplicate decisions', async () => {
  const f=fixture('suggestions');
  try {
    const otherGuild={...f.guild,id:'99999999999999999'};
    await assert.rejects(manageCommunityRequest({db:f.db,guild:otherGuild,kind:'suggestions',messageId:f.messageId,action:'accepted'}),/غير موجود/);
    await manageCommunityRequest({db:f.db,guild:f.guild,kind:'suggestions',messageId:f.messageId,action:'accepted'});
    await assert.rejects(manageCommunityRequest({db:f.db,guild:f.guild,kind:'suggestions',messageId:f.messageId,action:'rejected'}),/سبق/);
  } finally { f.db.close(); }
});
