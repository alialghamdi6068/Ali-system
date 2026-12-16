require('dotenv').config();
const { REST, Routes } = require('discord.js');
const commands = require('./commands');

async function deployCommands() {
  const token = process.env.DISCORD_TOKEN;

  if (!token) {
    throw new Error('Missing DISCORD_TOKEN. Add the bot token to the hosting startup environment.');
  }

  const rest = new REST({ version: '10' }).setToken(token);

  // Resolve the application ID from the token so CLIENT_ID is not required.
  const application = await rest.get(Routes.oauth2CurrentApplication());
  if (!application?.id) {
    throw new Error('Discord did not return an application ID for this bot token.');
  }

  await rest.put(Routes.applicationCommands(application.id), { body: commands });
  console.log(`[Ali System] Successfully registered ${commands.length} global slash commands for application ${application.id}.`);
}

deployCommands().catch(error => {
  console.error('[Ali System] Slash command registration failed:', error);
  process.exitCode = 1;
});
