// Neon Drop 3D cooperative room server. Run with: node server.cjs
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const rooms = new Map();
const PORT = Number(process.env.PORT) || 3000;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const num = (n, fallback = 0) => Number.isFinite(n) ? n : fallback;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const point = o => ({x:clamp(num(o.x),-92,92), z:clamp(num(o.z),-92,92)});
const specs = [[30,25,.32,.97],[16,37,.7,.88],[48,19,.19,.995],[12,50,1.1,.91],[34,30,.48,.95],[40,35,.65,.99],[26,45,.6,.93],[42,42,.8,.993],[50,85,.45,.96]];
const pick = (o, keys) => Object.fromEntries(keys.map(k=>[k,o[k]]));
function worldFrom(seed={}) {
  const list = (v,max) => Array.isArray(v) ? v.filter(o=>o&&typeof o==='object').slice(0,max) : [];
  return {
    bots:list(seed.bots,32).map(o=>({...point(o),h:75,col:clamp(Math.floor(num(o.col)),0,10),a:num(o.a),timer:1+Math.random()*2})),
    pickups:list(seed.pickups,120).map(o=>({...point(o),m:clamp(Math.floor(num(o.m)),0,3),gone:false})),
    chests:list(seed.chests,32).map(o=>({...point(o),loot:clamp(Math.floor(num(o.loot)),0,2),open:false})),
    obstacles:list(seed.obstacles,200).map(o=>({...point(o),r:clamp(num(o.r,1),.4,4)})),
    boss:seed.boss ? {...point(seed.boss),h:380,max:380,a:Math.PI,timer:0} : null,
    builds:[], events:[], eventId:0
  };
}
function createRoom(seed) {
  let code; do { code=crypto.randomBytes(3).toString('hex').toUpperCase().slice(0,5); } while(rooms.has(code));
  const room={code,world:worldFrom(seed),players:new Map(),created:Date.now(),time:0,zone:90,ended:false,emptySince:0};
  rooms.set(code,room);return room;
}
function addPlayer(room, look={}) {
  const used=new Set([...room.players.values()].map(p=>p.number));let number=1;while(used.has(number))number++;
  const a=number*2.39996, r=number===1?0:Math.min(5,room.zone*.35);
  const p={id:crypto.randomUUID(),number,x:Math.sin(a)*r,z:Math.cos(a)*r,y:0,a:0,skin:clamp(Math.floor(num(look.skin)),0,10),pack:clamp(Math.floor(num(look.pack)),0,2),crouch:0,moving:false,emote:-1,emoteUntil:0,h:100,bag:[12,6,4,2],heals:2,healTime:0,owned:[0,1,2,3,4,5],score:0,alive:true,last:Date.now(),cool:0,stream:null};
  room.players.set(p.id,p);room.emptySince=0;return p;
}
function event(room, data) {const w=room.world;w.events.push({...data,id:++w.eventId,at:room.time});}
function blocked(w,x,z) {return w.obstacles.some(o=>Math.hypot(o.x-x,o.z-z)<o.r)||w.builds.some(o=>Math.hypot(o.x-x,o.z-z)<1.45);}
function action(room,p,a) {
  if(!a||!p.alive||room.ended)return;
  const w=room.world;
  if(a.type==='build') {
    const m=clamp(Math.floor(num(a.m)),0,3);if(p.bag[m]<2||w.builds.length>=300)return;
    const x=p.x+Math.sin(p.a)*3,z=p.z+Math.cos(p.a)*3;
    if(Math.hypot(x,z)>92||blocked(w,x,z))return;
    w.builds.push({x,z,m,a:p.a});p.bag[m]-=2;
  } else if(a.type==='heal') {
    if(p.heals>0&&p.h<100&&p.healTime<=0){p.heals--;p.healTime=3;}
  } else if(a.type==='tag') {
    const t=Math.floor(num(a.tool,-1));if(!p.owned.includes(t)||!specs[t]||p.cool>0)return;
    const [range,power,delay,threshold]=specs[t];p.cool=delay;
    const yaw=num(a.yaw,p.a),pitch=clamp(num(a.pitch),-.9,.8),aim=[Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)];
    let best=null,bd=range;
    for(const b of [...w.bots,...(w.boss&&w.boss.h>0?[w.boss]:[])]) {
      const v=[b.x-p.x,-p.y,b.z-p.z],d=Math.hypot(...v)||.001;
      if(d<bd&&(v[0]*aim[0]+v[1]*aim[1]+v[2]*aim[2])/d>threshold){best=b;bd=d;}
    }
    event(room,{type:'tag',from:p.number,x:p.x,y:p.y+1.4,z:p.z,yaw,pitch,tool:t});
    if(best){const targets=[best];if([3,4,8].includes(t)){const radius=t===8?6:t===3?4:2.5;for(const b of w.bots)if(b!==best&&dist(b,best)<radius)targets.push(b);}
      for(const b of targets){b.h-=b===best?power:power*.55;if(b.h<=0){p.score++;p.bag[0]+=3;if(b===w.boss){if(!p.owned.includes(8))p.owned.push(8);p.heals+=3;event(room,{type:'boss',from:p.number});}}}
    }
  }
}
function tick(room,dt) {
  if(room.ended)return;
  const w=room.world;room.time+=dt;room.zone=Math.max(12,90-Math.max(0,room.time-20)*.65);
  const live=[...room.players.values()].filter(p=>p.alive);
  for(const p of live){
    p.cool=Math.max(0,p.cool-dt);if(p.healTime>0){const n=Math.min(dt,p.healTime);p.h=Math.min(100,p.h+n*16);p.healTime-=n;}
    if(Math.hypot(p.x,p.z)>room.zone)p.h-=12*dt;
    for(const o of w.pickups)if(!o.gone&&dist(o,p)<1.7){o.gone=true;p.bag[o.m]+=4;}
    for(const c of w.chests)if(!c.open&&dist(c,p)<1.65){c.open=true;p.heals+=2;if(c.loot<2){const t=6+c.loot;if(!p.owned.includes(t))p.owned.push(t);}else p.h=Math.min(100,p.h+25);}
    if(p.h<=0)p.alive=false;
  }
  for(const b of w.bots){
    const targets=live.filter(p=>p.alive).sort((a,c)=>dist(a,b)-dist(c,b));if(!targets.length)break;
    const p=targets[0],d=dist(b,p);b.timer-=dt;
    if(Math.hypot(b.x,b.z)>room.zone-4)b.a=Math.atan2(-b.x,-b.z);
    else if(b.timer<=0){b.a=d<22?Math.atan2(p.x-b.x,p.z-b.z):Math.random()*Math.PI*2;b.timer=1+Math.random()*2;if(d<18&&Math.random()<.55)p.h-=4;}
    const x=b.x+Math.sin(b.a)*2.4*dt,z=b.z+Math.cos(b.a)*2.4*dt;if(!blocked(w,x,z)){b.x=x;b.z=z;}else b.a+=2;
    if(Math.hypot(b.x,b.z)>room.zone)b.h-=10*dt;
  }
  w.bots=w.bots.filter(b=>b.h>0);
  if(w.boss&&w.boss.h>0&&live.length){const b=w.boss,p=live.slice().sort((a,c)=>dist(a,b)-dist(c,b))[0],d=dist(b,p)||1;b.a=Math.atan2(p.x-b.x,p.z-b.z);b.timer-=dt;
    if(d<26&&d>5){const x=b.x+(p.x-b.x)/d*dt*1.4,z=b.z+(p.z-b.z)/d*dt*1.4;if(!blocked(w,x,z)){b.x=x;b.z=z;}}
    if(d<18&&b.timer<=0){p.h-=5;b.timer=1.5;}
  }
  for(const p of live)if(p.h<=0)p.alive=false;
  for(const p of room.players.values())if(p.emoteUntil<Date.now())p.emote=-1;
  w.events=w.events.filter(e=>room.time-e.at<1.2);
  if(!w.bots.length||![...room.players.values()].some(p=>p.alive))room.ended=true;
}
function snapshot(room) {
  const w=room.world;
  return {time:room.time,zone:room.zone,ended:room.ended,world:{
    bots:w.bots.map(b=>pick(b,['x','z','h','col','a'])),pickups:w.pickups,chests:w.chests,builds:w.builds,boss:w.boss,events:w.events
  },players:[...room.players.values()].map(p=>pick(p,['number','x','z','y','a','skin','pack','crouch','moving','emote','h','bag','heals','healTime','owned','score','alive']))};
}
function reply(res,status,data){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
function body(req){return new Promise((resolve,reject)=>{let s='';req.on('data',c=>{s+=c;if(s.length>150000){reject(Error('Too large'));req.destroy();}});req.on('end',()=>{try{resolve(JSON.parse(s||'{}'));}catch{reject(Error('Invalid JSON'));}});req.on('error',reject);});}
function remove(room,p){if(p.stream){p.stream.end();p.stream=null;}room.players.delete(p.id);if(!room.players.size)room.emptySince=Date.now();}
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    if(req.method==='GET'&&url.pathname==='/api/status')return reply(res,200,{ok:true});
    if(req.method==='GET'&&url.pathname==='/api/events'){
      const room=rooms.get(url.searchParams.get('room')),p=room?.players.get(url.searchParams.get('id'));
      if(!p)return reply(res,404,{error:'Room session ended'});
      if(p.stream)p.stream.end();p.stream=res;p.last=Date.now();
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive','X-Accel-Buffering':'no'});res.write('data: '+JSON.stringify(snapshot(room))+'\n\n');
      req.on('close',()=>{if(p.stream===res)p.stream=null;});return;
    }
    if(req.method==='POST'&&url.pathname.startsWith('/api/')){
      const data=await body(req);
      if(url.pathname==='/api/create'){
        if(rooms.size>=100)return reply(res,503,{error:'Server is full'});
        const room=createRoom(data.world),p=addPlayer(room,data.look);return reply(res,200,{room:room.code,id:p.id,number:p.number,snapshot:snapshot(room)});
      }
      const room=rooms.get(String(data.room||'').toUpperCase()),p=room?.players.get(data.id);
      if(url.pathname==='/api/join'){
        if(!room||room.ended)return reply(res,404,{error:'Room not found or match ended'});
        if(room.players.size>=8)return reply(res,409,{error:'Room is full'});
        const q=addPlayer(room,data.look);return reply(res,200,{room:room.code,id:q.id,number:q.number,snapshot:snapshot(room)});
      }
      if(!room||!p)return reply(res,404,{error:'Room session ended'});
      if(url.pathname==='/api/leave'){remove(room,p);return reply(res,200,{ok:true});}
      if(url.pathname==='/api/input'){
        p.last=Date.now();const v=data.pose||{};
        if(p.alive&&!room.ended){p.x=clamp(num(v.x,p.x),-92,92);p.z=clamp(num(v.z,p.z),-92,92);p.y=clamp(num(v.y),0,40);p.a=num(v.a,p.a);p.crouch=clamp(num(v.crouch),0,1);p.moving=!!v.moving;p.emote=clamp(Math.floor(num(v.emote,-1)),-1,11);if(p.emote>=0)p.emoteUntil=Date.now()+500;
          for(const a of (Array.isArray(data.actions)?data.actions:[]).slice(0,20))action(room,p,a);
        }
        return reply(res,200,{ok:true});
      }
      return reply(res,404,{error:'Unknown request'});
    }
    if(req.method==='GET'&&(url.pathname==='/'||url.pathname==='/index.html')){
      const file=path.join(__dirname,'index.html');return fs.readFile(file,(err,buf)=>{if(err){res.writeHead(500);res.end('Game file missing');}else{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(buf);}});
    }
    res.writeHead(404);res.end('Not found');
  }catch{if(!res.headersSent)reply(res,400,{error:'Invalid request'});else res.end();}
});
setInterval(()=>{
  const now=Date.now();
  for(const [code,room] of rooms){
    for(const p of room.players.values())if(now-p.last>20000)remove(room,p);
    if(!room.players.size){if(!room.emptySince)room.emptySince=now;if(now-room.emptySince>15000)rooms.delete(code);continue;}
    tick(room,.05);
  }
},50).unref();
setInterval(()=>{
  for(const room of rooms.values()){
    const streams=[...room.players.values()].map(p=>p.stream).filter(Boolean);if(!streams.length)continue;
    const msg='data: '+JSON.stringify(snapshot(room))+'\n\n';for(const s of streams)if(!s.destroyed)s.write(msg);
  }
},100).unref();
server.listen(PORT,'0.0.0.0',()=>console.log(`Neon Drop multiplayer listening on http://localhost:${PORT}`));
