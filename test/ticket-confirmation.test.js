const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
const admin = fs.readFileSync(path.join(__dirname, '..', 'src', 'ticket-admin.js'), 'utf8');

test('ticket close is immediate and does not ask for a reason or confirmation modal', () => {
  assert.ok(source.includes('async function requestTicketClose(i)'));
  assert.ok(source.includes('return closeTicket(i,i.message.id)'));
  assert.doesNotMatch(source, /ticket_close_confirm|ticket_close_reason|ticket_close_cancel/);
  assert.doesNotMatch(source, /setRequired\(true\).*setMinLength/);
  assert.doesNotMatch(admin, /requireCloseReason|سبب الإغلاق/);
});

test('ticket close records the actor and closes through the shared lifecycle service', () => {
  assert.ok(source.includes('async function closeTicket(i,messageId)'));
  assert.ok(source.includes("action:'close',closedBy:i.user.id,panelMessageId:original.id"));
  assert.ok(admin.includes("UPDATE tickets SET status='closed',closed_by=?,close_reason=NULL"));
  assert.ok(admin.includes("await updateTicketPanel(channel, ticket, 'closed', closedBy, null, panelMessageId)"));
});

test('ticket close is bound to the original ticket panel message', () => {
  assert.ok(source.includes('original=await i.channel.messages.fetch(messageId)'));
});
