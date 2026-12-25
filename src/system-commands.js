'use strict';

const SYSTEM_COMMANDS = Object.freeze({
  tickets_enabled: ['ticketpanel', 'ticketdelete'],
  giveaways_enabled: ['giveaway', 'reroll'],
  suggestions_enabled: ['suggest'],
  applications_enabled: ['applicationpanel'],
  moderation_enabled: ['ban', 'kick', 'timeout', 'clear', 'slowmode', 'lock', 'unlock', 'role'],
  welcome_enabled: ['welcome'],
  autorole_enabled: ['autorole'],
  logs_enabled: ['logs'],
  dm_enabled: ['dm'],
  embed_enabled: ['embed'],
  announce_enabled: ['announce'],
  levels_enabled: ['rank', 'leaderboard']
});

const SYSTEM_DASHBOARD_PAGES = Object.freeze({
  tickets_enabled: 'tickets',
  giveaways_enabled: 'giveaways',
  suggestions_enabled: 'suggestions-center',
  applications_enabled: 'applications-center',
  moderation_enabled: 'moderation',
  welcome_enabled: 'welcome-section',
  embed_enabled: 'embed-editor',
  announce_enabled: 'announce-editor',
  levels_enabled: 'leveling'
});

function getEnabledCommands(commandNames, settings = {}) {
  const disabled = new Set();
  for (const [setting, names] of Object.entries(SYSTEM_COMMANDS)) {
    if (String(settings[setting] ?? 'true') === 'false') {
      for (const name of names) disabled.add(name);
    }
  }
  return (commandNames || []).filter(name => !disabled.has(name));
}

module.exports = { SYSTEM_COMMANDS, SYSTEM_DASHBOARD_PAGES, getEnabledCommands };
