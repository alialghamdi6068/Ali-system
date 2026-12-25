'use strict';

const GLOBAL_KEYS = ['activity_text', 'activity_type', 'activity_status', 'welcome_title', 'welcome_description', 'welcome_image', 'welcome_color', 'ticket_panel_title', 'ticket_panel_description', 'ticket_panel_image', 'ticket_panel_color', 'ticket_title', 'ticket_description', 'ticket_image', 'ticket_color', 'ticket_button_label'];
const GUILD_KEYS = [
  'tickets_enabled', 'welcome_enabled', 'autorole_enabled', 'logs_enabled', 'moderation_enabled',
  'suggestions_enabled', 'applications_enabled', 'giveaways_enabled', 'dm_enabled', 'embed_enabled', 'announce_enabled', 'antiraid_enabled', 'antispam_enabled', 'goodbye_enabled', 'levels_enabled',
  'giveaway_title', 'giveaway_description', 'giveaway_color', 'giveaway_button_label', 'giveaway_winner_message',
  'suggestion_title', 'suggestion_footer', 'suggestion_color', 'suggestion_accept_label', 'suggestion_reject_label',
  'application_panel_title', 'application_panel_description', 'application_button_label', 'application_title', 'application_color', 'application_accept_label', 'application_reject_label',
  'disabled_commands', 'command_shortcuts', 'logs_title', 'logs_color', 'ticket_close_button_label', 'ticket_reopen_button_label', 'ticket_delete_button_label', 'ticket_closed_title', 'ticket_closed_description', 'ticket_reopen_title', 'ticket_reopen_description',
  'goodbye_title', 'goodbye_message', 'goodbye_image', 'goodbye_color', 'levelup_message',
  'ticketcategory', 'ticketstaff', 'modrole', 'logs', 'suggestions', 'applications', 'welcome', 'autorole', 'goodbye_channel', 'levelup_channel'
];

