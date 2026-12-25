const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { SETTING_REGISTRY } = require('./configuration');
const { executeModerationAction } = require('./moderation-service');
const { manageTicket } = require('./ticket-admin');
const { manageGiveaway } = require('./giveaway-admin');
const { manageCommunityRequest } = require('./community-admin');
const { SYSTEM_COMMANDS } = require('./system-commands');
const { createRateLimiter, isSameOriginMutation } = require('./dashboard-security');
const { createDatabaseBackup } = require('./backup-service');

const sessions = new Map();
const states = new Map();
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
const SESSION_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
function hashSessionToken(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }
function getDashboardSession(db, token) {
  if (!token) return null;
  if (db) {
    const tokenHash = hashSessionToken(token);
    const session = db.prepare('SELECT user_id AS userId, username, avatar, role, expires_at AS expires FROM dashboard_sessions WHERE token_hash=?').get(tokenHash);
    if (!session) return null;
    if (session.expires <= Date.now()) { db.prepare('DELETE FROM dashboard_sessions WHERE token_hash=?').run(tokenHash); return null; }
    return session;
  }
  const session = sessions.get(token);
  if (!session || session.expires <= Date.now()) { sessions.delete(token); return null; }
  return session;
}
const DASHBOARD_PORT = 1748;
const DEFAULT_DASHBOARD_REDIRECT_URI = 'http://92.6.87.12:1748/auth/callback';
const ALLOWED_DASHBOARD_USER_ID = String(process.env.DASHBOARD_OWNER_ID || '1293157778030071920').trim();
const allowedKeys = new Set(Object.keys(SETTING_REGISTRY));
const authRateLimiter = createRateLimiter({ limit: 10, windowMs: 10 * 60 * 1000 });
const apiRateLimiter = createRateLimiter({ limit: 120, windowMs: 60 * 1000 });

function send(res, status, body, type='application/json; charset=utf-8') {
  res.writeHead(status, {'content-type': type, 'cache-control': 'no-store', 'x-content-type-options':'nosniff'});
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}
function parseCookies(header='') {
  const cookies = {};
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 1) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    try { cookies[key] = decodeURIComponent(value); } catch { continue; }
  }
  return cookies;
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
function validImage(value) { return !value || (/^https?:\/\/.{8,}/i.test(value) && value.length<=500); }

