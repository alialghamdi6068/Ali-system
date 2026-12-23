const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');

test('ticket close requires explicit confirmation and offers cancellation', () => {
  assert.match(source, /async function requestTicketClose\(i\)/);
  assert.match(source, /ticket_close_confirm:'\+i\.message\.id/);
  assert.match(source, /setLabel\('تأكيد القفل'\)/);
  assert.match(source, /setCustomId\('ticket_close_cancel'\)/);
  assert.match(source, /i\.customId==='ticket_close_cancel'/);
  assert.match(source, /i\.customId\.startsWith\('ticket_close_confirm:'\)/);
});

test('confirmed ticket close updates the original ticket message and leaves reopen controls', () => {
  assert.match(source, /async function closeTicket\(i,messageId,reason\)/);
  assert.match(source, /status='closed',closed_by=\?,close_reason=\?/);
  assert.match(source, /original\.edit\(\{embeds:\[makeCard\([\s\S]*?components:\[ticketButtons\(true,i\.guildId\)\]\}\)/);
  assert.match(source, /ticket_close_confirm:'\.length\)\)/);
});
