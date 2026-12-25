require('dotenv').config();
const {Client,GatewayIntentBits,Partials,PermissionsBitField,EmbedBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,ChannelType,ModalBuilder,TextInputBuilder,TextInputStyle,AttachmentBuilder,REST,Routes,MessageFlags}=require('discord.js');
const commands=require('./commands');
const {startDashboard}=require('./dashboard');
const fs=require('node:fs');const path=require('node:path');
const Database=require('better-sqlite3');const {randomInt,randomBytes}=require('node:crypto');const {parseHexColor,pickWinners,formatTicketNumber}=require('./utils');
const {createTicketChannel,getTicketPermissionProblem,createTicketCreationGate}=require('./ticket-service');
const {manageTicket,getOrRecoverTicket}=require('./ticket-admin');
const {sendDirectMessages}=require('./dm-service');
const {getEnabledCommands}=require('./system-commands');
const {createConfigurationService}=require('./configuration');
const {createAbuseGuard}=require('./abuse-guard');
const {createLevelingService}=require('./leveling-service');
if(!process.env.DISCORD_TOKEN)throw new Error('حط DISCORD_TOKEN في ملف .env');
const projectRoot=path.resolve(__dirname,'..');
const databasePath=process.env.DATABASE_PATH?.trim()?path.resolve(projectRoot,process.env.DATABASE_PATH.trim()):path.join(projectRoot,'ali-system.sqlite');
const db=new Database(databasePath);db.pragma('journal_mode = WAL');db.pragma('foreign_keys = ON');db.pragma('busy_timeout = 5000');
console.log('[𝗤𝗲𝘃𝗼𝗿𝗮] SQLite database:',databasePath);
db.exec("CREATE TABLE IF NOT EXISTS settings(guild TEXT NOT NULL,key TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(guild,key));CREATE TABLE IF NOT EXISTS tickets(channel TEXT PRIMARY KEY,guild TEXT NOT NULL,owner TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',created_at INTEGER NOT NULL,ticket_number INTEGER);CREATE TABLE IF NOT EXISTS ticket_counters(guild TEXT PRIMARY KEY,last_number INTEGER NOT NULL DEFAULT 0);CREATE TABLE IF NOT EXISTS giveaways(message_id TEXT PRIMARY KEY,guild TEXT NOT NULL,channel TEXT NOT NULL,host TEXT NOT NULL,prize TEXT NOT NULL,winners INTEGER NOT NULL,end_at INTEGER NOT NULL,ended INTEGER NOT NULL DEFAULT 0);CREATE TABLE IF NOT EXISTS giveaway_entries(message_id TEXT NOT NULL,user_id TEXT NOT NULL,PRIMARY KEY(message_id,user_id));CREATE TABLE IF NOT EXISTS suggestions(message_id TEXT PRIMARY KEY,guild TEXT NOT NULL,author TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',channel TEXT,content TEXT,created_at INTEGER);CREATE TABLE IF NOT EXISTS applications(message_id TEXT PRIMARY KEY,guild TEXT NOT NULL,channel TEXT NOT NULL,applicant TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',created_at INTEGER,details TEXT NOT NULL DEFAULT '{}');");
const suggestionColumns=db.prepare('PRAGMA table_info(suggestions)').all().map(column=>column.name);
if(!suggestionColumns.includes('channel'))db.exec('ALTER TABLE suggestions ADD COLUMN channel TEXT');
if(!suggestionColumns.includes('content'))db.exec('ALTER TABLE suggestions ADD COLUMN content TEXT');
if(!suggestionColumns.includes('created_at'))db.exec('ALTER TABLE suggestions ADD COLUMN created_at INTEGER');
const configuration=createConfigurationService({db});
const migrationApplied=db.prepare("SELECT 1 FROM configuration_migrations WHERE version='legacy-global-settings-v1'").get();
if(!migrationApplied && db.name && db.name!==':memory:') {
 const backupDir=path.join(path.dirname(path.resolve(db.name)),'backups');
 fs.mkdirSync(backupDir,{recursive:true});
 const backupPath=path.join(backupDir,'backup-'+Date.now()+'.sqlite');
 db.exec("VACUUM INTO '"+backupPath.replace(/'/g,"''")+"'");
 console.log('[𝗤𝗲𝘃𝗼𝗿𝗮] Pre-migration backup created:',path.basename(backupPath));
}
const rowsBefore=db.prepare('SELECT COUNT(*) AS count FROM settings').get().count;
const integrityBefore=db.pragma('integrity_check',{simple:true});
if(integrityBefore!=='ok')throw new Error('SQLite integrity check failed before configuration migration: '+integrityBefore);
const migrationResult=configuration.migrateLegacySettings();
const rowsAfter=db.prepare('SELECT COUNT(*) AS count FROM settings').get().count;
const integrityAfter=db.pragma('integrity_check',{simple:true});
if(rowsAfter!==rowsBefore||integrityAfter!=='ok')throw new Error('Configuration migration verification failed; legacy settings were not preserved.');
if(!migrationResult.alreadyApplied)console.log('[𝗤𝗲𝘃𝗼𝗿𝗮] Configuration migration:',JSON.stringify(migrationResult));
const ticketColumns=db.prepare('PRAGMA table_info(tickets)').all().map(c=>c.name);
if(!ticketColumns.includes('ticket_number'))db.exec('ALTER TABLE tickets ADD COLUMN ticket_number INTEGER');
if(!ticketColumns.includes('message_id'))db.exec('ALTER TABLE tickets ADD COLUMN message_id TEXT');
for(const [column,definition] of [['assigned_to','TEXT'],['closed_by','TEXT'],['close_reason','TEXT']]){
 if(!ticketColumns.includes(column))db.exec('ALTER TABLE tickets ADD COLUMN '+column+' '+definition);
}
const oldTickets=db.prepare('SELECT channel,guild FROM tickets WHERE ticket_number IS NULL ORDER BY created_at,channel').all();
const assignOld=db.prepare('UPDATE tickets SET ticket_number=? WHERE channel=?');
const seedCounter=db.prepare('INSERT INTO ticket_counters(guild,last_number) VALUES(?,?) ON CONFLICT(guild) DO UPDATE SET last_number=MAX(last_number,excluded.last_number)');
const oldByGuild=new Map();
for(const t of oldTickets){const n=(oldByGuild.get(t.guild)||0)+1;oldByGuild.set(t.guild,n);assignOld.run(n,t.channel);}
for(const [guild,n] of oldByGuild)seedCounter.run(guild,n);
db.prepare("INSERT OR IGNORE INTO ticket_counters(guild,last_number) SELECT guild,COALESCE(MAX(ticket_number),0) FROM tickets GROUP BY guild").run();
const nextTicketNumber=db.transaction(guildId=>{const row=db.prepare('SELECT last_number FROM ticket_counters WHERE guild=?').get(guildId);const number=(row?.last_number||0)+1;db.prepare('INSERT INTO ticket_counters(guild,last_number) VALUES(?,?) ON CONFLICT(guild) DO UPDATE SET last_number=excluded.last_number').run(guildId,number);return number;});
const get=(g,k)=>db.prepare('SELECT value FROM settings WHERE guild=? AND key=?').get(g,k)?.value;
const set=(g,k,v)=>db.prepare('INSERT INTO settings(guild,key,value) VALUES(?,?,?) ON CONFLICT(guild,key) DO UPDATE SET value=excluded.value').run(g,k,String(v));
const client=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildMembers,GatewayIntentBits.GuildMessages,GatewayIntentBits.GuildModeration,GatewayIntentBits.MessageContent],partials:[Partials.Channel,Partials.Message]});
const P=PermissionsBitField.Flags,C={main:0x5865F2,ok:0x2ECC71,bad:0xE74C3C,gold:0xF1C40F},ep={flags:MessageFlags.Ephemeral};
const pendingDmJobs=new Map();
const abuseGuard=createAbuseGuard();
const levelingService=createLevelingService({db});
const ticketCreationGate=createTicketCreationGate();
const has=(i,p)=>i.memberPermissions?.has(p);
const isStaff=i=>{const role=get(i.guildId,'ticketstaff');return has(i,P.ManageChannels)||!!(role&&(i.member?.roles?.cache?.has(role)||i.member?.roles?.includes?.(role)));};
async function isTicketStaff(i){if(has(i,P.ManageChannels))return true;const roleId=get(i.guildId,'ticketstaff');if(!roleId)return false;const member=await i.guild.members.fetch(i.user.id).catch(()=>null);if(member?.roles?.cache?.has(roleId))return true;const roles=i.member?.roles;return Array.isArray(roles)&&roles.includes(roleId);}
function makeCard(title,description,color=C.main){return new EmbedBuilder().setColor(color).setTitle(String(title).slice(0,256)).setDescription(String(description||'').slice(0,4000)).setFooter({text:'𝗤𝗲𝘃𝗼𝗿𝗮'}).setTimestamp();}
async function replyCard(i,title,description,color=C.main,ephemeral=true){const payload={embeds:[makeCard(title,description,color)],...(ephemeral?ep:{})};if(i.deferred)return i.editReply(payload);if(i.replied)return i.followUp(payload);return i.reply(payload);}
async function log(guild,message,embed){
 if(configuration.getGuild(guild.id,'logs_enabled')==='false')return;
 const id=get(guild.id,'logs');if(!id)return;
 const ch=await guild.channels.fetch(id).catch(()=>null);
 if(!ch?.isTextBased()||!ch.permissionsFor(client.user)?.has(P.SendMessages))return;
 const logColor=parseHexColor(configuration.getGuild(guild.id,'logs_color')||'#5865F2')??C.main;const card=embed||new EmbedBuilder().setColor(logColor).setTitle(configuration.getGuild(guild.id,'logs_title')||'📋 سجل 𝗤𝗲𝘃𝗼𝗿𝗮').setDescription(String(message).slice(0,4000)).setTimestamp();
 await ch.send({embeds:[card]}).catch(error=>console.error('[𝗤𝗲𝘃𝗼𝗿𝗮] Log delivery failed:',error.message));
}
function ticketButtons(closed,guildId){const row=new ActionRowBuilder();if(closed)row.addComponents(new ButtonBuilder().setCustomId('ticket_reopen').setLabel((configuration.getGuild(guildId,'ticket_reopen_button_label')||'إعادة فتح').slice(0,80)).setStyle(ButtonStyle.Success),new ButtonBuilder().setCustomId('ticket_delete').setLabel((configuration.getGuild(guildId,'ticket_delete_button_label')||'حذف التذكرة').slice(0,80)).setStyle(ButtonStyle.Danger));else row.addComponents(new ButtonBuilder().setCustomId('ticket_claim').setLabel('استلام التذكرة').setEmoji('🙋').setStyle(ButtonStyle.Success),new ButtonBuilder().setCustomId('ticket_close').setLabel((configuration.getGuild(guildId,'ticket_close_button_label')||'إغلاق التذكرة').slice(0,80)).setStyle(ButtonStyle.Danger));return row;}
function giveawayEmbed(g){const title=configuration.getGuild(g.guild,'giveaway_title')||'🎉 قيف أواي';const description=(configuration.getGuild(g.guild,'giveaway_description')||'**الجائزة:** {prize}\n**الفائزين:** {winners}\n**ينتهي:** {endsAt}\nاضغط الزر تحت عشان تدخل السحب.').replaceAll('{prize}',g.prize).replaceAll('{winners}',String(g.winners)).replaceAll('{endsAt}','<t:'+Math.floor(g.end_at/1000)+':R>');const color=parseHexColor(configuration.getGuild(g.guild,'giveaway_color')||'#5865F2')??C.gold;return new EmbedBuilder().setColor(color).setTitle(title).setDescription(description).setFooter({text:'بالتوفيق للجميع!'});}
async function finishGiveaway(id,reroll=false){const g=db.prepare('SELECT * FROM giveaways WHERE message_id=?').get(id);if(!g)return{error:'ما لقينا السحب. تأكد من اختيار رسالة السحب الصحيحة.'};if(reroll&&!g.ended)return{error:'ما تقدر تعيد السحب قبل انتهاء القيف أواي.'};if(g.ended&&!reroll)return{error:'القيف أواي منتهي من قبل. استخدم /reroll.'};const entries=db.prepare('SELECT user_id FROM giveaway_entries WHERE message_id=?').all(id).map(x=>x.user_id);const winners=pickWinners(entries,g.winners,()=>randomInt(0,1000000)/1000000);const ch=await client.channels.fetch(g.channel).catch(()=>null);if(!ch?.isTextBased())return{error:'روم القيف أواي غير موجود.'};if(!reroll){db.prepare('UPDATE giveaways SET ended=1 WHERE message_id=?').run(id);const original=await ch.messages.fetch(id).catch(()=>null);if(original){const old=original.embeds[0];const ended=old?EmbedBuilder.from(old).setFooter({text:'انتهى السحب'}).setDescription((old.description||'')+'\n\n**الحالة:** انتهى'):null;const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('giveaway_enter').setLabel('انتهى السحب').setStyle(ButtonStyle.Secondary).setDisabled(true));await original.edit({embeds:ended?[ended]:[],components:[row]}).catch(()=>{});}}const winnerMessage=(configuration.getGuild(g.guild,'giveaway_winner_message')||'مبروك للفائزين {winners} — الجائزة: **{prize}**').replaceAll('{winners}',winners.map(x=>'<@'+x+'>').join(' ')||'—').replaceAll('{prize}',g.prize);await ch.send({content:winners.length?winnerMessage:'انتهى القيف أواي وما فيه مشاركين.',allowedMentions:{users:winners}});return{winners};}
function scheduleGiveaway(g){const delay=Math.max(0,g.end_at-Date.now());setTimeout(()=>{if(g.end_at>Date.now())scheduleGiveaway(g);else finishGiveaway(g.message_id).catch(console.error);},Math.min(delay,2147000000)).unref?.();}
const commandRest=new REST({version:'10'}).setToken(process.env.DISCORD_TOKEN);
async function syncGuildCommands(guildId){
 const guild=client.guilds.cache.get(guildId);if(!guild||!client.application?.id)return;
 const enabled=getEnabledCommands(commands.map(command=>command.name),configuration.resolveConfig(guildId));
 const body=commands.filter(command=>enabled.includes(command.name));
 await commandRest.put(Routes.applicationGuildCommands(client.application.id,guildId),{body});
 console.log('[𝗤𝗲𝘃𝗼𝗿𝗮] Synced '+body.length+' enabled slash commands for '+guild.name+'.');
}
let dashboardServerPromise=null;
client.once('clientReady',async()=>{
 console.log('𝗤𝗲𝘃𝗼𝗿𝗮 شغّال باسم '+client.user.tag);
 const seededSettings=configuration.seedGuildFromGlobal([...client.guilds.cache.keys()]);
 if(seededSettings)console.log('[𝗤𝗲𝘃𝗼𝗿𝗮] Copied legacy shared settings into '+seededSettings+' guild-specific values.');
 dashboardServerPromise=startDashboard({client,get,set,db,configuration,commands,syncGuildCommands,applySettings:(guildId,settings)=>{
  if(settings.activity_text!==undefined||settings.activity_type!==undefined||settings.activity_status!==undefined){
   const activity=configuration.getGlobal('activity_text'),typeName=configuration.getGlobal('activity_type')||'Playing',types={Playing:0,Listening:2,Watching:3,Competing:5},status=configuration.getGlobal('activity_status')||'online';
   client.user.setPresence({status,activities:activity?[{name:activity,type:types[typeName]??0}]:[]});
  }
 },manageGiveaway:(messageId,reroll)=>finishGiveaway(messageId,reroll)}).catch(error=>{console.error('[Qevora] Dashboard startup failed:',error);return null;});
 try{
  await commandRest.put(Routes.applicationCommands(client.application.id),{body:[]});
  for(const [guildId] of client.guilds.cache)await syncGuildCommands(guildId);
  console.log('[𝗤𝗲𝘃𝗼𝗿𝗮] Guild-specific slash command registration is active.');
 }catch(error){console.error('[𝗤𝗲𝘃𝗼𝗿𝗮] Slash command registration failed:',error);}
 for(const g of db.prepare('SELECT * FROM giveaways WHERE ended=0').all()){
  if(g.end_at<=Date.now())await finishGiveaway(g.message_id).catch(console.error);else scheduleGiveaway(g);
 }
});
client.on('guildCreate',guild=>syncGuildCommands(guild.id).catch(error=>console.error('[𝗤𝗲𝘃𝗼𝗿𝗮] Guild command sync failed:',error)));
client.on('error',error=>console.error('[𝗤𝗲𝘃𝗼𝗿𝗮] Discord client error:',error));
client.on('warn',warning=>console.warn('[𝗤𝗲𝘃𝗼𝗿𝗮] Discord client warning:',warning));
client.on('shardError',(error,shardId)=>console.error('[𝗤𝗲𝘃𝗼𝗿𝗮] Gateway shard '+shardId+' error:',error));
client.on('shardDisconnect',(event,shardId)=>console.warn('[𝗤𝗲𝘃𝗼𝗿𝗮] Gateway shard '+shardId+' disconnected; Discord.js will attempt recovery.',{code:event?.code,reason:event?.reason}));
client.on('shardReconnecting',shardId=>console.warn('[𝗤𝗲𝘃𝗼𝗿𝗮] Gateway shard '+shardId+' reconnecting.'));
client.on('shardResume',(shardId,replayedEvents)=>console.log('[𝗤𝗲𝘃𝗼𝗿𝗮] Gateway shard '+shardId+' resumed; replayed '+replayedEvents+' events.'))
client.on('guildMemberAdd',async m=>{log(m.guild,'📥 انضم عضو جديد: '+m.user.tag+' ('+m.id+')');if(configuration.getGuild(m.guild.id,'antiraid_enabled')!=='false'){const joinRisk=abuseGuard.recordJoin(m.guild.id,m.id,{bot:m.user.bot});if(joinRisk.bot)log(m.guild,'🛡️ دخل حساب بوت جديد: '+m.user.tag+' ('+m.id+'). راجع صلاحية إضافته.');if(joinRisk.shouldAlert)log(m.guild,'🚨 تنبيه Anti-Raid: تم رصد '+joinRisk.count+' انضمامات خلال 15 ثانية. راجع الأعضاء الجدد وسجلات التدقيق.');}const wid=get(m.guild.id,'welcome');if(configuration.getGuild(m.guild.id,'welcome_enabled')!=='false'&&wid){const ch=await m.guild.channels.fetch(wid).catch(()=>null);if(ch?.isTextBased()){const title=configuration.getGuild(m.guild.id,'welcome_title')||'يا هلا والله!';const description=(configuration.getGuild(m.guild.id,'welcome_description')||'نورت السيرفر يا {user} ❤️').replaceAll('{user}',m.toString()).replaceAll('{server}',m.guild.name).replaceAll('{count}',String(m.guild.memberCount));const color=parseHexColor(configuration.getGuild(m.guild.id,'welcome_color')||'#5865F2')??C.main;const embed=new EmbedBuilder().setColor(color).setTitle(title).setDescription(description).setThumbnail(m.user.displayAvatarURL()).setTimestamp();const image=configuration.getGuild(m.guild.id,'welcome_image');if(image)embed.setImage(image);await ch.send({embeds:[embed]}).catch(()=>{});}}const role=get(m.guild.id,'autorole');if(configuration.getGuild(m.guild.id,'autorole_enabled')!=='false'&&role)await m.roles.add(role,'𝗤𝗲𝘃𝗼𝗿𝗮 autorole').catch(()=>{});});
client.on('messageCreate',async m=>{
 if(!m.guild||m.author?.bot||m.webhookId)return;
 if(configuration.getGuild(m.guild.id,'antispam_enabled')!=='false'){
  const mentionCount=m.mentions.users.size+m.mentions.roles.size+(m.mentions.everyone?1:0);
  const result=abuseGuard.inspectMessage({guildId:m.guild.id,userId:m.author.id,content:m.content,mentionCount});
  if(result.spam){
   const privileged=m.member?.permissions?.has(P.Administrator)||m.member?.permissions?.has(P.ManageMessages);
   if(!privileged){await m.delete().catch(()=>{});if(result.shouldAlert)log(m.guild,'🛡️ Anti-Spam: تم حذف رسائل مزعجة من '+m.author.toString()+' في '+m.channel.toString()+' | السبب: '+result.reason);return;}
  }
 }
 if(configuration.getGuild(m.guild.id,'levels_enabled')==='false'||!String(m.content||'').trim())return;
 try{
  const progress=levelingService.recordMessage(m.guild.id,m.author.id);
  if(!progress.levelUp)return;
  const configuredChannel=configuration.getGuild(m.guild.id,'levelup_channel');
  const target=configuredChannel?await m.guild.channels.fetch(configuredChannel).catch(()=>null):m.channel;
  if(!target?.isTextBased?.())return;
  const message=(configuration.getGuild(m.guild.id,'levelup_message')||'مبروك {user}! وصلت للمستوى {level} 🎉')
   .replaceAll('{user}',m.author.toString()).replaceAll('{username}',m.author.username)
   .replaceAll('{level}',String(progress.level)).replaceAll('{xp}',String(progress.xp)).replaceAll('{server}',m.guild.name);
  await target.send({content:message,allowedMentions:{users:[m.author.id]}}).catch(error=>console.error('[𝗤𝗲𝘃𝗼𝗿𝗮] Level-up announcement failed:',error.message));
 }catch(error){console.error('[𝗤𝗲𝘃𝗼𝗿𝗮] Leveling update failed:',error);}
});
client.on('guildMemberRemove',async m=>{
 abuseGuard.clearMember(m.guild.id,m.id);
 log(m.guild,'👋 طلع من السيرفر: '+m.user.toString());
 if(configuration.getGuild(m.guild.id,'goodbye_enabled')==='false')return;
 const channelId=configuration.getGuild(m.guild.id,'goodbye_channel');
 if(!channelId)return;
 const channel=await m.guild.channels.fetch(channelId).catch(()=>null);
 if(!channel?.isTextBased?.())return;
 const title=configuration.getGuild(m.guild.id,'goodbye_title')||'وداعًا 👋';
 const description=(configuration.getGuild(m.guild.id,'goodbye_message')||'غادر {user} السيرفر. نتمى نشوفك على خير.')
  .replaceAll('{user}',m.user.toString())
  .replaceAll('{username}',m.user.username)
  .replaceAll('{server}',m.guild.name)
  .replaceAll('{count}',String(m.guild.memberCount));
 const color=parseHexColor(configuration.getGuild(m.guild.id,'goodbye_color')||'#5865F2')??C.main;
 const embed=new EmbedBuilder().setColor(color).setTitle(title).setDescription(description).setThumbnail(m.user.displayAvatarURL()).setTimestamp();
 const image=configuration.getGuild(m.guild.id,'goodbye_image');if(image)embed.setImage(image);
 await channel.send({embeds:[embed],allowedMentions:{parse:[]}}).catch(error=>console.error('[𝗤𝗲𝘃𝗼𝗿𝗮] Goodbye message failed:',error.message));
});
client.on('guildBanAdd',b=>log(b.guild,'⛔ انحظر العضو: '+b.user.toString()));
client.on('guildBanRemove',b=>log(b.guild,'♻️ انشال الحظر عن: '+b.user.toString()));
client.on('guildMemberUpdate',(oldM,newM)=>{const before=oldM.roles.cache,after=newM.roles.cache;const added=after.filter(r=>r.id!==newM.guild.id&&!before.has(r.id));const removed=before.filter(r=>r.id!==oldM.guild.id&&!after.has(r.id));if(added.size||removed.size)log(newM.guild,'🎭 تغيّرت رتب '+newM.user.toString()+' | إضافة: '+(added.map(r=>r.name).join(', ')||'لا يوجد')+' | إزالة: '+(removed.map(r=>r.name).join(', ')||'لا يوجد'));if(oldM.nickname!==newM.nickname)log(newM.guild,'✏️ تغيّر لقب '+newM.user.toString()+' من '+(oldM.nickname||'بدون')+' إلى '+(newM.nickname||'بدون'));const beforeTimeout=oldM.communicationDisabledUntilTimestamp||0,afterTimeout=newM.communicationDisabledUntilTimestamp||0;if(afterTimeout>beforeTimeout)log(newM.guild,'⏳ تم تقييد '+newM.user.toString()+' حتى <t:'+Math.floor(afterTimeout/1000)+':R>');else if(beforeTimeout>afterTimeout)log(newM.guild,'♻️ انتهى التقييد عن '+newM.user.toString());});
client.on('channelCreate',ch=>{if(ch.guild)log(ch.guild,'📁 انضاف روم: '+ch.name);});
client.on('channelDelete',ch=>{if(ch.guild)log(ch.guild,'🗑️ انحذف روم: '+ch.name);});
client.on('channelUpdate',(oldCh,newCh)=>{if(newCh.guild&&oldCh.name!==newCh.name)log(newCh.guild,'✏️ تغيّر اسم الروم من **'+oldCh.name+'** إلى **'+newCh.name+'**');});
client.on('roleCreate',role=>log(role.guild,'🎭 انضافت رتبة: '+role.name));
client.on('roleDelete',role=>log(role.guild,'🗑️ انحذفت رتبة: '+role.name));
client.on('roleUpdate',(oldRole,newRole)=>{if(oldRole.name!==newRole.name||oldRole.hexColor!==newRole.hexColor)log(newRole.guild,'✏️ تعدلت الرتبة **'+oldRole.name+'** → **'+newRole.name+'**');});
client.on('guildUpdate',(oldGuild,newGuild)=>{if(oldGuild.name!==newGuild.name)log(newGuild,'✏️ تغيّر اسم السيرفر من **'+oldGuild.name+'** إلى **'+newGuild.name+'**');});
client.on('messageDelete',m=>{if(m.guild&&!m.author?.bot)log(m.guild,'🗑️ انحذفت رسالة في '+m.channel+' بواسطة '+(m.author?.toString()||'غير معروف'));});
client.on('messageUpdate',(a,b)=>{if(b.guild&&!b.author?.bot&&a.content!==b.content)log(b.guild,'✏️ تعدلت رسالة لـ '+b.author+' في '+b.channel+'\nقبل: '+(a.content||'[ما فيه نص]')+'\nبعد: '+(b.content||'[ما فيه نص]'));});
async function createTicket(i){
 if(configuration.getGuild(i.guildId,'tickets_enabled')==='false')return replyCard(i,'نظام التذاكر متوقف','استقبال التذاكر متوقف حاليًا. يرجى التواصل مع إدارة السيرفر عند الحاجة.',C.gold);
 const releaseTicketCreation=ticketCreationGate.acquire(i.guildId,i.user.id);
 if(!releaseTicketCreation)return replyCard(i,'طلبك قيد التجهيز','وصلنا طلب فتح تذكرة لك بالفعل. انتظر قليلًا قبل المحاولة مرة ثانية.',C.gold);
 try{
  await i.deferReply({flags:MessageFlags.Ephemeral});
  const old=db.prepare("SELECT channel,ticket_number FROM tickets WHERE guild=? AND owner=? AND status='open' ORDER BY created_at DESC LIMIT 1").get(i.guildId,i.user.id);
  if(old){
   const existingChannel=await i.guild.channels.fetch(old.channel).catch(()=>null);
   if(existingChannel)return replyCard(i,'لديك تذكرة مفتوحة','عندك تذكرة مفتوحة بالفعل. تابع طلبك من هنا: <#'+existingChannel.id+'>.',C.gold);
   // Keep the old row for history, but do not block the owner because its channel no longer exists.
   db.prepare("UPDATE tickets SET status='deleted' WHERE channel=? AND guild=? AND status='open'").run(old.channel,i.guildId);
  }
  const categoryId=get(i.guildId,'ticketcategory');
  const category=categoryId?await i.guild.channels.fetch(categoryId).catch(()=>null):null;
  if(categoryId&&(!category||category.type!==ChannelType.GuildCategory))return replyCard(i,'إعداد تصنيف التذاكر غير صالح','التصنيف المحدد غير موجود. يرجى من الإدارة تحديث إعدادات التذاكر باستخدام /config.',C.bad);
  const botMember=await i.guild.members.fetchMe().catch(()=>null);
  if(!botMember)return replyCard(i,'تعذّر التحقق من صلاحيات البوت','لم نتمكن من التحقق من صلاحيات البوت. حاول مرة ثانية بعد قليل.',C.bad);
  const staffId=get(i.guildId,'ticketstaff');
  const staffRole=staffId?await i.guild.roles.fetch(staffId).catch(()=>null):null;
  if(staffId&&!staffRole)return replyCard(i,'رتبة فريق الدعم غير موجودة','رتبة فريق الدعم المحددة لم تعد موجودة. حدّث إعدادات التذاكر من /config.',C.bad);
  const permissionProblem=getTicketPermissionProblem({
   canManageChannels:botMember.permissions.has(P.ManageChannels),
   canManageRoles:botMember.permissions.has(P.ManageRoles),
   botRoleAboveStaff:!staffRole||botMember.roles.highest.comparePositionTo(staffRole)>0
  });
  if(permissionProblem)return replyCard(i,'صلاحيات البوت غير مكتملة',permissionProblem==='role hierarchy'?'يجب رفع رتبة البوت فوق رتبة فريق الدعم.':'يحتاج البوت إلى صلاحية **'+permissionProblem+'** لإنشاء التذاكر. لا يلزم منحه Administrator.',C.bad);
  if(category&&!category.permissionsFor(botMember)?.has(P.ViewChannel))return replyCard(i,'لا يمكن للبوت الوصول إلى التصنيف','اسمح لرتبة البوت بمشاهدة تصنيف التذاكر، أو اختر تصنيفًا آخر.',C.bad);
  const number=nextTicketNumber(i.guildId);
  let initialTicketMessageId=null;
  const perms=[{id:i.guild.id,deny:[P.ViewChannel]},{id:i.user.id,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.AttachFiles]},{id:client.user.id,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.ManageChannels,P.AttachFiles]}];
  if(staffRole)perms.push({id:staffRole.id,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory]});
  const channelOptions={name:'🎫・'+formatTicketNumber(number),topic:'رقم التذكرة 🎫・'+formatTicketNumber(number),type:ChannelType.GuildText,parent:category?.id,permissionOverwrites:perms,reason:'Ticket #'+number+' opened by '+i.user.tag};
  const ch=await createTicketChannel({
   createChannel:async()=>{try{return await i.guild.channels.create(channelOptions);}catch(createError){if(createError.code!==50035)throw createError;return i.guild.channels.create({...channelOptions,name:'ticket-'+number});}},
   sendInitialMessage:async created=>{
    const ticketTitle=configuration.getGuild(i.guildId,'ticket_title')||'🎫・'+formatTicketNumber(number)+' | الدعم الفني';
    const ticketDescription=(configuration.getGuild(i.guildId,'ticket_description')||'مرحبًا {user}،\nاكتب تفاصيل طلبك بوضوح، وسيتولى فريق الدعم متابعته معك.\n\nيرجى استخدام هذه التذكرة لطلب واحد فقط.').replaceAll('{user}',i.user.toString()).replaceAll('{number}',String(number));
    const ticketColor=parseHexColor(configuration.getGuild(i.guildId,'ticket_color')||'#5865F2')??C.main;
    const welcome=new EmbedBuilder().setColor(ticketColor).setTitle(ticketTitle.replaceAll('{number}',String(number))).setDescription(ticketDescription).addFields({name:'صاحب التذكرة',value:i.user.toString(),inline:true},{name:'رقم التذكرة',value:'🎫・'+formatTicketNumber(number),inline:true}).setTimestamp();
    const ticketImage=configuration.getGuild(i.guildId,'ticket_image');if(ticketImage)welcome.setImage(ticketImage);
    const ticketMessage=await created.send({embeds:[welcome],components:[ticketButtons(false,i.guildId)]});
    initialTicketMessageId=ticketMessage.id;
   },
   persist:created=>db.prepare("INSERT INTO tickets(channel,guild,owner,status,created_at,ticket_number,message_id) VALUES(?,?,?,'open',?,?,?)").run(created.id,i.guildId,i.user.id,Date.now(),number,initialTicketMessageId)
  });
  await log(i.guild,'🎫 تذكرة جديدة **'+formatTicketNumber(number)+'**\n**صاحب التذكرة:** '+i.user.toString()+'\n**الروم:** '+ch);
  return replyCard(i,'تذكرتك جاهزة 🎫','**رقم التذكرة:** '+formatTicketNumber(number)+'\n**روم التذكرة:** <#'+ch.id+'>\n**صاحب التذكرة:** '+i.user.toString()+'\nاكتب طلبك داخل الروم، وفريق الدعم بيتابع معك.',C.ok);
 }catch(error){
  console.error('[𝗤𝗲𝘃𝗼𝗿𝗮] Ticket creation failed:',error);
  return replyCard(i,'تعذّر إنشاء التذكرة','ما قدرنا ننشئ روم التذكرة. تأكد من صلاحيات البوت وإعدادات التصنيف، ثم حاول مرة ثانية.',C.bad);
 }finally{
  releaseTicketCreation();
 }
}
async function requestTicketClose(i){
 let t;try{t=await getOrRecoverTicket({db,guild:i.guild,channelId:i.channelId});}catch(error){console.error('[Qevora] Ticket record recovery failed:',error);return replyCard(i,'تعذر التحقق من التذكرة',error.message||'تعذر قراءة سجل التذكرة. تحقق من صلاحيات البوت وقاعدة بياناته.',C.bad);}
 if(t.status!=='open')return replyCard(i,'التذكرة غير مفتوحة','ما تقدر تنفّذ هالإجراء لأن التذكرة '+(t.status==='closed'?'مقفلة':'غير متاحة')+'.',C.bad);
 if(t.owner!==i.user.id&&!await isTicketStaff(i))return replyCard(i,'ما عندك صلاحية','إغلاق التذكرة متاح لصاحبها أو لفريق الدعم.',C.bad);
 return closeTicket(i,i.message.id);
}
async function closeTicket(i,messageId){
 await i.deferReply({flags:MessageFlags.Ephemeral});
 try{
  const original=await i.channel.messages.fetch(messageId);
  if(!original||original.channelId!==i.channelId)throw new Error('رسالة لوحة التذكرة الأصلية غير موجودة في هذه القناة.');
  await manageTicket({db,guild:i.guild,channelId:i.channelId,action:'close',closedBy:i.user.id,panelMessageId:original.id});
  const t=db.prepare('SELECT ticket_number FROM tickets WHERE channel=? AND guild=?').get(i.channelId,i.guildId);

  await i.editReply({embeds:[makeCard('تم إغلاق التذكرة 🔒','**صاحب التذكرة:** <@'+(db.prepare('SELECT owner FROM tickets WHERE channel=? AND guild=?').get(i.channelId,i.guildId)?.owner||i.user.id)+'>\n**أغلقها:** '+i.user.toString(),C.ok)],content:null,components:[]});
  await log(i.guild,'🔒 تم إغلاق التذكرة **'+formatTicketNumber(t?.ticket_number)+'**\n**صاحب التذكرة:** <@'+(db.prepare('SELECT owner FROM tickets WHERE channel=? AND guild=?').get(i.channelId,i.guildId)?.owner||i.user.id)+'>\n**بواسطة:** '+i.user.toString()+'\n**الروم:** '+i.channel);
 }catch(error){
  console.error('[𝗤𝗲𝘃𝗼𝗿𝗮] Ticket close failed:',error);
  return replyCard(i,'تعذّر إغلاق التذكرة','ما قدرنا نقفل التذكرة. تأكد من صلاحيات البوت وحاول مرة ثانية.',C.bad);
 }
}
async function claimTicket(i){
 let t;try{t=await getOrRecoverTicket({db,guild:i.guild,channelId:i.channelId});}catch(error){console.error('[Qevora] Ticket record recovery failed:',error);return replyCard(i,'تعذر التحقق من التذكرة',error.message||'تعذر قراءة سجل التذكرة. تحقق من صلاحيات البوت وقاعدة بياناته.',C.bad);}
 if(t.status!=='open')return replyCard(i,'التذكرة غير مفتوحة','ما تقدر تنفّذ هالإجراء لأن التذكرة '+(t.status==='closed'?'مقفلة':'غير متاحة')+'.',C.bad);
 if(!await isTicketStaff(i))return replyCard(i,'استلام التذكرة لفريق الدعم','هذا الزر مخصص لأعضاء رتبة فريق الدعم المحددة في إعدادات التكتات.',C.bad);
 if(!get(i.guildId,'ticketstaff')&&!has(i,P.ManageChannels))return replyCard(i,'رتبة فريق الدعم غير محددة','الإدارة تحتاج تحدد رتبة فريق الدعم من أمر /config قبل استخدام زر الاستلام.',C.bad);
 try{
  const result=await manageTicket({db,guild:i.guild,channelId:i.channelId,action:'claim',actorId:i.user.id});
  const embed=i.message.embeds[0]?EmbedBuilder.from(i.message.embeds[0]):makeCard('تذكرة دعم','تم استلام التذكرة من فريق الدعم.');
  embed.setFooter({text:'تم استلام التذكرة من فريق الدعم'}).setDescription('**صاحب التذكرة:** <@'+t.owner+'>\n**استلمها:** '+i.user.toString());
  await i.update({embeds:[embed],components:[ticketButtons(false,i.guildId)]});
  await i.channel.send({content:'تم استلام التذكرة بواسطة '+i.user.toString(),allowedMentions:{users:[i.user.id]}});
  if(!result.alreadyClaimed)await log(i.guild,'🙋 تم استلام التذكرة **'+formatTicketNumber(t.ticket_number)+'**\n**الموظف:** '+i.user.toString()+'\n**صاحب التذكرة:** <@'+t.owner+'>\n**الروم:** '+i.channel);
 }catch(error){console.error('[Qevora] Ticket claim failed:',error);return replyCard(i,'تعذّر استلام التذكرة',String(error.message||'').includes('مستلمة بالفعل')?'التذكرة مستلمة من عضو آخر في فريق الدعم.':'ما قدرنا نستلم التذكرة. تأكد من صلاحياتك وحاول مرة ثانية.',C.bad);}
}
async function reopenTicket(i){
 let t;try{t=await getOrRecoverTicket({db,guild:i.guild,channelId:i.channelId});}catch(error){console.error('[Qevora] Ticket record recovery failed:',error);return replyCard(i,'تعذر التحقق من التذكرة',error.message||'تعذر قراءة سجل التذكرة.',C.bad);}
 if(t.status!=='closed'||!await isTicketStaff(i))return replyCard(i,'ما تقدر تعيد فتح التذكرة','إعادة الفتح متاحة لفريق الدعم على التذاكر المقفلة فقط.',C.bad);
 try{
   await manageTicket({db,guild:i.guild,channelId:i.channelId,action:'reopen',actorId:i.user.id});
  await i.update({embeds:[makeCard(configuration.getGuild(i.guildId,'ticket_reopen_title')||'🔓 التذكرة رجعت مفتوحة',(configuration.getGuild(i.guildId,'ticket_reopen_description')||'رقم التذكرة: **{number}**').replaceAll('{number}',formatTicketNumber(t.ticket_number)),C.ok)],content:null,components:[ticketButtons(false,i.guildId)]});
  await log(i.guild,'🔓 أعاد '+i.user+' فتح التذكرة 🎫・'+formatTicketNumber(t.ticket_number)+' | '+i.channel);
 }catch(error){console.error('[𝗤𝗲𝘃𝗼𝗿𝗮] Ticket reopen failed:',error);if(!i.replied&&!i.deferred)await replyCard(i,'تعذّر فتح التذكرة','ما قدرنا نعيد فتح التذكرة. تأكد من صلاحيات البوت وحاول مرة ثانية.',C.bad).catch(()=>{});}
}
async function deleteTicket(i){
 let t;try{t=await getOrRecoverTicket({db,guild:i.guild,channelId:i.channelId});}catch(error){console.error('[Qevora] Ticket record recovery failed:',error);return replyCard(i,'تعذر التحقق من التذكرة',error.message||'تعذر قراءة سجل التذكرة.',C.bad);}
 if(t.status==='deleted'||!await isTicketStaff(i))return replyCard(i,'ما تقدر تحذف التذكرة','الحذف متاح لفريق الدعم فقط، وبعد إغلاق التذكرة وحفظ نسختها.',C.bad);
 await i.deferReply({flags:MessageFlags.Ephemeral});
 try{
  const result=await manageTicket({db,guild:i.guild,channelId:i.channelId,action:'delete',logsChannelId:get(i.guildId,'logs')||''});
  await log(i.guild,'🗑️ حذف '+i.user+' التذكرة 🎫・'+formatTicketNumber(t.ticket_number)+' | تم حفظ نسخة المحادثة ('+result.transcriptMessages+' رسالة).');
  return i.editReply({embeds:[makeCard('تم حذف التذكرة','انحفظت نسخة نصية كاملة من المحادثة. رقم التذكرة: **'+formatTicketNumber(t.ticket_number)+'**',C.ok)]});
 }catch(error){
  console.error('[𝗤𝗲𝘃𝗼𝗿𝗮] Ticket delete failed:',error);
  return i.editReply({embeds:[makeCard('تعذّر حذف التذكرة','ما حذفنا التذكرة لأن حفظ نسخة المحادثة ما اكتمل. تأكد من صلاحيات روم السجلات وحاول مرة ثانية.',C.bad)]});
 }
}
async function showApplicationModal(i){const modal=new ModalBuilder().setCustomId('application_submit').setTitle('تقديم على طاقم السيرفر');modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('experience').setLabel('وش خبرتك؟').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(900)),new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('why').setLabel('ليش تبي تنضم للطاقم؟').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(900)),new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('availability').setLabel('متى تكون متواجد؟').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(150)));return i.showModal(modal);}
client.on('interactionCreate',async i=>{try{
if(i.isButton()){
if(i.customId.startsWith('dm_confirm:')||i.customId.startsWith('dm_cancel:')){
  const [action,token]=i.customId.split(':');
  const job=pendingDmJobs.get(token);
  if(!job||job.ownerId!==i.user.id||job.guildId!==i.guildId)return replyCard(i,'انتهت صلاحية الطلب','ابدأ أمر /dm من جديد.',C.bad);
  pendingDmJobs.delete(token);
  if(action==='dm_cancel')return i.update({content:'تم إلغاء إرسال الرسائل الخاصة.',embeds:[],components:[]});
  await i.deferUpdate();
  try{
   const result=await sendDirectMessages(job.members,job.message,{delayMs:350});
   return i.editReply({content:'انتهى إرسال الرسائل الخاصة.\nالمستهدفون: **'+result.total+'**\nتم الإرسال: **'+result.sent+'**\nتعذر الإرسال: **'+result.failed+'**',components:[],embeds:[]});
  }catch(error){console.error('[𝗤𝗲𝘃𝗼𝗿𝗮] Role DM failed:',error);return i.editReply({content:'توقف إرسال الرسائل بسبب خطأ غير متوقع. ابدأ /dm من جديد إذا احتجت.',components:[],embeds:[]});}
 }
 if(i.customId==='ticket_open')return createTicket(i);if(i.customId==='ticket_close')return requestTicketClose(i);if(i.customId==='ticket_claim')return claimTicket(i);if(i.customId==='ticket_reopen')return reopenTicket(i);if(i.customId==='ticket_delete')return deleteTicket(i);
if(i.customId==='giveaway_enter'){if(configuration.getGuild(i.guildId,'giveaways_enabled')==='false')return replyCard(i,'القيف أواي متوقف','تم إيقاف نظام القيف أواي من لوحة التحكم.',C.gold);const g=db.prepare('SELECT ended FROM giveaways WHERE message_id=?').get(i.message.id);if(!g||g.ended)return replyCard(i,'انتهى القيف أواي','ما عاد تقدر تدخل السحب.',C.gold);const old=db.prepare('SELECT 1 FROM giveaway_entries WHERE message_id=? AND user_id=?').get(i.message.id,i.user.id);if(old){db.prepare('DELETE FROM giveaway_entries WHERE message_id=? AND user_id=?').run(i.message.id,i.user.id);return replyCard(i,'تم إلغاء مشاركتك','طلعناك من السحب بنجاح.',C.ok);}db.prepare('INSERT OR IGNORE INTO giveaway_entries(message_id,user_id) VALUES(?,?)').run(i.message.id,i.user.id);return replyCard(i,'تم تسجيل مشاركتك 🎉','بالتوفيق، عسى الفوز من نصيبك!',C.ok);}
if(i.customId==='application_open')return showApplicationModal(i);
if(i.customId==='suggest_accept'||i.customId==='suggest_reject'){if(!has(i,P.ManageGuild))return replyCard(i,'للإدارة فقط','هذي الأزرار مخصصة للإدارة.',C.bad);const s=db.prepare('SELECT * FROM suggestions WHERE message_id=?').get(i.message.id);if(!s||s.status!=='pending')return replyCard(i,'تم التعامل مع الاقتراح','سبق وتم قبول الاقتراح أو رفضه.',C.gold);const status=i.customId==='suggest_accept'?'accepted':'rejected';db.prepare('UPDATE suggestions SET status=? WHERE message_id=? AND guild=?').run(status,i.message.id,i.guildId);const e=EmbedBuilder.from(i.message.embeds[0]).setColor(status==='accepted'?C.ok:C.bad).setFooter({text:status==='accepted'?'تم قبول الاقتراح':'تم رفض الاقتراح'});await i.update({embeds:[e],components:[]});return log(i.guild,'تم تحديث اقتراح بواسطة '+i.user);}
if(i.customId==='application_accept'||i.customId==='application_reject'){if(!has(i,P.ManageGuild))return replyCard(i,'للإدارة فقط','قرارات قبول ورفض التقديمات مخصصة للإدارة.',C.bad);const yes=i.customId==='application_accept';const status=yes?'accepted':'rejected';const e=EmbedBuilder.from(i.message.embeds[0]).setColor(yes?C.ok:C.bad).setFooter({text:yes?'تم قبول الطلب':'تم رفض الطلب'}).setDescription((i.message.embeds[0]?.description||'')+'\n\n**تم اتخاذ القرار بواسطة:** '+i.user.toString());db.prepare('UPDATE applications SET status=? WHERE message_id=? AND guild=?').run(status,i.message.id,i.guildId);return i.update({embeds:[e],components:[]});}
}
if(i.isModalSubmit()){
if(i.customId==='embed_builder'){const color=parseHexColor(i.fields.getTextInputValue('color')||'#5865F2');if(color===null)return replyCard(i,'لون غير صالح','اكتب اللون بصيغة HEX مثل `#5865F2`.',C.bad);const e=new EmbedBuilder().setColor(color).setTitle(i.fields.getTextInputValue('title')).setDescription(i.fields.getTextInputValue('description')).setTimestamp();const footer=i.fields.getTextInputValue('footer');const image=i.fields.getTextInputValue('image');if(footer)e.setFooter({text:footer});else e.setFooter({text:'𝗤𝗲𝘃𝗼𝗿𝗮'});if(/^https?:\/\//i.test(image))e.setImage(image);return i.reply({embeds:[e]});}
if(i.customId==='application_submit'){if(configuration.getGuild(i.guildId,'applications_enabled')==='false')return replyCard(i,'التقديمات متوقفة','تم إيقاف نظام التقديمات من لوحة التحكم.',C.gold);const id=get(i.guildId,'applications'),ch=id?await i.guild.channels.fetch(id).catch(()=>null):null;if(!ch?.isTextBased())return replyCard(i,'إعداد ناقص','الإدارة ما حددت روم التقديمات. بلغهم يضبطونه من /config.',C.bad);const applicationColor=parseHexColor(configuration.getGuild(i.guildId,'application_color')||'#5865F2')??C.main;const e=new EmbedBuilder().setColor(applicationColor).setTitle(configuration.getGuild(i.guildId,'application_title')||'طلب انضمام جديد').setDescription('**المتقدم:** '+i.user+'\n**الخبرة:**\n'+i.fields.getTextInputValue('experience')+'\n**سبب التقديم:**\n'+i.fields.getTextInputValue('why')+'\n**التواجد:** '+i.fields.getTextInputValue('availability')).setFooter({text:'𝗤𝗲𝘃𝗼𝗿𝗮 | طلب تقديم'}).setTimestamp();const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('application_accept').setLabel((configuration.getGuild(i.guildId,'application_accept_label')||'قبول').slice(0,80)).setStyle(ButtonStyle.Success),new ButtonBuilder().setCustomId('application_reject').setLabel((configuration.getGuild(i.guildId,'application_reject_label')||'رفض').slice(0,80)).setStyle(ButtonStyle.Danger));const sent=await ch.send({embeds:[e],components:[row]});const details={experience:i.fields.getTextInputValue('experience'),why:i.fields.getTextInputValue('why'),availability:i.fields.getTextInputValue('availability')};db.prepare("INSERT INTO applications(message_id,guild,channel,applicant,status,created_at,details) VALUES(?,?,?,?,'pending',?,?)").run(sent.id,i.guildId,ch.id,i.user.id,Date.now(),JSON.stringify(details));return replyCard(i,'تم استلام طلبك','تم إرسال طلب الانضمام إلى الإدارة للمراجعة. ستظهر نتيجة الطلب عند اتخاذ القرار.',C.ok);}
}
if(!i.isChatInputCommand())return;
const name=i.commandName,g=i.guild;
const need=(perm)=>{if(has(i,perm))return true;replyCard(i,'صلاحيات غير كافية','يتطلب هذا الأمر صلاحية لا يمتلكها حسابك في هذا السيرفر.',C.bad).catch(()=>{});return false;};const needModeration=(perm)=>{if(configuration.getGuild(i.guildId,'moderation_enabled')==='false'){replyCard(i,'نظام الإشراف غير مفعّل','لا يمكن تنفيذ هذا الإجراء حاليًا لأن نظام الإشراف متوقف من إعدادات البوت.',C.gold).catch(()=>{});return false;}const role=get(i.guildId,'modrole');if(has(i,perm)||(role&&(i.member?.roles?.cache?.has(role)||i.member?.roles?.includes?.(role))))return true;replyCard(i,'صلاحيات غير كافية','هذا الأمر مخصص للمشرفين أو للأعضاء الذين يملكون الصلاحية المطلوبة.',C.bad).catch(()=>{});return false;};
if(name==='help'){const visible=getEnabledCommands(commands.map(command=>command.name),configuration.resolveConfig(i.guildId));const e=new EmbedBuilder().setColor(C.main).setTitle('Qevora | دليل الأوامر').setDescription('**الأوامر المتاحة في هذا السيرفر**\n'+visible.map(command=>'`/'+command+'` — '+(commands.find(item=>item.name===command)?.description||'')).join('\n')).setFooter({text:'Qevora | استخدم / قبل اسم الأمر'});return i.reply({embeds:[e],...ep});}
if(name==='dm'){
 if(configuration.getGuild(i.guildId,'dm_enabled')==='false')return replyCard(i,'الرسائل الخاصة متوقفة','تم إيقاف نظام الرسائل الخاصة من لوحة التحكم.',C.gold);
 if(!need(P.ManageGuild))return;
 const user=i.options.getUser('user'),role=i.options.getRole('role'),message=i.options.getString('message');
 if(Boolean(user)===Boolean(role))return replyCard(i,'حدد المستلم','اختر عضو واحد أو رتبة واحدة فقط.',C.bad);
 await i.deferReply({flags:MessageFlags.Ephemeral});
 if(user){try{await user.send({content:message,allowedMentions:{parse:[]}});return replyCard(i,'تم إرسال الخاص','وصلت الرسالة إلى '+user+'.',C.ok,true);}catch{return replyCard(i,'ما قدرت أرسل الخاص','العضو مقفل الخاص أو مانع رسائل السيرفر.',C.bad,true);}}
 const members=await g.members.fetch();
 const targets=members.filter(m=>m.roles.cache.has(role.id)&&!m.user.bot);
 if(!targets.size)return replyCard(i,'ما فيه مستلمين','ما لقيت أعضاء غير البوتات يحملون هالرتبة.',C.gold,true);
 const token=randomBytes(9).toString('hex');
 pendingDmJobs.set(token,{ownerId:i.user.id,guildId:i.guildId,members:[...targets.values()],message});
 const expiry=setTimeout(()=>pendingDmJobs.delete(token),120000);expiry.unref?.();
 const row=new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('dm_confirm:'+token).setLabel('تأكيد الإرسال').setStyle(ButtonStyle.Danger),
  new ButtonBuilder().setCustomId('dm_cancel:'+token).setLabel('إلغاء').setStyle(ButtonStyle.Secondary)
 );
 return i.editReply({content:'**تأكيد إرسال رسالة خاصة جماعية**\nالرتبة: '+role+'\nعدد الأعضاء: **'+targets.size+'**\nبيتم الإرسال بالتتابع، وقد يفشل لبعض الأعضاء إذا كانت رسائلهم الخاصة مقفلة. هل تبي تكمل؟',components:[row],allowedMentions:{parse:[]}});
}
if(['ban','kick','timeout'].includes(name)){const perm=name==='ban'?P.BanMembers:name==='kick'?P.KickMembers:P.ModerateMembers;if(!needModeration(perm))return;const user=i.options.getUser('user'),m=await g.members.fetch(user.id).catch(()=>null);if(!m)return replyCard(i,'العضو غير موجود','ما لقيت العضو بالسيرفر.',C.bad);if(!m.manageable)return replyCard(i,'ما أقدر أنفّذ الأمر','رتبة البوت لازم تكون أعلى من رتبة العضو.',C.bad);const actor=await g.members.fetch(i.user.id).catch(()=>null);if(!actor)return replyCard(i,'تعذر التحقق من صلاحياتك','أعد المحاولة بعد تحديث قائمة الأعضاء.',C.bad);if(g.ownerId!==i.user.id&&m.roles.highest.comparePositionTo(actor.roles.highest)>=0)return replyCard(i,'ما تقدر تستهدف هالعضو','لازم تكون رتبتك أعلى من رتبته.',C.bad);const reason=i.options.getString('reason')||'بدون سبب';if(name==='ban')await m.ban({reason:reason+' | بواسطة '+i.user.toString()});if(name==='kick')await m.kick(reason);if(name==='timeout')await m.timeout(i.options.getInteger('minutes')*60000,reason);const actionLabel={ban:'حظر العضو',kick:'إخراج العضو',timeout:'تقييد العضو مؤقتًا'}[name];await log(g,'🛡️ '+actionLabel+' | '+user.toString()+' | بواسطة '+i.user.toString()+' | '+reason);return replyCard(i,'تم تنفيذ الإجراء','العضو: '+user+'\nالإجراء: '+actionLabel+'\nالسبب: '+reason,C.ok,false);}
if(name==='clear'){if(!needModeration(P.ManageMessages))return;const n=await i.channel.bulkDelete(i.options.getInteger('amount'),true);return replyCard(i,'تم حذف الرسائل','عدد الرسائل المحذوفة: **'+n.size+'**.\nملاحظة: لا يدعم ديسكورد الحذف الجماعي للرسائل الأقدم من 14 يومًا.',C.ok);}
if(name==='slowmode'){if(!needModeration(P.ManageChannels))return;await i.channel.setRateLimitPerUser(i.options.getInteger('seconds'));return replyCard(i,'تم تحديث مهلة الإرسال','الفاصل بين رسائل الأعضاء الآن: **'+i.options.getInteger('seconds')+' ثانية**.',C.ok,false);}
if(name==='lock'||name==='unlock'){if(!needModeration(P.ManageChannels))return;await i.channel.permissionOverwrites.edit(g.roles.everyone,{SendMessages:name==='unlock'?null:false});return replyCard(i,name==='lock'?'تم قفل القناة 🔒':'تم فتح القناة 🔓',name==='lock'?'تم منع الأعضاء من إرسال الرسائل في هذه القناة.':'تمت إعادة صلاحية إرسال الرسائل للأعضاء في هذه القناة.',C.ok,false);}
if(name==='embed'){if(configuration.getGuild(i.guildId,'embed_enabled')==='false')return replyCard(i,'مصمم الإيمبد متوقف','تم إيقاف نظام الإيمبد من لوحة التحكم.',C.gold);if(!need(P.ManageMessages))return;const modal=new ModalBuilder().setCustomId('embed_builder').setTitle('مصمم الإيمبد');modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('title').setLabel('عنوان الإيمبد').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(256)),new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('description').setLabel('الوصف').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(3500)),new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('color').setLabel('اللون HEX').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(7).setPlaceholder('#5865F2')),new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('image').setLabel('رابط الصورة (اختياري)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(400)),new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('footer').setLabel('نص الفوتر (اختياري)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(200)));return i.showModal(modal);}
if(['welcome','autorole','logs','config'].includes(name)){if(!need(P.ManageGuild))return;if(name==='welcome')set(g.id,'welcome',i.options.getChannel('channel').id);if(name==='autorole')set(g.id,'autorole',i.options.getRole('role').id);if(name==='logs')set(g.id,'logs',i.options.getChannel('channel').id);if(name==='config'){for(const k of ['suggestions','applications']){const ch=i.options.getChannel(k);if(ch)set(g.id,k,ch.id);}const r=i.options.getRole('ticketstaff');if(r)set(g.id,'ticketstaff',r.id);const cat=i.options.getChannel('ticketcategory');if(cat)set(g.id,'ticketcategory',cat.id);}const labels={welcome:'الترحيب',autorole:'الرتبة التلقائية',logs:'سجل الأحداث',suggestions:'الاقتراحات',applications:'التقديمات',ticketstaff:'فريق التذاكر',ticketcategory:'تصنيف التذاكر'};const out=Object.keys(labels).map(k=>'**'+labels[k]+':** '+(get(g.id,k)?(k==='autorole'||k==='ticketstaff'?'<@&'+get(g.id,k)+'>':'<#'+get(g.id,k)+'>'):'غير محدد')).join('\n');return replyCard(i,'تم حفظ إعدادات البوت',out,C.ok);}
if(name==='ticketpanel'){if(configuration.getGuild(i.guildId,'tickets_enabled')==='false')return replyCard(i,'نظام التكتات متوقف','تم إيقاف نظام التكتات من لوحة التحكم.',C.gold);if(!need(P.ManageGuild))return;const ch=i.options.getChannel('channel'),row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ticket_open').setLabel((configuration.getGuild(i.guildId,'ticket_button_label')||'افتح تذكرة').slice(0,80)).setEmoji('🎫').setStyle(ButtonStyle.Primary));const panelColor=parseHexColor(configuration.getGuild(i.guildId,'ticket_panel_color')||'#5865F2')??C.main;const panel=new EmbedBuilder().setColor(panelColor).setTitle(configuration.getGuild(i.guildId,'ticket_panel_title')||'الدعم الفني').setDescription(configuration.getGuild(i.guildId,'ticket_panel_description')||'لديك استفسار أو تحتاج إلى مساعدة؟ افتح تذكرة جديدة ليتابع فريق الدعم طلبك بشكل خاص.');const panelImage=configuration.getGuild(i.guildId,'ticket_panel_image');if(panelImage)panel.setImage(panelImage);await ch.send({embeds:[panel],components:[row]});return replyCard(i,'تم نشر لوحة الدعم','تم إرسال لوحة استقبال التذاكر إلى '+ch+'.',C.ok);}
if(name==='ticketdelete'){if(!await isTicketStaff(i))return replyCard(i,'ما عندك صلاحية','حذف التذاكر مخصص لفريق الدعم.',C.bad);return deleteTicket(i);}
if(name==='suggest'){if(configuration.getGuild(i.guildId,'suggestions_enabled')==='false')return replyCard(i,'الاقتراحات متوقفة','تم إيقاف نظام الاقتراحات من لوحة التحكم.',C.gold);const id=get(g.id,'suggestions'),ch=id?await g.channels.fetch(id).catch(()=>null):i.channel;if(!ch?.isTextBased())return replyCard(i,'إعداد ناقص','روم الاقتراحات غير مضبوط. استخدم /config أول.',C.bad);const suggestionColor=parseHexColor(configuration.getGuild(i.guildId,'suggestion_color')||'#5865F2')??C.main;const e=new EmbedBuilder().setColor(suggestionColor).setTitle(configuration.getGuild(i.guildId,'suggestion_title')||'اقتراح جديد').setDescription(i.options.getString('text')+'\n\n**مقدم الاقتراح:** '+i.user.toString()).setFooter({text:(configuration.getGuild(i.guildId,'suggestion_footer')||'اقتراح من {user}') .replaceAll('{user}',i.user.username)}).setTimestamp();const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('suggest_accept').setLabel((configuration.getGuild(i.guildId,'suggestion_accept_label')||'قبول').slice(0,80)).setStyle(ButtonStyle.Success),new ButtonBuilder().setCustomId('suggest_reject').setLabel((configuration.getGuild(i.guildId,'suggestion_reject_label')||'رفض').slice(0,80)).setStyle(ButtonStyle.Danger));const m=await ch.send({embeds:[e],components:[row]});db.prepare('INSERT INTO suggestions(message_id,guild,author,channel,content,created_at) VALUES(?,?,?,?,?,?)').run(m.id,g.id,i.user.id,ch.id,i.options.getString('text'),Date.now());await m.react('👍');await m.react('👎');return replyCard(i,'تم استلام اقتراحك','أُرسل اقتراحك إلى الإدارة للمراجعة. شكرًا لمساهمتك.',C.ok);}
if(name==='applicationpanel'){if(configuration.getGuild(i.guildId,'applications_enabled')==='false')return replyCard(i,'التقديمات متوقفة','تم إيقاف نظام التقديمات من لوحة التحكم.',C.gold);if(!need(P.ManageGuild))return;const ch=i.options.getChannel('channel');const panelColor=parseHexColor(configuration.getGuild(i.guildId,'application_color')||'#5865F2')??C.main;await ch.send({embeds:[new EmbedBuilder().setColor(panelColor).setTitle(configuration.getGuild(i.guildId,'application_panel_title')||'التقديم على طاقم السيرفر').setDescription(configuration.getGuild(i.guildId,'application_panel_description')||'ودك تنضم للطاقم؟ اضغط الزر وعبّ بياناتك.')],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('application_open').setLabel((configuration.getGuild(i.guildId,'application_button_label')||'قدّم الآن').slice(0,80)).setStyle(ButtonStyle.Primary))]});return replyCard(i,'تم نشر لوحة التقديمات','أرسلنا لوحة التقديمات في '+ch+'.',C.ok);}
if(name==='giveaway'){if(configuration.getGuild(i.guildId,'giveaways_enabled')==='false')return replyCard(i,'القيف أواي متوقف','تم إيقاف نظام القيف أواي من لوحة التحكم.',C.gold);if(!need(P.ManageGuild))return;const prize=i.options.getString('prize'),mins=i.options.getInteger('minutes'),winners=i.options.getInteger('winners')||1,end=Date.now()+mins*60000;const m=await i.channel.send({embeds:[giveawayEmbed({prize,winners,end_at:end,guild:g.id})],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('giveaway_enter').setLabel((configuration.getGuild(i.guildId,'giveaway_button_label')||'دخول السحب 🎉').slice(0,80)).setStyle(ButtonStyle.Success))]});db.prepare('INSERT INTO giveaways(message_id,guild,channel,host,prize,winners,end_at) VALUES(?,?,?,?,?,?,?)').run(m.id,g.id,i.channelId,i.user.id,prize,winners,end);scheduleGiveaway({message_id:m.id,end_at:end});return replyCard(i,'بدأ القيف أواي 🎉','الجائزة: **'+prize+'**\nعدد الفائزين: **'+winners+'**\nينتهي: <t:'+Math.floor(end/1000)+':R>\n[فتح رسالة السحب](https://discord.com/channels/'+g.id+'/'+i.channelId+'/'+m.id+')',C.ok);}
if(name==='reroll'){if(!need(P.ManageGuild))return;const raw=i.options.getString('message');const match=String(raw||'').trim().match(/(?:discord(?:app)?\.com\/channels\/\d+\/\d+\/)?(\d{17,20})\/?$/i);if(!match)return replyCard(i,'رابط غير صالح','أرسل رابط رسالة السحب من ديسكورد.',C.bad);const r=await finishGiveaway(match[1],true);return r.error?replyCard(i,'تعذّرت إعادة السحب',r.error,C.bad):replyCard(i,'تمت إعادة السحب 🎉','تم اختيار فائزين جدد.',C.ok);}
if(name==='announce'){if(configuration.getGuild(i.guildId,'announce_enabled')==='false')return replyCard(i,'الإعلانات متوقفة','تم إيقاف نظام الإعلانات من لوحة التحكم.',C.gold);if(!need(P.ManageGuild))return;const channel=i.options.getChannel('channel'),message=i.options.getString('message');const botPermissions=channel.permissionsFor(await g.members.fetchMe());const needsEveryonePermission=/@everyone|@here|<@&\d+>/i.test(message);if(needsEveryonePermission&&!botPermissions?.has(P.MentionEveryone)){return replyCard(i,'صلاحية المنشن ناقصة','فعّل للبوت صلاحية **Mention Everyone** من إعدادات رتب السيرفر عشان يقدر يمنشن everyone وhere والرتب غير القابلة للمنشن.',C.bad);}await channel.send({content:message,allowedMentions:{parse:['users','roles','everyone']}});return replyCard(i,'تم نشر الإعلان','نُشر الإعلان بنجاح في '+channel+'.',C.ok);}
if(name==='role'){if(configuration.getGuild(i.guildId,'moderation_enabled')==='false')return replyCard(i,'نظام الإشراف متوقف','تم إيقاف إجراءات الإشراف من لوحة التحكم.',C.gold);if(!need(P.ManageRoles))return;const m=await g.members.fetch(i.options.getUser('user').id).catch(()=>null),r=i.options.getRole('role');if(!m)return replyCard(i,'العضو غير موجود','ما لقيت العضو بالسيرفر.',C.bad);if(!r.editable||r.managed)return replyCard(i,'ما أقدر أعدل الرتبة','رتبة البوت لازم تكون أعلى من الرتبة المطلوبة.',C.bad);const actor=await g.members.fetch(i.user.id).catch(()=>null);if(!actor)return replyCard(i,'تعذر التحقق من صلاحياتك','أعد المحاولة بعد تحديث قائمة الأعضاء.',C.bad);if(g.ownerId!==i.user.id&&r.position>=actor.roles.highest.position)return replyCard(i,'ما تقدر تعدل هالرتبة','رتبتك لازم تكون أعلى من الرتبة المطلوبة.',C.bad);if(i.options.getString('action')==='add')await m.roles.add(r);else await m.roles.remove(r);return replyCard(i,'تم تحديث الرتبة','**العضو:** '+m+'\n**الرتبة:** '+r+'\n**الإجراء:** '+(i.options.getString('action')==='add'?'إضافة':'إزالة'),C.ok,false);}
if(name==='rank'){
 if(configuration.getGuild(i.guildId,'levels_enabled')==='false')return replyCard(i,'نظام المستويات متوقف','تم إيقاف نظام المستويات من لوحة التحكم.',C.gold);
 const user=i.options.getUser('user')||i.user,stats=levelingService.getRank(i.guildId,user.id);
 if(!stats)return replyCard(i,'ما فيه بيانات','العضو ما جمع نقاط خبرة للحين.',C.gold);
 const previousThreshold=stats.level===0?0:levelingService.xpRequiredForLevel(stats.level-1);
 const progress=Math.max(0,stats.xp-previousThreshold),needed=stats.nextLevelXp-previousThreshold;
 const e=makeCard('Rank: '+user.username,['Level: '+stats.level,'XP: '+stats.xp+' XP','Progress: '+progress+' / '+needed+' XP','Rank: #'+stats.rank].join(String.fromCharCode(10)),C.main).setThumbnail(user.displayAvatarURL());
 return i.reply({embeds:[e]});
}
if(name==='leaderboard'){
 if(configuration.getGuild(i.guildId,'levels_enabled')==='false')return replyCard(i,'نظام المستويات متوقف','تم إيقاف نظام المستويات من لوحة التحكم.',C.gold);
 const rows=levelingService.getLeaderboard(i.guildId,10);
 if(!rows.length)return replyCard(i,'لوحة المتصدرين','ما فيه أعضاء جمعوا خبرة للحين.',C.gold);
 const lines=rows.map((row,index)=>'**#'+(index+1)+'** <@'+row.userId+'> — Level **'+row.level+'** · '+row.xp+' XP');
 const embed=makeCard('Server leaderboard',lines.join(String.fromCharCode(10)),C.main);return i.reply({embeds:[embed],allowedMentions:{parse:[]}});
}
if(name==='userinfo'){const u=i.options.getUser('user')||i.user,m=await g.members.fetch(u.id).catch(()=>null);const e=new EmbedBuilder().setColor(C.main).setTitle('معلومات العضو').setThumbnail(u.displayAvatarURL()).addFields({name:'العضو',value:u.toString()},{name:'الحساب',value:'<t:'+Math.floor(u.createdTimestamp/1000)+':R>',inline:true},{name:'دخل السيرفر',value:m?.joinedTimestamp?'<t:'+Math.floor(m.joinedTimestamp/1000)+':R>':'غير موجود',inline:true},{name:'الرتب',value:m?(m.roles.cache.filter(r=>r.id!==g.id).map(r=>r.toString()).join(' ')||'ما عنده رتب'):'غير موجود'});return i.reply({embeds:[e]});}
if(name==='serverinfo'){const owner=await g.fetchOwner(),e=new EmbedBuilder().setColor(C.main).setTitle(g.name).setThumbnail(g.iconURL()).addFields({name:'المالك',value:owner.user.toString(),inline:true},{name:'الأعضاء',value:String(g.memberCount),inline:true},{name:'الرومات',value:String(g.channels.cache.size),inline:true},{name:'تاريخ الإنشاء',value:'<t:'+Math.floor(g.createdTimestamp/1000)+':D>',inline:true});return i.reply({embeds:[e]});}
if(name==='poll'){const m=await i.channel.send({embeds:[new EmbedBuilder().setColor(C.main).setTitle('📊 تصويت').setDescription(i.options.getString('question')).setFooter({text:'صوّت باختيارك'})]});await m.react('👍');await m.react('👎');return replyCard(i,'تم إنشاء التصويت 📊','سؤالك: **'+i.options.getString('question')+'**',C.ok);}
}catch(err){console.error('[𝗤𝗲𝘃𝗼𝗿𝗮] Interaction failed:',{command:i.commandName||i.customId,user:i.user?.id,guild:i.guildId,error:err?.stack||String(err)});const msg='تعذر تنفيذ الأمر بسبب خطأ غير متوقع. تأكد من صلاحيات البوت، وإذا تكرر أرسل للإدارة وقت حدوثه.';await replyCard(i,'تعذّر تنفيذ الأمر',msg,C.bad,true).catch(()=>{});}});
let shutdownStarted=false;
async function shutdown(signal){
 if(shutdownStarted)return;
 shutdownStarted=true;
 console.warn('[Qevora] Graceful shutdown requested:',signal);
 try{
  const dashboardServer=await dashboardServerPromise;
  if(dashboardServer?.listening){
   await new Promise(resolve=>{
    dashboardServer.close(()=>resolve());
    dashboardServer.closeAllConnections?.();
   });
  }
 }catch(error){console.error('[Qevora] Dashboard shutdown failed:',error);}
 try{client.destroy();}catch(error){console.error('[Qevora] Discord client shutdown failed:',error);}
 try{
  if(db.open){
   db.pragma('wal_checkpoint(TRUNCATE)');
   db.close();
  }
 }catch(error){console.error('[Qevora] Database shutdown failed:',error);}
}
process.on('SIGINT',()=>{shutdown('SIGINT').catch(error=>console.error('[Qevora] Shutdown failed:',error));});
process.on('SIGTERM',()=>{shutdown('SIGTERM').catch(error=>console.error('[Qevora] Shutdown failed:',error));});
process.on('unhandledRejection',reason=>{
 console.error('[Qevora] Unhandled promise rejection:',reason);
 process.exitCode=1;
 shutdown('unhandledRejection').catch(error=>console.error('[Qevora] Shutdown failed:',error));
});
process.on('uncaughtException',error=>{
 console.error('[Qevora] Uncaught exception:',error);
 process.exitCode=1;
 shutdown('uncaughtException').catch(shutdownError=>console.error('[Qevora] Shutdown failed:',shutdownError));
});
client.login(process.env.DISCORD_TOKEN).catch(error=>{
 console.error('[Qevora] Discord login failed:',error);
 process.exitCode=1;
 shutdown('login failure').catch(shutdownError=>console.error('[Qevora] Shutdown failed:',shutdownError));
});