const stringRule = (maxLength, extra = {}, scope = 'guild') => ({
  scope, type: 'string', defaultValue: '', editable: true,
  maxLength, validate: value => typeof value === 'string' && value.length <= maxLength && (!extra.pattern || extra.pattern.test(value))
});
const booleanRule = (scope = 'guild') => ({
  scope, type: 'boolean', defaultValue: 'true', editable: true,
  maxLength: 5, validate: value => value === 'true' || value === 'false'
});
const colorRule = (scope = 'guild') => ({
  scope, type: 'color', defaultValue: '#5865F2', editable: true,
  maxLength: 7, validate: value => typeof value === 'string' && /^#?[0-9a-fA-F]{6}$/.test(value)
});
const imageRule = (scope = 'guild') => ({
  scope, type: 'url', defaultValue: '', editable: true,
  maxLength: 500, validate: value => typeof value === 'string' && value.length <= 500 && (!value || /^https?:\/\/.{8,}/i.test(value))
});
const SETTING_REGISTRY = Object.freeze({
  activity_text: stringRule(128, {}, 'global'),
  activity_type: { ...stringRule(16, {}, 'global'), defaultValue: 'Playing', validate: v => ['Playing','Listening','Watching','Competing'].includes(v) },
  activity_status: { ...stringRule(16, {}, 'global'), defaultValue: 'online', validate: v => ['online','idle','dnd','invisible'].includes(v) },
  disabled_commands: { scope:'guild', type:'json', defaultValue:'[]', editable:true, maxLength:4000, validate:value=>{ if(typeof value!=='string'||value.length>4000)return false;try{const parsed=JSON.parse(value);return Array.isArray(parsed)&&parsed.every(name=>typeof name==='string'&&/^[a-z0-9_-]{1,32}$/.test(name));}catch{return false;} } },
  command_shortcuts: { scope:'guild', type:'json', defaultValue:'[]', editable:true, maxLength:4000, validate:value=>{ if(typeof value!=='string'||value.length>4000)return false;try{const parsed=JSON.parse(value);return Array.isArray(parsed)&&parsed.length<=100&&parsed.every(item=>item&&typeof item==='object'&&!Array.isArray(item)&&typeof item.alias==='string'&&/^[a-z][a-z0-9_-]{0,15}$/.test(item.alias)&&typeof item.command==='string'&&/^[a-z][a-z0-9_-]{0,31}$/.test(item.command)&&typeof item.enabled==='boolean');}catch{return false;} } },
  tickets_enabled: booleanRule(),
  welcome_enabled: booleanRule(),
  autorole_enabled: booleanRule(),
  logs_enabled: booleanRule(),
  moderation_enabled: booleanRule(),
  suggestions_enabled: booleanRule(),
  applications_enabled: booleanRule(),
  giveaways_enabled: booleanRule(),
  dm_enabled: booleanRule(),
  embed_enabled: booleanRule(),
  announce_enabled: booleanRule(),
  antiraid_enabled: booleanRule(),
  antispam_enabled: booleanRule(),
  goodbye_enabled: booleanRule(),
  levels_enabled: booleanRule(),
  levelup_message: { ...stringRule(1000), defaultValue: 'مبروك {user}! وصلت للمستوى {level} 🎉' },
  goodbye_title: { ...stringRule(256), defaultValue: 'وداعًا 👋' },
  goodbye_message: { ...stringRule(4000), defaultValue: 'غادر {user} السيرفر. نتمى نشوفك على خير.' },
  goodbye_image: imageRule(),
  goodbye_color: colorRule(),
  giveaway_title: { ...stringRule(256), defaultValue: '🎉 قيف أواي' },
  giveaway_description: { ...stringRule(4000), defaultValue: '**الجائزة:** {prize}\\n**الفائزين:** {winners}\\n**ينتهي:** {endsAt}\\nاضغط الزر تحت عشان تدخل السحب.' },
  giveaway_color: colorRule(),
  giveaway_button_label: { ...stringRule(80), defaultValue: 'دخول السحب 🎉' },
  giveaway_winner_message: { ...stringRule(1800), defaultValue: 'مبروك للفائزين {winners} — الجائزة: **{prize}**' },
  suggestion_title: { ...stringRule(256), defaultValue: 'اقتراح جديد' },
  suggestion_footer: { ...stringRule(200), defaultValue: 'اقتراح من {user}' },
  suggestion_color: colorRule(),
  suggestion_accept_label: { ...stringRule(80), defaultValue: 'قبول' },
  suggestion_reject_label: { ...stringRule(80), defaultValue: 'رفض' },
  application_panel_title: { ...stringRule(256), defaultValue: 'التقديم على طاقم السيرفر' },
  application_panel_description: { ...stringRule(4000), defaultValue: 'ودك تنضم للطاقم؟ اضغط الزر وعبّ بياناتك.' },
  application_button_label: { ...stringRule(80), defaultValue: 'قدّم الآن' },
  application_title: { ...stringRule(256), defaultValue: 'طلب انضمام جديد' },
  application_color: colorRule(),
  application_accept_label: { ...stringRule(80), defaultValue: 'قبول' },
  application_reject_label: { ...stringRule(80), defaultValue: 'رفض' },
  logs_title: { ...stringRule(256), defaultValue: '📋 سجل 𝗤𝗲𝘃𝗼𝗿𝗮' },
  logs_color: colorRule(),
  ticket_close_button_label: { ...stringRule(80), defaultValue: 'قفل التذكرة' },
  ticket_reopen_button_label: { ...stringRule(80), defaultValue: 'إعادة فتح' },
  ticket_delete_button_label: { ...stringRule(80), defaultValue: 'حذف التذكرة' },
  ticket_closed_title: { ...stringRule(256), defaultValue: 'تم إغلاق التذكرة 🔒' },
  ticket_closed_description: { ...stringRule(4000), defaultValue: 'تم إغلاق هذه التذكرة بنجاح. شكرًا لتواصلكم.' },
  ticket_reopen_title: { ...stringRule(256), defaultValue: '🔓 التذكرة رجعت مفتوحة' },
  ticket_reopen_description: { ...stringRule(4000), defaultValue: 'رقم التذكرة: **{number}**' },

  welcome_title: stringRule(256, {}, 'global'),
  welcome_description: stringRule(4000, {}, 'global'),
  welcome_image: imageRule('global'),
  welcome_color: colorRule('global'),
  ticket_panel_title: stringRule(256, {}, 'global'),
  ticket_panel_description: stringRule(4000, {}, 'global'),
  ticket_panel_image: imageRule('global'),
  ticket_panel_color: colorRule('global'),
  ticket_title: stringRule(256, {}, 'global'),
  ticket_description: stringRule(4000, {}, 'global'),
  ticket_image: imageRule('global'),
  ticket_color: colorRule('global'),
  ticket_button_label: { ...stringRule(80, {}, 'global'), defaultValue: 'افتح تذكرة' },
  ticketcategory: { scope: 'guild', type: 'discord-channel-category', defaultValue: '', editable: true, maxLength: 20, validate: v => typeof v === 'string' && (!v || /^\d{17,20}$/.test(v)) },
  ticketstaff: { scope: 'guild', type: 'discord-role', defaultValue: '', editable: true, maxLength: 20, validate: v => typeof v === 'string' && (!v || /^\d{17,20}$/.test(v)) },
  modrole: { scope: 'guild', type: 'discord-role', defaultValue: '', editable: true, maxLength: 20, validate: v => typeof v === 'string' && (!v || /^\d{17,20}$/.test(v)) },
  logs: { scope: 'guild', type: 'discord-channel', defaultValue: '', editable: true, maxLength: 20, validate: v => typeof v === 'string' && (!v || /^\d{17,20}$/.test(v)) },
  suggestions: { scope: 'guild', type: 'discord-channel', defaultValue: '', editable: true, maxLength: 20, validate: v => typeof v === 'string' && (!v || /^\d{17,20}$/.test(v)) },
  applications: { scope: 'guild', type: 'discord-channel', defaultValue: '', editable: true, maxLength: 20, validate: v => typeof v === 'string' && (!v || /^\d{17,20}$/.test(v)) },
  welcome: { scope: 'guild', type: 'discord-channel', defaultValue: '', editable: true, maxLength: 20, validate: v => typeof v === 'string' && (!v || /^\d{17,20}$/.test(v)) },
  goodbye_channel: { scope: 'guild', type: 'discord-channel', defaultValue: '', editable: true, maxLength: 20, validate: v => typeof v === 'string' && (!v || /^\d{17,20}$/.test(v)) },
  levelup_channel: { scope: 'guild', type: 'discord-channel', defaultValue: '', editable: true, maxLength: 20, validate: v => typeof v === 'string' && (!v || /^\d{17,20}$/.test(v)) },
  autorole: { scope: 'guild', type: 'discord-role', defaultValue: '', editable: true, maxLength: 20, validate: v => typeof v === 'string' && (!v || /^\d{17,20}$/.test(v)) }
});

