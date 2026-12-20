'use strict';

async function createTicketChannel({ createChannel, sendInitialMessage, persist }) {
  if (typeof createChannel !== 'function' || typeof sendInitialMessage !== 'function' || typeof persist !== 'function') {
    throw new TypeError('Ticket creation requires createChannel, sendInitialMessage and persist callbacks.');
  }
  let channel;
  try {
    channel = await createChannel();
    await sendInitialMessage(channel);
    await persist(channel);
    return channel;
  } catch (error) {
    if (channel) await channel.delete('Ticket setup failed').catch(() => {});
    throw error;
  }
}

function getTicketPermissionProblem({ canManageChannels, canManageRoles, botRoleAboveStaff }) {
  if (!canManageChannels) return 'Manage Channels';
  if (!canManageRoles) return 'Manage Roles';
  if (!botRoleAboveStaff) return 'role hierarchy';
  return null;
}

module.exports = { createTicketChannel, getTicketPermissionProblem };
