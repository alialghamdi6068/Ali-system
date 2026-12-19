const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const sessions = new Map();
const states = new Map();
const SESSION_TTL = 6 * 60 * 60 * 1000;
const allowedKeys = new Set([
  'activity_text','activity_type','activity_status',
  'welcome_title','welcome_description','welcome_image','welcome_color',
  'ticket_panel_title','ticket_panel_description','ticket_panel_image','ticket_panel_color',
  'ticket_title','ticket_description','ticket_image','ticket_color',
  'ticket_button_label','ticketcategory','ticketstaff',
  'logs','suggestions','applications','welcome','autorole'
]);

function send(res, status, body, type='application/json; charset=utf-8') {
  res.writeHead(status, {'content-type': type, 'cache-control': 'no-store', 'x-content-type-options':'nosniff'});
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}
function parseCookies(header='') {
  return Object.fromEntries(header.split(';').map(v=>v.trim().split('=')).filter(v=>v.length===2).map(([k,v])=>[k,decodeURIComponent(v)]));
}
function readBody(req) {
  return new Promise((resolve,reject)=>{
    let body='';
    req.on('data',chunk=>{body+=chunk;if(body.length>20000){reject(new Error('Payload too large'));req.destroy();}});
    req.on('end',()=>{try{resolve(JSON.parse(body||'{}'));}catch{reject(new Error('Invalid JSON'));}});
    req.on('error',reject);
  });
}
function safeColor(value) { return /^#?[0-9a-fA-F]{6}$/.test(String(value||'')); }
function validImage(value) { return !value || (/^https:\/\/.{8,}/i.test(value) && value.length<=500); }

async function startDashboard({client, get, set, applySettings=()=>{}, logger=console}) {
  const port = Number(process.env.DASHBOARD_PORT || 3000);
  const clientId = process.env.CLIENT_ID;
  const clientSecret = process.env.CLIENT_SECRET;
  const redirectUri = process.env.DASHBOARD_REDIRECT_URI;
  const application = await client.application.fetch().catch(error=>{logger.error('[Dashboard] Could not fetch application owner:',error.message);return null;});
  const ownerId = application?.owner?.id || application?.owner?.ownerId;
  if (!ownerId || !clientId || !clientSecret || !redirectUri) {
    logger.warn('[Dashboard] Disabled: verify the bot application owner and set CLIENT_SECRET and DASHBOARD_REDIRECT_URI (CLIENT_ID is already used by the bot).');
    return null;
  }

  const publicDir = path.join(__dirname, '..', 'dashboard');
  const server = http.createServer(async (req,res)=>{
    const url = new URL(req.url, 'http://localhost');
    if (req.method==='GET' && url.pathname==='/auth/discord') {
      const state=crypto.randomBytes(24).toString('hex'); states.set(state,Date.now());
      const query=new URLSearchParams({client_id:clientId,redirect_uri:redirectUri,response_type:'code',scope:'identify',state});
      res.writeHead(302,{location:'https://discord.com/oauth2/authorize?'+query.toString(),'cache-control':'no-store'});return res.end();
    }
    if (req.method==='GET' && url.pathname==='/auth/callback') {
      const state=url.searchParams.get('state'), created=states.get(state);states.delete(state);
      if(!created || Date.now()-created>10*60*1000 || !url.searchParams.get('code')) return send(res,400,{error:'جلسة تسجيل الدخول غير صالحة.'});
      try {
        const tokenResponse=await fetch('https://discord.com/api/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,grant_type:'authorization_code',code:url.searchParams.get('code'),redirect_uri:redirectUri})});
        const token=await tokenResponse.json();
        if(!tokenResponse.ok) throw new Error('OAuth token exchange failed');
        const userResponse=await fetch('https://discord.com/api/users/@me',{headers:{authorization:'Bearer '+token.access_token}});
        const user=await userResponse.json();
        if(!userResponse.ok || user.id!==ownerId) return send(res,403,{error:'هالحساب مو مالك لوحة التحكم.'});
        const sid=crypto.randomBytes(32).toString('hex');sessions.set(sid,{userId:user.id,expires:Date.now()+SESSION_TTL});
        res.writeHead(302,{location:'/', 'set-cookie':'ali_dashboard='+sid+'; HttpOnly; SameSite=Lax; Path=/; Max-Age=21600'+(process.env.NODE_ENV==='production'?'; Secure':'')});return res.end();
      } catch(error) { logger.error('[Dashboard] OAuth failed:',error);return send(res,502,{error:'تعذر تسجيل الدخول عبر Discord.'}); }
    }
    const cookies=parseCookies(req.headers.cookie);
    const sid=cookies.ali_dashboard, session=sid&&sessions.get(sid);
    if(session && session.expires<Date.now()) sessions.delete(sid);
    const authenticated=!!(session && session.expires>Date.now() && session.userId===ownerId);
    if(req.method==='GET' && url.pathname==='/logout') { if(sid)sessions.delete(sid);res.writeHead(302,{location:'/','set-cookie':'ali_dashboard=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'});return res.end(); }
    if(req.method==='GET' && url.pathname==='/api/state') {
      if(!authenticated)return send(res,401,{error:'سجّل دخولك أول.'});
      const guilds=[...client.guilds.cache.values()].map(g=>({id:g.id,name:g.name,icon:g.iconURL()}));
      return send(res,200,{userId:ownerId,guilds});
    }
    if(req.method==='GET' && url.pathname==='/api/settings') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      const guildId=url.searchParams.get('guild');
      if(!guildId || !client.guilds.cache.has(guildId))return send(res,404,{error:'السيرفر غير موجود أو البوت مو فيه.'});
      const settings={};for(const key of allowedKeys)settings[key]=get(guildId,key)||'';
      return send(res,200,{settings});
    }
    if(req.method==='POST' && url.pathname==='/api/settings') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      try {
        const body=await readBody(req), guildId=String(body.guildId||''), values=body.settings||{};
        if(!client.guilds.cache.has(guildId))return send(res,404,{error:'السيرفر غير موجود.'});
        const entries=Object.entries(values);
        if(!entries.length || entries.length>30)return send(res,400,{error:'ما فيه إعدادات للحفظ.'});
        for(const [key,value] of entries) {
          if(!allowedKeys.has(key))return send(res,400,{error:'إعداد غير مسموح: '+key});
          if(typeof value!=='string' || value.length>4000)return send(res,400,{error:'قيمة غير صالحة: '+key});
          if(key.endsWith('_color') && value && !safeColor(value))return send(res,400,{error:'اللون لازم يكون HEX مثل #5865F2.'});
          if(key.endsWith('_image') && !validImage(value))return send(res,400,{error:'رابط الصورة لازم يبدأ بـ HTTPS.'});
        }
        for(const [key,value] of entries) set(guildId,key,value);
        applySettings(guildId,values);
        return send(res,200,{ok:true,message:'انحفظت الإعدادات.'});
      } catch(error) { return send(res,400,{error:error.message}); }
    }
    if(req.method==='POST' && url.pathname==='/api/publish-ticket') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      try {
        const body=await readBody(req),guild=client.guilds.cache.get(String(body.guildId||'')),channel=await client.channels.fetch(String(body.channelId||'')).catch(()=>null);
        if(!guild || !channel || channel.guildId!==guild.id || !channel.isTextBased())return send(res,404,{error:'الروم غير موجود أو مو تابع للسيرفر.'});
        const permissions=channel.permissionsFor(client.user);
        if(!permissions?.has(['ViewChannel','SendMessages','EmbedLinks']))return send(res,403,{error:'البوت يحتاج View Channel وSend Messages وEmbed Links في الروم.'});
        const {EmbedBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle}=require('discord.js');
        const title=get(guild.id,'ticket_panel_title')||'الدعم الفني';
        const description=get(guild.id,'ticket_panel_description')||'تحتاج مساعدة؟ اضغط الزر وبيفتح لك روم خاص بينك وبين الطاقم.';
        const color=parseInt((get(guild.id,'ticket_panel_color')||'#5865F2').replace('#',''),16);
        const embed=new EmbedBuilder().setColor(color).setTitle(title).setDescription(description);
        const image=get(guild.id,'ticket_panel_image');if(image)embed.setImage(image);
        const label=get(guild.id,'ticket_button_label')||'افتح تذكرة';
        const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ticket_open').setLabel(label.slice(0,80)).setEmoji('🎫').setStyle(ButtonStyle.Primary));
        const message=await channel.send({embeds:[embed],components:[row]});
        return send(res,200,{ok:true,url:message.url});
      } catch(error) { logger.error('[Dashboard] Ticket panel publish failed:',error);return send(res,500,{error:'تعذر نشر اللوحة. تأكد من صلاحيات البوت.'}); }
    }
    if(req.method==='GET' && url.pathname==='/') {
      const file=path.join(publicDir,'index.html');
      if(!fs.existsSync(file))return send(res,500,{error:'Dashboard UI missing.'});
      return send(res,200,fs.readFileSync(file,'utf8'),'text/html; charset=utf-8');
    }
    return send(res,404,{error:'Not found'});
  });
  server.listen(port,()=>logger.log('[Dashboard] Listening on port '+port));
  return server;
}
module.exports={startDashboard};