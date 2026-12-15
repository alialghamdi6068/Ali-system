require('dotenv').config();
const { REST, Routes } = require('discord.js');
const commands = require('./commands');
if (!process.env.DISCORD_TOKEN || !process.env.CLIENT_ID) throw new Error('عبّ DISCORD_TOKEN و CLIENT_ID داخل ملف .env');
const rest = new REST({version:'10'}).setToken(process.env.DISCORD_TOKEN);
rest.put(Routes.applicationCommands(process.env.CLIENT_ID), {body:commands}).then(()=>console.log('تم تسجيل أوامر Ali System')).catch(console.error);
