'use strict';

const { PermissionFlagsBits: P } = require('discord.js');

function requireBotPermission(guild, permission, label, channel = null) {
  const member = guild.members.me;
  const effective = channel?.permissionsFor?.(member) || member?.permissions;
  if (!effective?.has(permission)) throw new Error('البوت ما عنده صلاحية ' + label + '.');
}

async function fetchMember(guild, userId) {
  if (typeof userId !== 'string' || !/^\d{17,20}$/.test(userId)) throw new Error('حدد عضوًا صالحًا.');
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) throw new Error('العضو غير موجود في السيرفر.');
  return member;
}

async function fetchTextChannel(guild, channelId) {
  if (typeof channelId !== 'string' || !/^\d{17,20}$/.test(channelId)) throw new Error('حدد رومًا صالحًا.');
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased?.()) throw new Error('حدد رومًا نصيًا صالحًا.');
  return channel;
}

async function executeModerationAction({ guild, action, userId, channelId, roleId, minutes, amount, seconds, reason = 'إجراء من لوحة Ali Studio' }) {
  if (!guild?.id) throw new Error('السيرفر غير موجود.');
  const safeReason = String(reason || 'بدون سبب').slice(0, 500);
  if (action === 'ban' || action === 'kick' || action === 'timeout') {
    const permissions = { ban: [P.BanMembers, 'Ban Members'], kick: [P.KickMembers, 'Kick Members'], timeout: [P.ModerateMembers, 'Moderate Members'] };
    requireBotPermission(guild, ...permissions[action]);
    const member = await fetchMember(guild, userId);
    const capability = { ban: 'bannable', kick: 'kickable', timeout: 'moderatable' }[action];
    if (!member[capability]) throw new Error('رتبة البوت ما تسمح له بتنفيذ الإجراء على هذا العضو.');
    if (action === 'ban') await member.ban({ reason: safeReason });
    if (action === 'kick') await member.kick(safeReason);
    if (action === 'timeout') {
      const duration = Number(minutes);
      if (!Number.isInteger(duration) || duration < 1 || duration > 40320) throw new Error('المدة لازم تكون بين 1 و40320 دقيقة.');
      await member.timeout(duration * 60000, safeReason);
    }
    return { action, userId: member.id };
  }
  if (action === 'clear') {
    const count = Number(amount);
    if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error('عدد الرسائل لازم يكون بين 1 و100.');
    const channel = await fetchTextChannel(guild, channelId);
    requireBotPermission(guild, P.ManageMessages, 'Manage Messages', channel);
    const result = await channel.bulkDelete(count, true);
    return { action, channelId: channel.id, deleted: result.size };
  }
  if (action === 'slowmode') {
    const duration = Number(seconds);
    if (!Number.isInteger(duration) || duration < 0 || duration > 21600) throw new Error('البطء لازم يكون بين 0 و21600 ثانية.');
    const channel = await fetchTextChannel(guild, channelId);
    requireBotPermission(guild, P.ManageChannels, 'Manage Channels', channel);
    await channel.setRateLimitPerUser(duration, safeReason);
    return { action, channelId: channel.id, seconds: duration };
  }
  if (action === 'lock' || action === 'unlock') {
    const channel = await fetchTextChannel(guild, channelId);
    requireBotPermission(guild, P.ManageChannels, 'Manage Channels', channel);
    await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: action === 'lock' ? false : null }, safeReason);
    return { action, channelId: channel.id };
  }
  if (action === 'role-add' || action === 'role-remove') {
    requireBotPermission(guild, P.ManageRoles, 'Manage Roles');
    const member = await fetchMember(guild, userId);
    if (typeof roleId !== 'string' || !/^\d{17,20}$/.test(roleId)) throw new Error('حدد رتبة صالحة.');
    const role = await guild.roles.fetch(roleId).catch(() => null);
    if (!role || role.managed || role.editable === false) throw new Error('الرتبة غير موجودة أو أن رتبة البوت أدنى منها.');
    if (action === 'role-add') await member.roles.add(role, safeReason);
    else await member.roles.remove(role, safeReason);
    return { action, userId: member.id, roleId: role.id };
  }
  throw new Error('الإجراء المطلوب غير مدعوم.');
}

module.exports = { executeModerationAction };
