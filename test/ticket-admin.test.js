'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { manageTicket } = require('../src/ticket-admin');

function fixture(status = 'open', overrides = {}) {
  const db = new Database(':memory:');
  db.exec("CREATE TABLE tickets(channel TEXT PRIMARY KEY,guild TEXT NOT NULL,owner TEXT NOT NULL,status TEXT NOT NULL,created_at INTEGER NOT NULL,ticket_number INTEGER,closed_by TEXT,close_reason TEXT);");
  db.prepare('INSERT INTO tickets(channel,guild,owner,status,created_at,ticket_number) VALUES(?,?,?,?,?,?)').run('11111111111111111','22222222222222222','33333333333333333',status,1,7);
  const calls = [];
  const channel = {
    id: '11111111111111111', guildId: '22222222222222222', name: 'ticket-7', isTextBased: () => true,
    permissionOverwrites: { edit: async (user, permissions) => { calls.push(['permissions', user, permissions]); if (overrides.permissionError) throw new Error('permission failed'); } },
    messages: { fetch: async options => { calls.push(['fetch',options]); if (overrides.fetchError) throw new Error('history fetch failed'); return new Map([['1',{id:'1',createdTimestamp:1,author:{tag:'User#0001'},content:'Hello',attachments:new Map()}]]); } },
    delete: async () => { calls.push(['delete']); if (overrides.deleteError) throw new Error('channel delete failed'); }
  };
  const logs = { id:'44444444444444444', guildId:'22222222222222222', isTextBased:()=>true, send:async payload=>{calls.push(['transcript',payload.files[0].name,payload.files[0].attachment.toString('utf8')]);if(overrides.logError)throw new Error('transcript delivery failed');} };
  const guild = { id:'22222222222222222', channels:{fetch:async id=>id===channel.id?channel:id===logs.id?logs:null} };
  return { db, calls, channel, guild };
}

test('ticket admin refuses closing without a meaningful reason', async () => {
  const f = fixture();
  try {
    await assert.rejects(manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'close' }), /سبب الإغلاق/);
    assert.equal(f.calls.length, 0);
    assert.equal(f.db.prepare('SELECT status FROM tickets WHERE channel=?').get(f.channel.id).status, 'open');
  } finally { f.db.close(); }
});

test('ticket admin closes an open ticket and stores who closed it and why', async () => {
  const f = fixture();
  try {
    const result = await manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'close', closedBy:'55555555555555555', closeReason:'تم حل مشكلة العضو بنجاح' });
    assert.equal(result.status,'closed');
    const ticket = f.db.prepare('SELECT status,closed_by,close_reason FROM tickets WHERE channel=?').get(f.channel.id);
    assert.deepEqual(ticket,{status:'closed',closed_by:'55555555555555555',close_reason:'تم حل مشكلة العضو بنجاح'});
    assert.deepEqual(f.calls[0],['permissions','33333333333333333',{SendMessages:false}]);
  } finally { f.db.close(); }
});

test('ticket admin reopens a closed ticket and restores owner access', async () => {
  const f = fixture('closed');
  try {
    const result = await manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'reopen' });
    assert.equal(result.status,'open');
    assert.deepEqual(f.calls[0],['permissions','33333333333333333',{ViewChannel:true,SendMessages:true,ReadMessageHistory:true}]);
  } finally { f.db.close(); }
});

test('ticket admin saves a transcript before deleting a ticket channel', async () => {
  const f = fixture('closed');
  try {
    const result = await manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'delete', logsChannelId:'44444444444444444' });
    assert.equal(result.status,'deleted');
    assert.equal(f.calls[0][0],'fetch');
    assert.equal(f.calls[1][0],'transcript');
    assert.equal(f.calls[2][0],'delete');
    assert.equal(f.db.prepare('SELECT status FROM tickets WHERE channel=?').get(f.channel.id).status,'deleted');
  } finally { f.db.close(); }
});

test('ticket admin refuses deletion without a transcript destination', async () => {
  const f = fixture('closed');
  try {
    await assert.rejects(manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'delete' }), /روم السجلات/);
    assert.equal(f.calls.length,0);
    assert.equal(f.db.prepare('SELECT status FROM tickets WHERE channel=?').get(f.channel.id).status,'closed');
  } finally { f.db.close(); }
});

test('ticket admin never deletes a channel when transcript history cannot be fetched', async () => {
  const f = fixture('closed',{fetchError:true});
  try {
    await assert.rejects(manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'delete', logsChannelId:'44444444444444444' }), /history fetch failed/);
    assert.equal(f.calls.some(call=>call[0]==='transcript'),false);
    assert.equal(f.calls.some(call=>call[0]==='delete'),false);
    assert.equal(f.db.prepare('SELECT status FROM tickets WHERE channel=?').get(f.channel.id).status,'closed');
  } finally { f.db.close(); }
});

test('ticket admin never deletes a channel when transcript delivery fails', async () => {
  const f = fixture('closed',{logError:true});
  try {
    await assert.rejects(manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'delete', logsChannelId:'44444444444444444' }), /transcript delivery failed/);
    assert.equal(f.calls.some(call=>call[0]==='delete'),false);
    assert.equal(f.db.prepare('SELECT status FROM tickets WHERE channel=?').get(f.channel.id).status,'closed');
  } finally { f.db.close(); }
});
