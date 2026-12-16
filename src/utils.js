function parseHexColor(value){if(typeof value!=='string'||!/^#?[0-9a-fA-F]{6}$/.test(value))return null;return Number.parseInt(value.replace(/^#/,'').toUpperCase(),16);}
function pickWinners(entries,count,random=Math.random){const pool=[...new Set(entries)];const limit=Math.max(0,Math.min(Number.isInteger(count)?count:0,pool.length));for(let i=pool.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}return pool.slice(0,limit);}
function formatTicketNumber(value){return String(value).replace(/[0-9]/g,d=>String.fromCodePoint(0x1D7EC+Number(d)));}
function safeChannelName(input){const value=String(input||'').toLowerCase().replace(/[^a-z0-9-]/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'').slice(0,24);return value||'member';}
module.exports={parseHexColor,pickWinners,safeChannelName,formatTicketNumber};
