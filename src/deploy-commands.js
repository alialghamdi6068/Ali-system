require('dotenv').config();
const { REST, Routes } = require('discord.js');
const commands = require('./commands');

async function deployCommands() {
  const token = process.env.DISCORD_TOKEN;
  const clientId = process.env.CLIENT_ID;

  if (!token || !clientId) {
    throw new Error('Missing DISCORD_TOKEN or CLIENT_ID in environment.');
  }

  const rest = new REST({ version: '10' }).setToken(token);
  await rest.put(Routes.applicationCommands(clientId), { body: commands });
  console.log(`Successfully registered ${commands.length} Ali System slash commands.`);
}

deployCommands().catch(error => {
  console.error('[Ali System] Slash command registration failed:', error);
  process.exitCode = 1;
});