async function startDashboard({client, get, set, db=null, configuration=null, commands=[], syncGuildCommands=async()=>{}, applySettings=()=>{}, manageGiveaway: finishGiveaway=null, logger=console}) {
  const port = DASHBOARD_PORT;
  const clientId = process.env.CLIENT_ID || client.application?.id;
  const clientSecret = process.env.CLIENT_SECRET;
  const redirectUri = String(process.env.DASHBOARD_REDIRECT_URI || DEFAULT_DASHBOARD_REDIRECT_URI).trim();
  let parsedRedirect;
  try { parsedRedirect = new URL(redirectUri); } catch { throw new Error('DASHBOARD_REDIRECT_URI must be a valid absolute URL.'); }
  if (!['http:', 'https:'].includes(parsedRedirect.protocol) || parsedRedirect.pathname !== '/auth/callback' || parsedRedirect.search || parsedRedirect.hash || parsedRedirect.username || parsedRedirect.password) {
    throw new Error('DASHBOARD_REDIRECT_URI must use HTTP(S) and end exactly with /auth/callback.');
  }
  if (!clientId) {
    logger.warn('[Dashboard] Disabled: Discord application ID is not available yet.');
    return null;
  }

  const publicDir = path.join(__dirname, '..', 'dashboard');
  if (db) db.exec('CREATE TABLE IF NOT EXISTS dashboard_managers (user_id TEXT PRIMARY KEY, added_by TEXT NOT NULL, added_at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS dashboard_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, username TEXT NOT NULL, avatar TEXT NOT NULL, role TEXT NOT NULL, expires_at INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS idx_dashboard_sessions_user ON dashboard_sessions(user_id); CREATE TABLE IF NOT EXISTS dashboard_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, guild TEXT NOT NULL, user_id TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL DEFAULT \'{}\', created_at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS dashboard_site_design (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)');
  if (db) db.prepare('DELETE FROM dashboard_sessions WHERE expires_at<=?').run(Date.now());
  const queueDatabaseBackup = (() => {
    let pending = Promise.resolve();
    return () => {
      const task = pending.then(() => createDatabaseBackup(db, { keep: 10 }));
      pending = task.catch(() => {});
      return task;
    };
  })();
  if (db && db.name && db.name !== ':memory:') {
    const backupTimer = setInterval(() => {
      queueDatabaseBackup().then(backup => logger.log('[Dashboard] Automatic database backup created:', backup.name)).catch(error => logger.error('[Dashboard] Automatic database backup failed:', error));
    }, 30 * 60 * 1000);
    backupTimer.unref?.();
  }
  const server = http.createServer(async (req,res)=>{
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
    res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('x-dns-prefetch-control', 'off');
    res.setHeader('x-permitted-cross-domain-policies', 'none');
    const clientAddress = req.socket?.remoteAddress || 'unknown';
    if (url.pathname.startsWith('/auth/')) {
      const result = authRateLimiter.check(clientAddress);
      if (!result.allowed) { res.setHeader('retry-after', String(Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000)))); return send(res, 429, { error: 'Too many sign-in attempts. Try again later.' }); }
    } else if (url.pathname.startsWith('/api/')) {
      const result = apiRateLimiter.check(clientAddress);
      if (!result.allowed) { res.setHeader('retry-after', String(Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000)))); return send(res, 429, { error: 'Too many dashboard requests. Try again shortly.' }); }
    }
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && url.pathname.startsWith('/api/') && !isSameOriginMutation(req)) {
      return send(res, 403, { error: 'Cross-origin dashboard requests are not allowed.' });
    }
    if (req.method==='GET' && url.pathname==='/auth/discord') {
      if(!clientSecret)return send(res,503,{error:'Discord OAuth Client Secret is missing. Add CLIENT_SECRET to the bot .env file.'});
      for (const [key,entry] of states) if (Date.now()-entry.createdAt>10*60*1000) states.delete(key);
      const state=crypto.randomBytes(24).toString('hex'); states.set(state,{createdAt:Date.now(),mobile:false});
      const query=new URLSearchParams({client_id:clientId,redirect_uri:redirectUri,response_type:'code',scope:'identify',state});
      res.writeHead(302,{location:'https://discord.com/oauth2/authorize?'+query.toString(),'cache-control':'no-store'});return res.end();
    }
    if (req.method==='GET' && url.pathname==='/auth/callback') {
      if(!clientSecret)return send(res,503,{error:'Discord OAuth Client Secret is missing. Add CLIENT_SECRET to the bot .env file.'});
      const state=url.searchParams.get('state'), created=states.get(state);states.delete(state);
      if(!created || Date.now()-created.createdAt>10*60*1000 || !url.searchParams.get('code')) { const reason=url.searchParams.has('error')?'cancelled':'invalid_state';res.writeHead(302,{location:'/?auth_error='+reason,'cache-control':'no-store'});return res.end(); }
      try {
        const tokenResponse=await fetch('https://discord.com/api/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,grant_type:'authorization_code',code:url.searchParams.get('code'),redirect_uri:redirectUri})});
        const token=await tokenResponse.json();
        if(!tokenResponse.ok || !token.access_token) throw new Error('OAuth token exchange failed');
        const userResponse=await fetch('https://discord.com/api/users/@me',{headers:{authorization:'Bearer '+token.access_token}});
        const user=await userResponse.json();
        if(!userResponse.ok || !/^\d{17,20}$/.test(String(user.id||''))) throw new Error('Discord user lookup failed');
        const isOwner=user.id===ALLOWED_DASHBOARD_USER_ID, manager=db?.prepare('SELECT user_id FROM dashboard_managers WHERE user_id=?').get(user.id);
        if(!isOwner&&!manager) { logger.warn('[Dashboard] Rejected OAuth login for an unauthorized Discord account: '+user.id);res.writeHead(302,{location:'/?auth_error=unauthorized','cache-control':'no-store'});return res.end(); }
        const sid=crypto.randomBytes(32).toString('hex'),session={userId:user.id,username:user.global_name||user.username,avatar:user.avatar?`https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`:`https://cdn.discordapp.com/embed/avatars/0.png`,role:isOwner?'owner':'manager',expires:Date.now()+SESSION_TTL};
        sessions.set(sid,session);
        if(db)db.prepare('INSERT INTO dashboard_sessions(token_hash,user_id,username,avatar,role,expires_at) VALUES(?,?,?,?,?,?)').run(hashSessionToken(sid),session.userId,session.username,session.avatar,session.role,session.expires);
        const forwardedProtocol=String(req.headers['x-forwarded-proto']||'').split(',')[0].trim();const secure=forwardedProtocol==='https'||!!req.socket.encrypted;res.writeHead(302,{location:'/dashboard', 'set-cookie':'ali_dashboard='+sid+'; HttpOnly; SameSite=Lax; Path=/; Max-Age='+SESSION_COOKIE_MAX_AGE+(secure?'; Secure':'')});return res.end();
      } catch(error) { logger.error('[Dashboard] OAuth failed:',error);res.writeHead(302,{location:'/?auth_error=oauth_failed','cache-control':'no-store'});return res.end(); }
    }
    const cookies=parseCookies(req.headers.cookie);
    const sid=cookies.ali_dashboard, session=getDashboardSession(db,sid);
    if(session && session.expires<Date.now()) { sessions.delete(sid); if(db)db.prepare('DELETE FROM dashboard_sessions WHERE token_hash=?').run(hashSessionToken(sid)); }
    const isOwner=!!(session&&session.userId===ALLOWED_DASHBOARD_USER_ID), isManager=!!(session&&(isOwner||db?.prepare('SELECT 1 FROM dashboard_managers WHERE user_id=?').get(session.userId))), authenticated=!!(session&&session.expires>Date.now()&&isManager), canManageBot=!!(authenticated&&(isOwner||session.role==='manager'));
    const ownerOnlyGuildRoutes=new Set([
      'GET /api/resources','GET /api/overview','GET /api/members',
      'POST /api/moderation','GET /api/suggestions','GET /api/applications','POST /api/community/action',
      'GET /api/giveaways','POST /api/giveaways/action','GET /api/tickets','POST /api/tickets/action',
      'GET /api/config/guild','POST /api/config/guild','GET /api/settings','POST /api/settings','GET /api/history',
      'GET /api/backups','POST /api/backups','POST /api/announce','POST /api/publish-embed','POST /api/publish-ticket'
    ]);
    if(authenticated&&!isOwner&&(ownerOnlyGuildRoutes.has(req.method+' '+url.pathname)||(req.method==='GET'&&url.pathname.startsWith('/api/backups/'))))return send(res,403,{error:'Owner access required. Managers can only manage the bot itself.'});
    if(req.method==='GET' && url.pathname==='/logout') { if(sid){sessions.delete(sid);if(db)db.prepare('DELETE FROM dashboard_sessions WHERE token_hash=?').run(hashSessionToken(sid));}res.writeHead(302,{location:'/','set-cookie':'ali_dashboard=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'});return res.end(); }
    if(req.method==='GET' && url.pathname==='/api/owner/site-design') {
      if(!authenticated)return send(res,401,{error:'Authentication required.'});
      if(!isOwner)return send(res,403,{error:'Owner access required.'});
      const rows=db?db.prepare('SELECT key,value FROM dashboard_site_design').all():[];
      return send(res,200,{design:Object.fromEntries(rows.map(row=>[row.key,row.value]))});
    }
    if(req.method==='POST' && url.pathname==='/api/owner/site-design') {
      if(!authenticated)return send(res,401,{error:'Authentication required.'});
      if(!isOwner)return send(res,403,{error:'Owner access required.'});
      try {
        const body=await readBody(req),design=body.design;
        const allowed={brand:v=>typeof v==='string'&&v.trim().length>0&&v.length<=40,logo:v=>typeof v==='string'&&v.length<=500&&(!v||v.startsWith('https://')||v.startsWith('http://')||v==='/brand.jpg'||/^\/uploads\/[a-f0-9]{36}\.(png|jpg|webp|gif)$/.test(v)),accent:v=>/^#[0-9a-fA-F]{6}$/.test(v),background:v=>/^#[0-9a-fA-F]{6}$/.test(v),surface:v=>/^#[0-9a-fA-F]{6}$/.test(v),text:v=>/^#[0-9a-fA-F]{6}$/.test(v),font:v=>['Inter','Space Grotesk','system-ui','Arial'].includes(v),radius:v=>/^([8-9]|[12][0-9]|3[0-2])$/.test(String(v)),width:v=>/^(11[0-9]{2}|1[2-5][0-9]{2}|1600)$/.test(String(v)),sidebar:v=>/^(19[0-9]|2[0-9]{2}|3[0-3][0-9]|340)$/.test(String(v)),tagline:v=>typeof v==='string'&&v.length<=60,heroTitle:v=>typeof v==='string'&&v.length<=90,heroDescription:v=>typeof v==='string'&&v.length<=240,buttonRadius:v=>/^([6-9]|1[0-9]|2[0-4])$/.test(String(v)),backgroundImage:v=>typeof v==='string'&&v.length<=500&&(!v||/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?(?:\/[A-Za-z0-9._~:/?&=%-]*)?$/.test(v)||/^\/uploads\/[a-f0-9]{36}\.(png|jpg|webp|gif)$/.test(v))};
        if(!design||typeof design!=='object'||Array.isArray(design))return send(res,400,{error:'Invalid design payload.'});
        for(const [key,value] of Object.entries(design))if(!allowed[key]||!allowed[key](value))return send(res,400,{error:'Invalid website design value: '+key});
        if(db){const save=db.transaction(()=>{for(const [key,value] of Object.entries(design))db.prepare('INSERT INTO dashboard_site_design(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').run(key,String(value),Date.now())});save();}
        if(db)db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run('dashboard',session.userId,'site_design_updated',JSON.stringify({keys:Object.keys(design)}),Date.now());
        return send(res,200,{ok:true,design});
      } catch(error){return send(res,400,{error:error.message||'Unable to save website design.'});}
    }
    if(req.method==='GET' && url.pathname==='/api/managers') {
      if(!authenticated)return send(res,401,{error:'سجّل دخولك أول.'});
      if(!isOwner)return send(res,403,{error:'إدارة المدراء متاحة لمالك اللوحة فقط.'});
      const managers=db?db.prepare('SELECT user_id AS userId,added_at AS addedAt FROM dashboard_managers ORDER BY added_at ASC').all():[];
      return send(res,200,{managers});
    }
    if(req.method==='POST' && url.pathname==='/api/managers') {
      if(!authenticated)return send(res,401,{error:'سجّل دخولك أول.'});
      if(!isOwner)return send(res,403,{error:'إضافة المدراء متاحة لمالك اللوحة فقط.'});
      try {
        const body=await readBody(req),userId=String(body.userId||'').trim();
        if(!/^\d{17,20}$/.test(userId))return send(res,400,{error:'اكتب Discord User ID صحيح.'});
        if(userId===ALLOWED_DASHBOARD_USER_ID)return send(res,400,{error:'مالك اللوحة موجود بصلاحية أعلى.'});
        db.prepare('INSERT OR IGNORE INTO dashboard_managers(user_id,added_by,added_at) VALUES(?,?,?)').run(userId,session.userId,Date.now());
        if(db)db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run('dashboard',session.userId,'manager_added',JSON.stringify({userId}),Date.now());
        return send(res,200,{ok:true,managers:db.prepare('SELECT user_id AS userId,added_at AS addedAt FROM dashboard_managers ORDER BY added_at ASC').all()});
      } catch(error) { return send(res,400,{error:error.message}); }
    }
    if(req.method==='DELETE' && url.pathname.startsWith('/api/managers/')) {
      if(!authenticated)return send(res,401,{error:'سجّل دخولك أول.'});
      if(!isOwner)return send(res,403,{error:'إزالة المدراء متاحة لمالك اللوحة فقط.'});
      const userId=decodeURIComponent(url.pathname.slice('/api/managers/'.length));
      if(!/^\d{17,20}$/.test(userId)||userId===ALLOWED_DASHBOARD_USER_ID)return send(res,400,{error:'معرّف المدير غير صالح.'});
      const removed=db.prepare('DELETE FROM dashboard_managers WHERE user_id=?').run(userId).changes;
      if(removed&&db)db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run('dashboard',session.userId,'manager_removed',JSON.stringify({userId}),Date.now());
      for(const [activeSid,activeSession] of sessions)if(activeSession.userId===userId)sessions.delete(activeSid);
      if(db)db.prepare('DELETE FROM dashboard_sessions WHERE user_id=?').run(userId);
      return send(res,200,{ok:true,removed});
    }
    if(req.method==='GET' && url.pathname==='/api/state') {
      if(!authenticated)return send(res,401,{error:'سجّل دخولك أول.'});
      const guilds=[...client.guilds.cache.values()].map(g=>({id:g.id,name:g.name,icon:g.iconURL()}));
      return send(res,200,{userId:session.userId,role:isOwner?'owner':'manager',isOwner,user:{username:session.username,avatar:session.avatar},bot:{online:client.isReady(),username:client.user?.username||null,ping:client.ws?.ping??null},guilds:isOwner?guilds:[]});
    }
    if(req.method==='GET' && url.pathname==='/api/health') {
      if(!authenticated)return send(res,401,{error:'Authentication required.'});
      const guilds=[...client.guilds.cache.values()];
      const memory=process.memoryUsage();
      return send(res,200,{
        status:client.isReady()?'online':'offline',
        bot:{username:client.user?.username||null,ping:client.ws?.ping??null,guildCount:guilds.length,memberCount:guilds.reduce((total,guild)=>total+Number(guild.memberCount||0),0)},
        runtime:{uptimeSeconds:Math.floor(process.uptime()),heapUsedMb:Math.round(memory.heapUsed/1024/1024*10)/10,rssMb:Math.round(memory.rss/1024/1024*10)/10,node:process.version},
        checkedAt:Date.now()
      });
    }
    if(req.method==='POST' && url.pathname==='/api/upload-image') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      const mime=String(req.headers['content-type']||'').split(';')[0].toLowerCase();
      const extensions={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'};
      if(!extensions[mime])return send(res,415,{error:'ارفع PNG أو JPG أو WEBP أو GIF فقط.'});
      if(Number(req.headers['content-length']||0)>8*1024*1024)return send(res,413,{error:'حجم الصورة أكبر من 8MB.'});
      try {
        const chunks=[];let size=0;
        for await (const chunk of req){size+=chunk.length;if(size>8*1024*1024)return send(res,413,{error:'حجم الصورة أكبر من 8MB.'});chunks.push(chunk);}
        if(!size)return send(res,400,{error:'ملف الصورة فاضي.'});
        const buffer=Buffer.concat(chunks),signatures={'image/png':Buffer.from([137,80,78,71,13,10,26,10]),'image/jpeg':Buffer.from([255,216,255]),'image/gif':Buffer.from('GIF8'),'image/webp':Buffer.from('RIFF')},signature=signatures[mime];
        if(!buffer.subarray(0,signature.length).equals(signature)||(mime==='image/webp'&&buffer.toString('ascii',8,12)!=='WEBP'))return send(res,400,{error:'محتوى الملف ما يطابق نوع الصورة.'});
        const dir=path.join(publicDir,'uploads');fs.mkdirSync(dir,{recursive:true});const filename=crypto.randomBytes(18).toString('hex')+'.'+extensions[mime];fs.writeFileSync(path.join(dir,filename),buffer,{flag:'wx'});
        const host=String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim(),protocol=String(req.headers['x-forwarded-proto']||(req.socket?.encrypted?'https':'http')).split(',')[0].trim();
        if(!host)return send(res,400,{error:'تعذر تحديد رابط الموقع.'});return send(res,200,{ok:true,url:protocol+'://'+host+'/uploads/'+filename});
      } catch(error){logger.error('[Dashboard] Image upload failed:',error);return send(res,500,{error:'تعذر حفظ الصورة.'});}
    }
    if(req.method==='GET' && ['/favicon.jpg','/brand.jpg','/social-banner.jpg'].includes(url.pathname)) {
      const assets={'/favicon.jpg':'1797938608796.jpg','/brand.jpg':'1797938608796.jpg','/social-banner.jpg':'1797938795405.jpg'};
      const file=path.join(publicDir,assets[url.pathname]);
      if(!fs.existsSync(file))return send(res,404,{error:'Image asset missing.'});
      res.writeHead(200,{'content-type':'image/jpeg','cache-control':'public, max-age=31536000, immutable','x-content-type-options':'nosniff'});return fs.createReadStream(file).pipe(res);
    }
    if(req.method==='GET' && url.pathname.startsWith('/uploads/')) {
      const filename=path.basename(url.pathname.slice('/uploads/'.length));
      if(!/^[a-f0-9]{36}\.(png|jpg|webp|gif)$/.test(filename))return send(res,404,{error:'Not found'});
      const file=path.join(publicDir,'uploads',filename);if(!fs.existsSync(file))return send(res,404,{error:'Not found'});
      const mime=filename.endsWith('.png')?'image/png':filename.endsWith('.jpg')?'image/jpeg':filename.endsWith('.webp')?'image/webp':'image/gif';
      res.writeHead(200,{'content-type':mime,'cache-control':'public, max-age=31536000, immutable','x-content-type-options':'nosniff'});return fs.createReadStream(file).pipe(res);
    }
    if(req.method==='GET' && url.pathname==='/api/resources') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      const guild=client.guilds.cache.get(url.searchParams.get('guild'));
      if(!guild)return send(res,404,{error:'السيرفر غير موجود.'});
      const channels=[...guild.channels.cache.values()].filter(ch=>ch.type===0||ch.type===4).map(ch=>({id:ch.id,name:ch.name,type:ch.type}));
      const roles=[...guild.roles.cache.values()].filter(role=>role.id!==guild.id).map(role=>({id:role.id,name:role.name}));
      return send(res,200,{channels,roles});
    }
    if(req.method==='GET' && url.pathname==='/api/overview') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      const guildId=url.searchParams.get('guild'),guild=client.guilds.cache.get(guildId);
      if(!guild)return send(res,404,{error:'السيرفر غير موجود.'});
      let tickets={total:0,open:0,closed:0},suggestions={total:0,pending:0},giveaways={active:0},recent=[];
      if(db) {
        try { tickets=db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status='open' THEN 1 ELSE 0 END) AS open, SUM(CASE WHEN status='closed' THEN 1 ELSE 0 END) AS closed FROM tickets WHERE guild=?").get(guildId)||tickets; } catch {}
        try { suggestions=db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending FROM suggestions WHERE guild=?").get(guildId)||suggestions; } catch {}
        try { giveaways=db.prepare("SELECT COUNT(*) AS active FROM giveaways WHERE guild=? AND ended=0").get(guildId)||giveaways; } catch {}
        try { recent=db.prepare("SELECT channel,owner,status,created_at,ticket_number FROM tickets WHERE guild=? ORDER BY created_at DESC LIMIT 8").all(guildId).map(t=>({title:'تذكرة رقم '+(t.ticket_number||'—'),detail:(t.status==='open'?'مفتوحة':'مغلقة')+' · <@'+t.owner+'>',channel:t.channel,timestamp:t.created_at})); } catch {}
      }
      try {
        const logId=get(guildId,'logs'),logChannel=logId?await client.channels.fetch(logId).catch(()=>null):null;
        if(logChannel?.guildId===guildId && logChannel.isTextBased()) {
          const messages=await logChannel.messages.fetch({limit:8});
          const logItems=[...messages.values()].map(message=>({title:message.embeds[0]?.title||'نشاط البوت',detail:String(message.content||message.embeds[0]?.description||'تم تسجيل حدث في السيرفر.').slice(0,180),timestamp:message.createdTimestamp}));
          if(logItems.length)recent=logItems;
        }
      } catch {}
      return send(res,200,{guild:{id:guild.id,name:guild.name,members:guild.memberCount||guild.members.cache.size,channels:guild.channels.cache.size,roles:guild.roles.cache.size},tickets:{total:Number(tickets.total||0),open:Number(tickets.open||0),closed:Number(tickets.closed||0)},suggestions:{total:Number(suggestions.total||0),pending:Number(suggestions.pending||0)},giveaways:{active:Number(giveaways.active||0)},recent});
    }
    if(req.method==='GET' && url.pathname==='/api/members') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      const guild=client.guilds.cache.get(url.searchParams.get('guild'));
      if(!guild)return send(res,404,{error:'السيرفر غير موجود.'});
      const query=String(url.searchParams.get('q')||'').trim().slice(0,32);
      let members=[];
      try {
        if(query.length>=2&&typeof guild.members.search==='function')members=[...((await guild.members.search({query,limit:25})).values())];
        else members=[...guild.members.cache.values()].filter(member=>!query||member.user.tag.toLowerCase().includes(query.toLowerCase())||member.displayName.toLowerCase().includes(query.toLowerCase())).slice(0,25);
      } catch(error){logger.warn('[Dashboard] Member search failed:',error.message);}
      return send(res,200,{members:members.filter(member=>!member.user.bot).map(member=>({id:member.id,name:member.displayName,tag:member.user.tag}))});
    }
    if(req.method==='POST' && url.pathname==='/api/moderation') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      try {
        const body=await readBody(req),guildId=String(body.guildId||''),guild=client.guilds.cache.get(guildId);
        if(configuration?.getGuild(guildId,'moderation_enabled')==='false')return send(res,403,{error:'نظام الإشراف متوقف من إعدادات البوت.'});
        if(!guild)return send(res,404,{error:'السيرفر غير موجود.'});
        const result=await executeModerationAction({guild,action:body.action,userId:body.userId,channelId:body.channelId,roleId:body.roleId,minutes:body.minutes,amount:body.amount,seconds:body.seconds,reason:body.reason});
        if(db)db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run(guildId,session.userId,'moderation_action',JSON.stringify({action:result.action,userId:result.userId||null,channelId:result.channelId||null,roleId:result.roleId||null,deleted:result.deleted??null,seconds:result.seconds??null}),Date.now());
        return send(res,200,{ok:true,result});
      } catch(error){logger.error('[Dashboard] Moderation action failed:',error);return send(res,400,{error:error.message||'تعذر تنفيذ الإجراء.'});}
    }
    if(req.method==='GET' && (url.pathname==='/api/suggestions'||url.pathname==='/api/applications')) {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      const guildId=url.searchParams.get('guild'),guild=client.guilds.cache.get(guildId);
      if(!guild)return send(res,404,{error:'السيرفر غير موجود.'});
      if(!db)return send(res,503,{error:'قاعدة البيانات غير جاهزة.'});
      const kind=url.pathname==='/api/suggestions'?'suggestions':'applications';
      const rows=kind==='suggestions'
        ?db.prepare('SELECT message_id,channel,author,status,content,created_at FROM suggestions WHERE guild=? ORDER BY created_at DESC LIMIT 50').all(guildId)
        :db.prepare('SELECT message_id,channel,applicant,status,created_at,details FROM applications WHERE guild=? ORDER BY created_at DESC LIMIT 50').all(guildId);
      const items=rows.map(row=>{const channel=guild.channels.cache.get(row.channel);let details={};if(kind==='applications'){try{details=JSON.parse(row.details||'{}')}catch{}}return {messageId:row.message_id,channelId:row.channel,channelName:channel?.name||row.channel,authorId:row.author||row.applicant,authorName:guild.members.cache.get(row.author||row.applicant)?.displayName||row.author||row.applicant,status:row.status,content:row.content||'',details,createdAt:row.created_at||0};});
      return send(res,200,{items});
    }
    if(req.method==='POST' && url.pathname==='/api/community/action') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      try {
        const body=await readBody(req),guildId=String(body.guildId||''),guild=client.guilds.cache.get(guildId);
        if(!guild)return send(res,404,{error:'السيرفر غير موجود.'});
        const result=await manageCommunityRequest({db,guild,kind:body.kind,messageId:String(body.messageId||''),action:body.action});
        if(db)db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run(guildId,session.userId,body.kind+'_'+body.action,JSON.stringify({messageId:result.messageId}),Date.now());
        return send(res,200,{ok:true,result});
      }catch(error){logger.error('[Dashboard] Community decision failed:',error);return send(res,400,{error:error.message||'تعذر تحديث الطلب.'});}
    }
    if(req.method==='GET' && url.pathname==='/api/giveaways') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      const guildId=url.searchParams.get('guild'),guild=client.guilds.cache.get(guildId);
      if(!guild)return send(res,404,{error:'السيرفر غير موجود.'});
      if(!db)return send(res,503,{error:'قاعدة البيانات غير جاهزة.'});
      const items=db.prepare('SELECT message_id,channel,prize,winners,end_at,ended FROM giveaways WHERE guild=? ORDER BY end_at DESC LIMIT 50').all(guildId).map(item=>({messageId:item.message_id,channelId:item.channel,channelName:guild.channels.cache.get(item.channel)?.name||item.channel,prize:item.prize,winners:item.winners,endAt:item.end_at,ended:!!item.ended}));
      return send(res,200,{items});
    }
    if(req.method==='POST' && url.pathname==='/api/giveaways/action') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      try {
        const body=await readBody(req),guildId=String(body.guildId||''),guild=client.guilds.cache.get(guildId);
        if(!guild)return send(res,404,{error:'السيرفر غير موجود.'});
        const result=await manageGiveaway({db,guildId,messageId:String(body.messageId||''),action:body.action,finishGiveaway});
        if(db)db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run(guildId,session.userId,'giveaway_'+body.action,JSON.stringify({messageId:result.messageId,winners:result.winners.length}),Date.now());
        return send(res,200,{ok:true,result});
      }catch(error){logger.error('[Dashboard] Giveaway action failed:',error);return send(res,400,{error:error.message||'تعذر تنفيذ إجراء القيف أواي.'});}
    }
    if(req.method==='GET' && url.pathname==='/api/tickets') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      const guildId=url.searchParams.get('guild'),guild=client.guilds.cache.get(guildId);
      if(!guild)return send(res,404,{error:'السيرفر غير موجود.'});
      if(!db)return send(res,503,{error:'قاعدة البيانات غير جاهزة.'});
      const items=db.prepare("SELECT channel,owner,status,created_at,ticket_number FROM tickets WHERE guild=? AND status<>'deleted' ORDER BY created_at DESC LIMIT 50").all(guildId).map(ticket=>{
        const channel=guild.channels.cache.get(ticket.channel),member=guild.members.cache.get(ticket.owner);
        return {channelId:ticket.channel,channelName:channel?.name||('ticket-'+(ticket.ticket_number||'')),ownerId:ticket.owner,ownerName:member?.displayName||member?.user?.tag||ticket.owner,status:ticket.status,ticketNumber:ticket.ticket_number,createdAt:ticket.created_at};
      });
      return send(res,200,{items});
    }
    if(req.method==='POST' && url.pathname==='/api/tickets/action') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      try {
        const body=await readBody(req),guildId=String(body.guildId||''),guild=client.guilds.cache.get(guildId);
        if(!guild)return send(res,404,{error:'السيرفر غير موجود.'});
        const logsChannelId=configuration?.getGuild(guildId,'logs')||'';
        const result=await manageTicket({db,guild,channelId:String(body.channelId||''),action:body.action,logsChannelId,closedBy:session.userId,actorId:session.userId});
        if(db)db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run(guildId,session.userId,'ticket_'+body.action,JSON.stringify({channelId:result.channelId,status:result.status,transcriptMessages:result.transcriptMessages||0}),Date.now());
        return send(res,200,{ok:true,result});
      }catch(error){logger.error('[Dashboard] Ticket action failed:',error);return send(res,400,{error:error.message||'تعذر تنفيذ إجراء التذكرة.'});}
    }
    if(req.method==='GET' && url.pathname==='/api/config/global') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      if(!canManageBot)return send(res,403,{error:'إعدادات البوت تتطلب صلاحية Manager في الداشبورد.'});
      if(!configuration)return send(res,503,{error:'خدمة الإعدادات غير جاهزة.'});
      return send(res,200,{settings:configuration.getAllGlobal()});
    }
    if(req.method==='POST' && url.pathname==='/api/config/global') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      if(!canManageBot)return send(res,403,{error:'إعدادات البوت تتطلب صلاحية Manager في الداشبورد.'});
      if(!configuration)return send(res,503,{error:'خدمة الإعدادات غير جاهزة.'});
      try {
        const body=await readBody(req), values=body.settings||{};
        const changed=configuration.setGlobal(values);
        if(db)db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run('global',session.userId,'global_settings_updated',JSON.stringify({scope:'global',keys:changed}),Date.now());
        applySettings(null,values);
        return send(res,200,{ok:true,changed});
      } catch(error) { return send(res,400,{error:error.message}); }
    }
    if(req.method==='GET' && url.pathname==='/api/config/guild') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      if(!configuration)return send(res,503,{error:'خدمة الإعدادات غير جاهزة.'});
      const guildId=url.searchParams.get('guild');
      if(!guildId||!client.guilds.cache.has(guildId))return send(res,404,{error:'السيرفر غير موجود.'});
      return send(res,200,{settings:configuration.getAllGuild(guildId)});
    }
    if(req.method==='POST' && url.pathname==='/api/config/guild') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      if(!configuration)return send(res,503,{error:'خدمة الإعدادات غير جاهزة.'});
      try {
        const body=await readBody(req),guildId=String(body.guildId||''),values=body.settings||{},guild=client.guilds.cache.get(guildId);
        if(!guild)return send(res,404,{error:'السيرفر غير موجود.'});
        for(const [key,value] of Object.entries(values)) {
          const rule=SETTING_REGISTRY[key];
          if(!rule||rule.scope!=='guild'||!rule.validate(value))return send(res,400,{error:'إعداد أو قيمة غير صالحة: '+key});
          if(!value)continue;
          if(rule.type==='discord-channel'||rule.type==='discord-channel-category') {
            const selected=guild.channels.cache.get(value),expected=rule.type==='discord-channel-category'?4:0;
            if(!selected||selected.type!==expected)return send(res,400,{error:'اختيار الروم غير صالح أو مو تابع للسيرفر المحدد: '+key});
          } else if(rule.type==='discord-role'&&!guild.roles.cache.has(value))return send(res,400,{error:'اختيار الرتبة غير صالح أو مو تابعة للسيرفر المحدد: '+key});
        }
        const changed=configuration.setGuild(guildId,values);
        if(db)db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run(guildId,session.userId,'guild_settings_updated',JSON.stringify({scope:'guild',keys:changed}),Date.now());
        applySettings(guildId,values);
        return send(res,200,{ok:true,changed});
      } catch(error) { return send(res,400,{error:error.message}); }
    }
    if(req.method==='GET' && url.pathname==='/api/settings') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      const guildId=url.searchParams.get('guild');
      if(!guildId || !client.guilds.cache.has(guildId))return send(res,404,{error:'السيرفر غير موجود أو البوت مو فيه.'});
      const settings=configuration?configuration.resolveConfig(guildId):Object.fromEntries([...allowedKeys].map(key=>[key,get(guildId,key)||'']));
      return send(res,200,{settings});
    }
    if(req.method==='POST' && url.pathname==='/api/settings') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      if(!configuration)return send(res,503,{error:'خدمة الإعدادات غير جاهزة.'});
      try {
        const body=await readBody(req),guildId=String(body.guildId||''),values=body.settings||{},guild=client.guilds.cache.get(guildId);
        if(!guild)return send(res,404,{error:'السيرفر غير موجود.'});
        if(!values||typeof values!=='object'||Array.isArray(values))return send(res,400,{error:'صيغة الإعدادات غير صالحة.'});
        const globalValues={},guildValues={};
        for(const [key,value] of Object.entries(values)) {
          const rule=require('./configuration').SETTING_REGISTRY[key];
          if(!rule||!rule.validate(value))return send(res,400,{error:'إعداد أو قيمة غير صالحة: '+key});
          if(rule.scope==='global')globalValues[key]=value;else guildValues[key]=value;
        }
        for(const [key,value] of Object.entries(guildValues)) {
          if(!value)continue;
          const rule=require('./configuration').SETTING_REGISTRY[key];
          if(rule.type==='discord-channel'||rule.type==='discord-channel-category') {
            const selected=guild.channels.cache.get(value),expected=rule.type==='discord-channel-category'?4:0;
            if(!selected||selected.type!==expected)return send(res,400,{error:'اختيار الروم غير صالح أو مو تابع للسيرفر المحدد: '+key});
          } else if(rule.type==='discord-role'&&!guild.roles.cache.has(value))return send(res,400,{error:'اختيار الرتبة غير صالح أو مو تابعة للسيرفر المحدد: '+key});
        }
        db.transaction(()=>{
          if(Object.keys(globalValues).length&&!canManageBot)throw new Error('إعدادات البوت تتطلب صلاحية Manager في الداشبورد.');
          if(Object.keys(globalValues).length)configuration.setGlobal(globalValues);
          if(Object.keys(guildValues).length)configuration.setGuild(guildId,guildValues);
        })();
        if(db) {
          if(Object.keys(globalValues).length)db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run('global',session.userId,'global_settings_updated',JSON.stringify({scope:'global',keys:Object.keys(globalValues)}),Date.now());
          if(Object.keys(guildValues).length)db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run(guildId,session.userId,'guild_settings_updated',JSON.stringify({scope:'guild',keys:Object.keys(guildValues)}),Date.now());
        }
        if(Object.keys(globalValues).length||Object.keys(guildValues).length)applySettings(guildId,{...globalValues,...guildValues});
        if(Object.keys(guildValues).some(key=>Object.prototype.hasOwnProperty.call(SYSTEM_COMMANDS,key)))await syncGuildCommands(guildId);
        return send(res,200,{ok:true,message:'انحفظت الإعدادات وتم تحديث أوامر السيرفر.'});
      } catch(error) { return send(res,400,{error:error.message}); }
    }
    if(req.method==='GET' && url.pathname==='/api/history') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      const guildId=url.searchParams.get('guild');
      if(!guildId || !client.guilds.cache.has(guildId))return send(res,404,{error:'السيرفر غير موجود.'});
      let items=[];
      if(db)try{items=db.prepare("SELECT user_id AS userId,action,details,created_at FROM dashboard_audit WHERE guild IN (?, 'global', 'dashboard') ORDER BY id DESC LIMIT 40").all(guildId).map(item=>({actorId:item.userId,action:item.action,details:JSON.parse(item.details||'[]'),timestamp:item.created_at}));}catch{}
      return send(res,200,{items});
    }
    if(req.method==='GET' && url.pathname==='/api/backups') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      if(!db || !db.name || db.name===':memory:')return send(res,400,{error:'قاعدة البيانات الحالية لا تدعم النسخ الاحتياطي للملفات.'});
      const backupDir=path.join(path.dirname(path.resolve(db.name)),'backups');
      const items=fs.existsSync(backupDir)?fs.readdirSync(backupDir).filter(name=>/^backup-\d{13}\.sqlite$/.test(name)).map(name=>{const stat=fs.statSync(path.join(backupDir,name));return{name,size:stat.size,createdAt:stat.mtimeMs};}).sort((a,b)=>b.createdAt-a.createdAt):[];
      return send(res,200,{items});
    }
    if(req.method==='POST' && url.pathname==='/api/backups') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      if(!db || !db.name || db.name===':memory:')return send(res,400,{error:'قاعدة البيانات الحالية لا تدعم النسخ الاحتياطي للملفات.'});
      try {
        const backup=await queueDatabaseBackup();
        db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run('global',session.userId,'backup_created',JSON.stringify({name:backup.name}),Date.now());
        return send(res,200,{ok:true,name:backup.name});
      } catch(error){logger.error('[Dashboard] Backup failed:',error);return send(res,500,{error:'تعذر إنشاء النسخة الاحتياطية.'});}
    }
    if(req.method==='GET' && url.pathname.startsWith('/api/backups/')) {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      const name=path.basename(url.pathname.slice('/api/backups/'.length));
      if(!/^backup-\d{13}\.sqlite$/.test(name) || !db || !db.name)return send(res,404,{error:'النسخة غير موجودة.'});
      const file=path.join(path.dirname(path.resolve(db.name)),'backups',name);
      if(!fs.existsSync(file))return send(res,404,{error:'النسخة غير موجودة.'});
      res.writeHead(200,{'content-type':'application/octet-stream','content-disposition':'attachment; filename="'+name+'"','cache-control':'no-store','x-content-type-options':'nosniff'});
      return fs.createReadStream(file).pipe(res);
    }
    if(req.method==='POST' && url.pathname==='/api/announce') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      try {
        const body=await readBody(req),guildId=String(body.guildId||''),guild=client.guilds.cache.get(guildId),channelId=String(body.channelId||''),message=String(body.message||'').trim();
        if(configuration?.getGuild(guildId,'announce_enabled')==='false')return send(res,403,{error:'نظام الإعلانات متوقف من إعدادات السيرفر.'});
        if(!guild)return send(res,404,{error:'السيرفر غير موجود.'});
        if(!/^\d{17,20}$/.test(channelId)||!message||message.length>1900)return send(res,400,{error:'حدد رومًا صالحًا واكتب إعلانًا من 1 إلى 1900 حرف.'});
        const channel=guild.channels.cache.get(channelId);
        if(!channel||channel.type!==0)return send(res,400,{error:'الروم المختار مو رومًا نصيًا تابعًا للسيرفر.'});
        const sent=await channel.send({content:message,allowedMentions:{parse:[]}});
        if(db)db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run(guildId,session.userId,'announcement_sent',JSON.stringify({channelId,messageId:sent.id,length:message.length}),Date.now());
        return send(res,200,{ok:true,messageId:sent.id,url:sent.url});
      }catch(error){logger.error('[Dashboard] Announcement failed:',error);return send(res,400,{error:error.message||'تعذر إرسال الإعلان.'});}
    }
    if(req.method==='POST' && url.pathname==='/api/publish-embed') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      try {
        const body=await readBody(req),guildId=String(body.guildId||''),guild=client.guilds.cache.get(guildId),channel=await client.channels.fetch(String(body.channelId||'')).catch(()=>null);
        if(configuration?.getGuild(guildId,'embed_enabled')==='false')return send(res,403,{error:'مصمم الإيمبد متوقف من إعدادات السيرفر.'});
        const title=String(body.title||'').trim(),description=String(body.description||'').trim(),color=String(body.color||'#5865F2'),image=String(body.image||'').trim();
        if(!guild || !channel || channel.guildId!==guild.id || !channel.isTextBased())return send(res,404,{error:'الروم غير موجود أو مو تابع للسيرفر.'});
        if(!title || title.length>256 || !description || description.length>4000)return send(res,400,{error:'العنوان مطلوب (256 حرف كحد أقصى) والوصف مطلوب (4000 حرف كحد أقصى).'});
        if(!safeColor(color))return send(res,400,{error:'اللون لازم يكون HEX مثل #5865F2.'});
        if(!validImage(image))return send(res,400,{error:'رابط الصورة غير صالح.'});
        if(!channel.permissionsFor(client.user)?.has(['ViewChannel','SendMessages','EmbedLinks']))return send(res,403,{error:'البوت يحتاج View Channel وSend Messages وEmbed Links في الروم.'});
        const {EmbedBuilder}=require('discord.js');
        const embed=new EmbedBuilder().setColor(parseInt(color.replace('#',''),16)).setTitle(title).setDescription(description).setFooter({text:'𝗤𝗲𝘃𝗼𝗿𝗮'}).setTimestamp();
        if(image)embed.setImage(image);
        const message=await channel.send({embeds:[embed]});
        if(db)db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run(guildId,session.userId,'embed_published',JSON.stringify({channelId:channel.id,messageId:message.id}),Date.now());
        return send(res,200,{ok:true,url:message.url});
      } catch(error){logger.error('[Dashboard] Embed publish failed:',error);return send(res,500,{error:'تعذر نشر الإيمبد. تأكد من صلاحيات البوت.'});}
    }
    if(req.method==='POST' && url.pathname==='/api/publish-ticket') {
      if(!authenticated)return send(res,401,{error:'غير مصرح.'});
      try {
        const body=await readBody(req),guildId=String(body.guildId||''),guild=client.guilds.cache.get(guildId),channel=await client.channels.fetch(String(body.channelId||'')).catch(()=>null);
        if(configuration?.getGuild(guildId,'tickets_enabled')==='false')return send(res,403,{error:'نظام التكتات متوقف من إعدادات السيرفر.'});
        if(!guild || !channel || channel.guildId!==guild.id || !channel.isTextBased())return send(res,404,{error:'الروم غير موجود أو مو تابع للسيرفر.'});
        const permissions=channel.permissionsFor(client.user);
        if(!permissions?.has(['ViewChannel','SendMessages','EmbedLinks']))return send(res,403,{error:'البوت يحتاج View Channel وSend Messages وEmbed Links في الروم.'});
        const {EmbedBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle}=require('discord.js');
        const title=configuration.getGlobal('ticket_panel_title')||'الدعم الفني';
        const description=configuration.getGlobal('ticket_panel_description')||'تحتاج مساعدة؟ اضغط الزر وبيفتح لك روم خاص بينك وبين الطاقم.';
        const color=parseInt((configuration.getGlobal('ticket_panel_color')||'#5865F2').replace('#',''),16);
        const embed=new EmbedBuilder().setColor(color).setTitle(title).setDescription(description);
        const image=configuration.getGlobal('ticket_panel_image');if(image)embed.setImage(image);
        const label=configuration.getGlobal('ticket_button_label')||'افتح تذكرة';
        const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ticket_open').setLabel(label.slice(0,80)).setEmoji('🎫').setStyle(ButtonStyle.Primary));
        const message=await channel.send({embeds:[embed],components:[row]});
        if(db)db.prepare('INSERT INTO dashboard_audit(guild,user_id,action,details,created_at) VALUES(?,?,?,?,?)').run(guildId,session.userId,'ticket_panel_published',JSON.stringify({channelId:channel.id,messageId:message.id}),Date.now());
        return send(res,200,{ok:true,url:message.url});
      } catch(error) { logger.error('[Dashboard] Ticket panel publish failed:',error);return send(res,500,{error:'تعذر نشر اللوحة. تأكد من صلاحيات البوت.'}); }
    }
    if(req.method==='GET' && (url.pathname==='/brand.jpg'||url.pathname==='/social-banner.jpg')) {
      const asset=url.pathname==='/brand.jpg'?'1797938608796.jpg':'1797938795405.jpg';
      const file=path.join(publicDir,asset);
      if(!fs.existsSync(file))return send(res,404,{error:'Brand asset missing.'});
      res.writeHead(200,{'content-type':'image/jpeg','cache-control':'public, max-age=86400','x-content-type-options':'nosniff'});
      return fs.createReadStream(file).pipe(res);
    }
    if(req.method==='GET' && url.pathname==='/app-icon.svg') {
      const assets={'/app-icon.svg':['app-icon.svg','image/svg+xml']};
      const [name,type]=assets[url.pathname],file=path.join(publicDir,name);
      if(!fs.existsSync(file))return send(res,404,{error:'App asset missing.'});
      res.writeHead(200,{'content-type':type,'cache-control':'public, max-age=3600','x-content-type-options':'nosniff'});
      return fs.createReadStream(file).pipe(res);
    }
    if(req.method==='GET' && (url.pathname==='/dashboard'||url.pathname==='/dashboard/')) {
      const file=path.join(publicDir,'index.html');
      if(!fs.existsSync(file))return send(res,500,{error:'Dashboard UI missing.'});
      return send(res,200,fs.readFileSync(file,'utf8'),'text/html; charset=utf-8');
    }
    if(req.method==='GET' && url.pathname==='/') {
      if(authenticated){res.writeHead(302,{location:'/dashboard','cache-control':'no-store'});return res.end();}
      const file=path.join(publicDir,'home.html');
      if(!fs.existsSync(file))return send(res,500,{error:'Homepage UI missing.'});
      return send(res,200,fs.readFileSync(file,'utf8'),'text/html; charset=utf-8');
    }
    return send(res,404,{error:'Not found'});
  });
  server.listen(port,()=>logger.log('[Dashboard] Listening on port '+port));
  return server;
}
module.exports={startDashboard};