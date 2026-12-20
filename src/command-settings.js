'use strict';

function normalizeDisabledCommands(value, allowedNames) {
  let parsed = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); }
    catch { throw new Error('صيغة JSON لقائمة الأوامر غير صالحة.'); }
  }
  if (!Array.isArray(parsed)) throw new Error('قائمة الأوامر المعطلة لازم تكون مصفوفة.');
  const allowed = new Set(allowedNames || []);
  const result = [];
  for (const name of parsed) {
    if (typeof name !== 'string' || !allowed.has(name)) throw new Error('اسم أمر غير معروف: ' + String(name));
    if (!result.includes(name)) result.push(name);
  }
  return result;
}

module.exports = { normalizeDisabledCommands };
