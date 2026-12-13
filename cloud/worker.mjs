const CODE=/^BLOOP(?:-[A-Z0-9]{4}){4}$/;
const USER=/^[a-z0-9_]{3,24}$/;
const TOKEN=/^[a-f0-9]{64}$/;
const DAY=86400000;
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'GET, POST, OPTIONS'}});
const fail=(error,status=400)=>json({error},status);
const normalize=v=>String(v||'').trim().toLowerCase().replace(/^@/,'');
const publicUser=u=>({code:u.code,username:u.username,display:u.display,online:Date.now()-u.last_seen<90000});
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
function newCode(){const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';return 'BLOOP-'+Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>chars[b&31]).join('').match(/.{4}/g).join('-')}
const pair=(a,b)=>[a,b].sort();
export default {
 async fetch(req,env){
  try{
   if(req.method==='OPTIONS')return json({});
   const path=new URL(req.url).pathname,db=env.DB,now=Date.now();
   const q=(sql,...args)=>db.prepare(sql).bind(...args);
   if(path==='/health'&&req.method==='GET'){await q('SELECT 1').first();return json({ok:true,protocol:1})}
   if(req.method!=='POST')return fail('Метод недоступен',405);
   const len=Number(req.headers.get('Content-Length')||0);if(len>100000)return fail('Запрос слишком большой',413);
   const raw=await req.text();if(raw.length>100000)return fail('Запрос слишком большой',413);
   let body;try{body=JSON.parse(raw)}catch{return fail('Некорректный JSON')}
   if(!body||typeof body!=='object')return fail('Некорректный запрос');
   if(path==='/register'){
    const username=normalize(body.username),token=String(body.token||''),display=String(body.display||username).trim().slice(0,32)||username;
    if(!USER.test(username)||!TOKEN.test(token))return fail('Юзернейм: 3–24 латинских символа, цифры или подчёркивание');
    const hash=await sha(token),existing=await q('SELECT * FROM users WHERE username=?',username).first();
    if(existing){if(existing.secret_hash===hash)return json({user:publicUser(existing)});return fail('Этот юзернейм уже занят',409)}
    const bucket=await sha(String(req.headers.get('CF-Connecting-IP')||'local')+'|'+Math.floor(now/DAY));
    const rate=await q('INSERT INTO registration_rate(bucket,n) VALUES(?,1) ON CONFLICT(bucket) DO UPDATE SET n=n+1 RETURNING n',bucket).first();
    if(rate.n>12)return fail('Слишком много регистраций за сутки',429);
    const code=newCode();
    try{await q('INSERT INTO users(code,username,display,secret_hash,last_seen) VALUES(?,?,?,?,?)',code,username,display,hash,now).run()}
    catch{return fail('Юзернейм занят или регистрация не завершена',409)}
    return json({user:{code,username,display,online:true}},201);
   }
   const auth=req.headers.get('Authorization')||'',token=auth.startsWith('Bearer ')?auth.slice(7):'';
   if(!TOKEN.test(token))return fail('Требуется вход',401);
   const user=await q('SELECT * FROM users WHERE secret_hash=?',await sha(token)).first();
   if(!user)return fail('Сессия не найдена',401);
   if(path==='/me')return json({user:publicUser(user)});
   if(path==='/profile'){
    const display=String(body.display||'').trim().slice(0,32);if(!display)return fail('Введите имя');
    await q('UPDATE users SET display=? WHERE code=?',display,user.code).run();return json({ok:true});
   }
   if(path==='/search'){
    const term=normalize(body.username);if(!USER.test(term))return fail('Введите полный @юзернейм');
    const found=await q('SELECT code,username,display,last_seen FROM users WHERE username=?',term).first();
    if(!found)return json({user:null});
    const [a,b]=pair(user.code,found.code);const rel=await q('SELECT state,requested_by FROM friendships WHERE a=? AND b=?',a,b).first();
    return json({user:publicUser(found),relationship:found.code===user.code?'self':rel?.state==='accepted'?'friend':rel?.state==='pending'?(rel.requested_by===user.code?'sent':'incoming'):'none'});
   }
   if(path==='/friend/request'||path==='/friend/respond'||path==='/friend/remove'){
    const target=String(body.code||'');if(!CODE.test(target)||target===user.code)return fail('Некорректный пользователь');
    if(!await q('SELECT code FROM users WHERE code=?',target).first())return fail('Пользователь не найден',404);
    const [a,b]=pair(user.code,target);
    if(path==='/friend/remove'){await q('DELETE FROM friendships WHERE a=? AND b=?',a,b).run();return json({ok:true})}
    if(path==='/friend/request'){
     const count=await q('SELECT COUNT(*) AS n FROM friendships WHERE requested_by=? AND state=?',user.code,'pending').first();if(count.n>=50)return fail('Слишком много ожидающих запросов',429);
     await q("INSERT INTO friendships(a,b,requested_by,state,updated) VALUES(?,?,?,'pending',?) ON CONFLICT(a,b) DO NOTHING",a,b,user.code,now).run();
     const relation=await q('SELECT state,requested_by FROM friendships WHERE a=? AND b=?',a,b).first();
     return json({state:relation.state,requestedBy:relation.requested_by});
    }
    if(!['accept','decline'].includes(body.action))return fail('Некорректное действие');
    const r=await q("UPDATE friendships SET state=?,updated=? WHERE a=? AND b=? AND state='pending' AND requested_by=?",body.action==='accept'?'accepted':'declined',now,a,b,target).run();
    return r.meta.changes?json({ok:true}):fail('Запрос уже обработан',409);
   }
   if(path==='/sync'){
    if(now-user.last_seen>45000)await q('UPDATE users SET last_seen=? WHERE code=?',now,user.code).run();
    const relations=(await q("SELECT u.code,u.username,u.display,u.last_seen,f.state,f.requested_by FROM friendships f JOIN users u ON u.code=CASE WHEN f.a=? THEN f.b ELSE f.a END WHERE (f.a=? OR f.b=?) AND f.state IN ('pending','accepted') LIMIT 300",user.code,user.code,user.code).all()).results;
    const inbox=(await q('SELECT id,sender,kind,body,created FROM inbox WHERE recipient=? AND expires>? ORDER BY created,id LIMIT 100',user.code,now).all()).results;
    return json({friends:relations.filter(r=>r.state==='accepted').map(publicUser),incoming:relations.filter(r=>r.state==='pending'&&r.requested_by!==user.code).map(publicUser),outgoing:relations.filter(r=>r.state==='pending'&&r.requested_by===user.code).map(publicUser),inbox:inbox.map(r=>({...r,body:JSON.parse(r.body)}))});
   }
   if(path==='/ack'){
    const ids=Array.isArray(body.ids)?[...new Set(body.ids)].filter(x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x)).slice(0,100):[];
    if(ids.length)await q('DELETE FROM inbox WHERE recipient=? AND id IN ('+ids.map(()=>'?').join(',')+')',user.code,...ids).run();return json({ok:true});
   }
   if(path==='/send'){
    const target=String(body.to||''),kind=String(body.kind||''),data=body.data;
    if(!CODE.test(target)||target===user.code||!['signal','callback'].includes(kind)||!data||typeof data!=='object')return fail('Некорректные данные');
    const [a,b]=pair(user.code,target);
    if(!await q("SELECT 1 FROM friendships WHERE a=? AND b=? AND state='accepted'",a,b).first())return fail('Сначала добавьте пользователя в друзья',403);
    let payload;
    if(kind==='signal'){
     if(!['offer','answer','candidate'].includes(data.type))return fail('Некорректный сигнал');
     if(data.type==='candidate'){if(!data.candidate||typeof data.candidate.candidate!=='string')return fail('Некорректный ICE');payload={type:data.type,candidate:data.candidate,from:user.code}}
     else{if(!data.sdp||data.sdp.type!==data.type||typeof data.sdp.sdp!=='string')return fail('Некорректный SDP');payload={type:data.type,sdp:data.sdp,isVideoCall:!!data.isVideoCall,isRenegotiation:!!data.isRenegotiation,from:user.code,groupId:typeof data.groupId==='string'?data.groupId.slice(0,100):undefined,groupName:typeof data.groupName==='string'?data.groupName.slice(0,64):undefined}}
    }else payload={at:now};
    const encoded=JSON.stringify(payload);if(encoded.length>65000)return fail('Слишком большой пакет',413);
    const count=await q('SELECT COUNT(*) AS n FROM inbox WHERE sender=? AND recipient=? AND expires>?',user.code,target,now).first();if(count.n>=100)return fail('Очередь переполнена',429);
    await q('INSERT INTO inbox(id,sender,recipient,kind,body,created,expires) VALUES(?,?,?,?,?,?,?)',crypto.randomUUID(),user.code,target,kind,encoded,now,now+(kind==='signal'?90000:7*DAY)).run();return json({ok:true});
   }
   return fail('Не найдено',404);
  }catch(e){console.error('Bloop API:',e.message);return fail('Сервис временно недоступен',503)}
 },
 async scheduled(event,env){await env.DB.prepare('DELETE FROM inbox WHERE expires<=?').bind(Date.now()).run()}
};