const MIGRATION_VERSION = 'legacy-global-settings-v2';

function createConfigurationService({ db }) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A better-sqlite3 database instance is required.');



  function ensureSchema() {
    db.exec('CREATE TABLE IF NOT EXISTS global_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);' +
      "CREATE TABLE IF NOT EXISTS configuration_migrations (version TEXT PRIMARY KEY, applied_at INTEGER NOT NULL, details TEXT NOT NULL DEFAULT '{}');" +
      'CREATE TABLE IF NOT EXISTS configuration_migration_conflicts (key TEXT PRIMARY KEY, selected_guild TEXT NOT NULL, competing_guilds TEXT NOT NULL, selected_value_hash TEXT NOT NULL, detected_at INTEGER NOT NULL);');
  }

  ensureSchema();

  const globalGet = db.prepare('SELECT value FROM global_settings WHERE key=?');
  const globalAll = db.prepare('SELECT key,value FROM global_settings');
  const guildGet = db.prepare('SELECT value FROM settings WHERE guild=? AND key=?');
  const guildAll = db.prepare('SELECT key,value FROM settings WHERE guild=?');
  const globalUpsert = db.prepare('INSERT INTO global_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at');
  const guildUpsert = db.prepare('INSERT INTO settings(guild,key,value) VALUES(?,?,?) ON CONFLICT(guild,key) DO UPDATE SET value=excluded.value');

  function normalizeValues(values, scope) {
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new TypeError('Settings must be an object.');
    const entries = Object.entries(values);
    if (!entries.length || entries.length > 40) throw new TypeError('No settings to save or too many settings.');
    for (const [key, value] of entries) {
      const rule = SETTING_REGISTRY[key];
      if (!rule) throw new TypeError('Unknown setting: ' + key);
      if (rule.scope !== scope) throw new TypeError('Setting has the wrong scope: ' + key);
      if (!rule.editable || !rule.validate(value)) throw new TypeError('Invalid value for setting: ' + key);
    }
    return entries;
  }

  function getGlobal(key) {
    const rule = SETTING_REGISTRY[key];
    if (!rule || rule.scope !== 'global') throw new TypeError('Unknown global setting: ' + key);
    return globalGet.get(key)?.value ?? rule.defaultValue;
  }

  function getAllGlobal() {
    const stored = new Map(globalAll.all().map(row => [row.key, row.value]));
    return Object.fromEntries(GLOBAL_KEYS.map(key => [key, stored.get(key) ?? SETTING_REGISTRY[key].defaultValue]));
  }

  function getGuild(guildId, key) {
    if (typeof guildId !== 'string' || !guildId) throw new TypeError('A guild ID is required.');
    const rule = SETTING_REGISTRY[key];
    if (!rule || rule.scope !== 'guild') throw new TypeError('Unknown guild setting: ' + key);
    return guildGet.get(guildId, key)?.value ?? rule.defaultValue;
  }

  function getAllGuild(guildId) {
    if (typeof guildId !== 'string' || !guildId) throw new TypeError('A guild ID is required.');
    const stored = new Map(guildAll.all(guildId).map(row => [row.key, row.value]));
    return Object.fromEntries(GUILD_KEYS.map(key => [key, stored.get(key) ?? SETTING_REGISTRY[key].defaultValue]));
  }

  function setGlobal(values) {
    const entries = normalizeValues(values, 'global');
    const now = Date.now();
    db.transaction(() => {
      for (const [key, value] of entries) globalUpsert.run(key, value, now);
    })();
    return entries.map(([key]) => key);
  }

  function setGuild(guildId, values) {
    if (typeof guildId !== 'string' || !/^\d{17,20}$/.test(guildId)) throw new TypeError('Invalid guild ID.');
    const entries = normalizeValues(values, 'guild');
    db.transaction(() => {
      for (const [key, value] of entries) guildUpsert.run(guildId, key, value);
    })();
    return entries.map(([key]) => key);
  }

  function resolveConfig(guildId) {
    return { ...getAllGlobal(), ...getAllGuild(guildId) };
  }

  function seedGuildFromGlobal(guildIds) {
    if (!Array.isArray(guildIds)) throw new TypeError('Guild IDs must be an array.');
    const version = 'legacy-global-to-guild-v2';
    if (db.prepare('SELECT 1 FROM configuration_migrations WHERE version=?').get(version)) return 0;
    const seed = db.transaction(() => {
      let inserted = 0;
      const rows = globalAll.all().filter(row => SETTING_REGISTRY[row.key]?.scope === 'guild');
      const insert = db.prepare('INSERT OR IGNORE INTO settings(guild,key,value) VALUES(?,?,?)');
      for (const guildId of new Set(guildIds.map(String))) {
        if (!/^\d{17,20}$/.test(guildId)) continue;
        for (const row of rows) inserted += insert.run(guildId, row.key, row.value).changes;
      }
      db.prepare('INSERT INTO configuration_migrations(version,applied_at,details) VALUES(?,?,?)')
        .run(version, Date.now(), JSON.stringify({ inserted, guilds: guildIds.length }));
      return inserted;
    });
    return seed();
  }

  function migrateLegacySettings() {
    ensureSchema();
    const alreadyApplied = db.prepare('SELECT version FROM configuration_migrations WHERE version=?').get(MIGRATION_VERSION);
    if (alreadyApplied) {
      return { migratedKeys: 0, conflicts: db.prepare('SELECT COUNT(*) AS count FROM configuration_migration_conflicts').get().count, preservedRows: db.prepare('SELECT COUNT(*) AS count FROM settings').get().count, alreadyApplied: true };
    }

    const columns = db.prepare('PRAGMA table_info(settings)').all().map(column => column.name);
    const hasUpdatedAt = columns.includes('updated_at');
    const selectSql = hasUpdatedAt
      ? 'SELECT guild,key,value,updated_at FROM settings WHERE key IN (' + GLOBAL_KEYS.map(() => '?').join(',') + ') AND value <> ? ORDER BY key ASC, updated_at DESC, guild ASC'
      : 'SELECT guild,key,value FROM settings WHERE key IN (' + GLOBAL_KEYS.map(() => '?').join(',') + ') AND value <> ? ORDER BY key ASC, guild ASC';
    const legacyRows = db.prepare(selectSql).all(...GLOBAL_KEYS, '');
    const groups = new Map();
    for (const row of legacyRows) {
      if (!groups.has(row.key)) groups.set(row.key, []);
      groups.get(row.key).push(row);
    }

    const migrate = db.transaction(() => {
      let migratedKeys = 0;
      let conflicts = 0;
      for (const [key, rows] of groups) {
        if (globalGet.get(key)) continue;
        const selected = rows[0];
        globalUpsert.run(key, selected.value, Date.now());
        migratedKeys++;
        const distinctValues = [...new Set(rows.map(row => row.value))];
        if (distinctValues.length > 1) {
          const competingGuilds = rows.filter(row => row.value !== selected.value).map(row => row.guild);
          const hash = require('node:crypto').createHash('sha256').update(selected.value).digest('hex');
          db.prepare('INSERT OR IGNORE INTO configuration_migration_conflicts(key,selected_guild,competing_guilds,selected_value_hash,detected_at) VALUES(?,?,?,?,?)')
            .run(key, selected.guild, JSON.stringify(competingGuilds), hash, Date.now());
          conflicts++;
        }
      }
      const details = { migratedKeys, conflicts, legacyRows: legacyRows.length, strategy: hasUpdatedAt ? 'latest-updated-at-then-guild-id' : 'first-non-empty-by-guild-id' };
      db.prepare('INSERT INTO configuration_migrations(version,applied_at,details) VALUES(?,?,?)').run(MIGRATION_VERSION, Date.now(), JSON.stringify(details));
      return { ...details, preservedRows: db.prepare('SELECT COUNT(*) AS count FROM settings').get().count, alreadyApplied: false };
    });
    return migrate();
  }

  return { getGlobal, getAllGlobal, setGlobal, getGuild, getAllGuild, setGuild, resolveConfig, seedGuildFromGlobal, migrateLegacySettings };
}

module.exports = { createConfigurationService, SETTING_REGISTRY, GLOBAL_KEYS, GUILD_KEYS };