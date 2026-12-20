'use strict';

async function sendDirectMessages(members, message, { delayMs = 350, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  const recipients = Array.from(members || []);
  let sent = 0;
  let failed = 0;
  for (let index = 0; index < recipients.length; index++) {
    try {
      await recipients[index].user.send({ content: message, allowedMentions: { parse: [] } });
      sent++;
    } catch {
      failed++;
    }
    if (index < recipients.length - 1 && delayMs > 0) await sleep(delayMs);
  }
  return { total: recipients.length, sent, failed };
}

module.exports = { sendDirectMessages };
