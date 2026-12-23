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

test('ticket controls include staff claim and require a close reason modal', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  const admin = fs.readFileSync(path.join(__dirname, '..', 'src', 'ticket-admin.js'), 'utf8');
  assert.match(source, /setCustomId\('ticket_claim'\)/);
  assert.match(source, /ticket_close_reason/);
  assert.match(source, /setRequired\(true\).*setMinLength\(10\)/);
  assert.match(admin, /close_reason/);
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
