const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
const admin = fs.readFileSync(path.join(__dirname, '..', 'src', 'ticket-admin.js'), 'utf8');

test('ticket close requires explicit confirmation and offers cancellation', () => {
  assert.match(source, /async function requestTicketClose\(i\)/);
  assert.match(source, /ticket_close_confirm:'\+i\.message\.id/);
  assert.match(source, /setLabel\('تأكيد القفل'\)/);
  assert.match(source, /setCustomId\('ticket_close_cancel'\)/);
  assert.match(source, /i\.customId==='ticket_close_cancel'/);
  assert.match(source, /i\.customId\.startsWith\('ticket_close_confirm:'\)/);
});

test('confirmed ticket close validates reason and delegates an atomic state transition', () => {
  assert.match(source, /async function closeTicket\(i,messageId,reason\)/);
  assert.match(source, /action:'close',closedBy:i\.user\.id,closeReason:cleanReason/);
  assert.match(source, /setRequired\(true\).*setMinLength\(10\).*setMaxLength\(500\)/);
  assert.match(admin, /UPDATE tickets SET status='closed',closed_by=\?,close_reason=\?/);
});

test('ticket close modal is bound to the original ticket message', () => {
  assert.match(source, /ticket_close_reason:'\+i\.customId\.slice\('ticket_close_confirm:'\.length\)/);
  assert.match(source, /original=await i\.channel\.messages\.fetch\(messageId\)/);
});

test('ticket admin rejects empty, short, and oversized close reasons', () => {
  assert.match(admin, /value\.length < 10 \|\| value\.length > 500/);
});
