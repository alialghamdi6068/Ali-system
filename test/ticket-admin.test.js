'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { manageTicket } = require('../src/ticket-admin');
const { EmbedBuilder } = require('discord.js');

function fixture(status = 'open', overrides = {}) {
  const db = new Database(':memory:');
  db.exec("CREATE TABLE tickets(channel TEXT PRIMARY KEY,guild TEXT NOT NULL,owner TEXT NOT NULL,status TEXT NOT NULL,created_at INTEGER NOT NULL,ticket_number INTEGER,message_id TEXT,assigned_to TEXT,closed_by TEXT,close_reason TEXT);");
  db.prepare('INSERT INTO tickets(channel,guild,owner,status,created_at,ticket_number,message_id) VALUES(?,?,?,?,?,?,?)').run('11111111111111111','22222222222222222','33333333333333333',status,1,7,'66666666666666666');
  const calls = [];
  const message = {id:'66666666666666666',channelId:'11111111111111111',embeds:[new EmbedBuilder().setTitle('Original ticket').setDescription('Ticket is open.')],edit:async payload=>{calls.push(['panel',payload]);if(overrides.panelError)throw new Error('panel update failed');message.lastEdit=payload;return message;}};
  const channel = {
    id: '11111111111111111', guildId: '22222222222222222', name: 'ticket-7', isTextBased: () => true,
    permissionOverwrites: { edit: async (user, permissions) => { calls.push(['permissions', user, permissions]); if (overrides.permissionError) throw new Error('permission failed'); } },
    messages: { fetch: async options => { calls.push(['fetch',options]); if (overrides.fetchError && typeof options !== 'string') throw new Error('history fetch failed'); if (options === '66666666666666666') return message; return new Map([['1',{id:'1',createdTimestamp:1,author:{tag:'User#0001'},content:'Hello',attachments:new Map()}]]); } },
    delete: async () => { calls.push(['delete']); if (overrides.deleteError) throw new Error('channel delete failed'); }
  };
  const logs = { id:'44444444444444444', guildId:'22222222222222222', isTextBased:()=>true, send:async payload=>{calls.push(['transcript',payload.files[0].name,payload.files[0].attachment.toString('utf8')]);if(overrides.logError)throw new Error('transcript delivery failed');} };
  const guild = { id:'22222222222222222', channels:{fetch:async id=>id===channel.id?channel:id===logs.id?logs:null} };
  return { db, calls, channel, guild, message };
}

test('ticket admin closes an open ticket without asking for a reason', async () => {
  const f = fixture();
  try {
    const result = await manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'close', closedBy:'55555555555555555' });
    assert.equal(result.status,'closed');
    const ticket = f.db.prepare('SELECT status,closed_by,close_reason FROM tickets WHERE channel=?').get(f.channel.id);
    assert.deepEqual(ticket,{status:'closed',closed_by:'55555555555555555',close_reason:null});
    assert.deepEqual(f.calls[0],['permissions','33333333333333333',{SendMessages:false}]);
    assert.ok(f.calls.some(call=>call[0]==='panel'));
    assert.match(f.message.lastEdit.embeds[0].data.description,/تم إغلاق التذكرة بواسطة/);
    assert.doesNotMatch(f.message.lastEdit.embeds[0].data.description,/سبب الإغلاق/);
    assert.deepEqual(f.message.lastEdit.components[0].components.map(button=>button.data.custom_id),['ticket_reopen','ticket_delete']);
  } finally { f.db.close(); }
});

test('ticket admin rolls back close when the ticket panel cannot be updated', async () => {
  const f = fixture('open',{panelError:true});
  try {
    await assert.rejects(manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'close', closedBy:'55555555555555555' }), /panel update failed/);
    assert.equal(f.db.prepare('SELECT status FROM tickets WHERE channel=?').get(f.channel.id).status,'open');
    assert.ok(f.calls.some(call=>call[0]==='permissions'&&call[2].SendMessages===true));
  } finally { f.db.close(); }
});

test('ticket admin reopens a closed ticket and restores owner access', async () => {
  const f = fixture('closed');
  try {
    const result = await manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'reopen' });
    assert.equal(result.status,'open');
    assert.deepEqual(f.calls[0],['permissions','33333333333333333',{ViewChannel:true,SendMessages:true,ReadMessageHistory:true}]);
    assert.ok(f.calls.some(call=>call[0]==='panel'));
    assert.deepEqual(f.message.lastEdit.components[0].components.map(button=>button.data.custom_id),['ticket_claim','ticket_close']);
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

test('ticket admin rolls back close when the ticket panel cannot be updated', async () => {
  const f = fixture('open',{panelError:true});
  try {
    await assert.rejects(manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'close', closedBy:'55555555555555555', closeReason:'تم حل مشكلة العضو بنجاح' }), /panel update failed/);
    assert.equal(f.db.prepare('SELECT status FROM tickets WHERE channel=?').get(f.channel.id).status,'open');
    assert.ok(f.calls.some(call=>call[0]==='permissions'&&call[2].SendMessages===true));
  } finally { f.db.close(); }
});

test('ticket admin refuses to delete an open ticket', async () => {
  const f = fixture('open');
  try {
    await assert.rejects(manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'delete', logsChannelId:'44444444444444444' }), /اقفل التذكرة أول/);
    assert.equal(f.calls.length,0);
    assert.equal(f.db.prepare('SELECT status FROM tickets WHERE channel=?').get(f.channel.id).status,'open');
  } finally { f.db.close(); }
});

test('ticket admin refuses to store a transcript in the ticket channel itself', async () => {
  const f = fixture('closed');
  try {
    await assert.rejects(manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'delete', logsChannelId:f.channel.id }), /روم سجلات مختلف/);
    assert.equal(f.calls.length,0);
  } finally { f.db.close(); }
});

test('ticket admin lets one staff member claim an open ticket and prevents another claim', async () => {
  const f = fixture();
  try {
    const first = await manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'claim', actorId:'55555555555555555' });
    assert.equal(first.assignedTo,'55555555555555555');
    assert.equal(first.alreadyClaimed,false);
    const stored = f.db.prepare('SELECT assigned_to FROM tickets WHERE channel=?').get(f.channel.id);
    assert.equal(stored.assigned_to,'55555555555555555');
    await assert.rejects(
      manageTicket({ db:f.db, guild:f.guild, channelId:f.channel.id, action:'claim', actorId:'77777777777777777' }),
      /مستلمة بالفعل/
    );
  } finally { f.db.close(); }
});
