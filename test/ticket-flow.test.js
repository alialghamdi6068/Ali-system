'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createTicketCreationGate } = require('../src/ticket-service');

test('ticket creation gate rejects a concurrent duplicate and releases cleanly', () => {
  const gate = createTicketCreationGate();
  const release = gate.acquire('guild-1', 'user-1');
  assert.equal(typeof release, 'function');
  assert.equal(gate.acquire('guild-1', 'user-1'), null);
  assert.equal(typeof gate.acquire('guild-1', 'user-2'), 'function');
  release();
  assert.equal(typeof gate.acquire('guild-1', 'user-1'), 'function');
});

test('ticket controls require a reason before closing and retain staff claim', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  const admin = fs.readFileSync(path.join(__dirname, '..', 'src', 'ticket-admin.js'), 'utf8');
  assert.match(source, /setCustomId\('ticket_claim'\)/);
  assert.match(source, /ticket_close_reason:'\+i\.message\.id/);
  assert.match(source, /setRequired\(true\).*setMinLength\(10\).*setMaxLength\(500\)/);
  assert.match(source, /closeReason:cleanReason/);
  assert.match(admin, /close_reason=\?/);
  assert.match(source, /assigned_to/);
});

test('ticket creation acknowledges the interaction and releases its duplicate guard', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  assert.match(source, /ticketCreationGate\.acquire\(i\.guildId,i\.user\.id\)/);
  assert.match(source, /await i\.deferReply\(\{flags:MessageFlags\.Ephemeral\}\)/);
  assert.match(source, /try\{\s*await i\.deferReply/);
  assert.match(source, /finally\s*\{\s*releaseTicketCreation\(\)/);
});

test('ticket creation repairs stale open records without deleting ticket history', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  assert.match(source, /existingChannel=await i\.guild\.channels\.fetch\(old\.channel\)/);
  assert.match(source, /UPDATE tickets SET status='deleted' WHERE channel=\? AND guild=\? AND status='open'/);
});

test('ticket close, reopen and delete use the shared lifecycle service', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  assert.match(source, /manageTicket\(\{db,guild:i\.guild,channelId:i\.channelId,action:'close'/);
  assert.match(source, /action:'reopen'/);
  assert.match(source, /action:'delete'/);
});

const { extractTicketOwnerId, inferTicketStatus } = require('../src/ticket-admin');

test('ticket recovery finds owner mentions in message content and embed fields', () => {
  assert.equal(extractTicketOwnerId([{ content: 'Owner: <@12345678901234567>' }]), '12345678901234567');
  assert.equal(extractTicketOwnerId([{ embeds: [{ description: 'Ticket opened', fields: [{ name: 'Owner', value: '<@!12345678901234568>' }] }] }]), '12345678901234568');
});

test('ticket recovery derives state from panel controls and permission fallback', () => {
  assert.equal(inferTicketStatus({ components: [{ components: [{ customId: 'ticket_reopen' }] }] }, null), 'closed');
  assert.equal(inferTicketStatus({ components: [{ components: [{ customId: 'ticket_claim' }] }] }, null), 'open');
  assert.equal(inferTicketStatus(null, { deny: { has: name => name === 'SendMessages' }, allow: { has: () => false } }), 'closed');
  assert.equal(inferTicketStatus(null, { allow: { has: name => name === 'SendMessages' }, deny: { has: () => false } }), 'open');
  assert.equal(inferTicketStatus(null, null), null);
});

test('ticket claiming is routed through the shared lifecycle service', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  assert.match(source, /action:'claim',actorId:i\.user\.id/);
});

test('ticket recovery prioritizes the ticket panel owner over later chat mentions', () => {
  const { extractTicketOwnerId } = require('../src/ticket-admin');
  const panel = { id: 'panel', embeds: [{ description: 'مرحبًا <@12345678901234567>' }] };
  const later = { id: 'later', content: 'تم تحويل الموضوع إلى <@12345678901234568>' };
  assert.equal(extractTicketOwnerId([panel, later]), '12345678901234567');
});
test('ticket handlers surface the actual recovery failure instead of a generic unregistered message', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  assert.match(source, /تعذر التحقق من التذكرة',error\.message/);
  assert.doesNotMatch(source, /ما قدرت أتحقق من سجل التذكرة/);
});

test('ticket user-facing replies do not expose technical error codes or raw ticket states', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  assert.doesNotMatch(source, /رمز الخطأ:/);
  assert.doesNotMatch(source, /حالة التذكرة الحالية:/);
  assert.match(source, /ما تقدر تنفّذ هالإجراء لأن التذكرة/);
  assert.match(source, /رابط رسالة السحب من ديسكورد/);
});
test('ticket transcripts use readable author names instead of Discord ID mentions', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'ticket-admin.js'), 'utf8');
  assert.match(source, /message\.author\?\.username/);
  assert.doesNotMatch(source, /const author = message\.author\?\.id \? '<@'/);
});


test('ticket close uses the exact panel message that initiated the close interaction', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  const admin = fs.readFileSync(path.join(__dirname, '..', 'src', 'ticket-admin.js'), 'utf8');
  assert.match(source, /action:'close',closedBy:i\.user\.id,panelMessageId:original\.id/);
  assert.match(admin, /const panelMessageId = preferredMessageId \|\| ticket\.message_id/);
  assert.match(admin, /updateTicketPanel\(channel, ticket, 'closed', closedBy, reason, panelMessageId\)/);
});


test('ticket opening replies render Discord channel mentions instead of raw channel IDs', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  assert.match(source, /تابع طلبك من هنا: <#'\+existingChannel\.id\+'>/);
  assert.match(source, /روم التذكرة:\*\* <#'\+ch\.id\+'>/);
  assert.doesNotMatch(source, /روم التذكرة:\*\* '\+ch\+'/);
});

test('claiming a ticket sends a public confirmation mentioning the staff member', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  assert.match(source, /تم استلام التذكرة بواسطة '\+i\.user\.toString\(\)/);
  assert.match(source, /allowedMentions:\{users:\[i\.user\.id\]\}/);
});
