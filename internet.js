/* Public PeerServer rendezvous; only WebRTC signaling is forwarded. */
(function(root){
'use strict';
const parseCode=v=>{const c=String(v||'').trim().split('#').pop().toUpperCase();return /^BLOOP(?:-[A-Z0-9]{4}){2,4}$/.test(c)?c:null};
const routeFor=v=>{const c=parseCode(v);return c?'net-'+c:null};
const codeFor=v=>typeof v==='string'&&v.startsWith('net-')?parseCode(v.slice(4)):null;
const peerId=c=>'bloop-v1-'+c.toLowerCase();
const fromId=id=>typeof id==='string'&&id.startsWith('bloop-v1-')?parseCode(id.slice(9)):null;
let ws=null,own=null,token=null,enabled=true,ready=false,status='idle',retry=null,beat=null,delay=1000,handlers={},waiters=[];
function state(s){status=s;handlers.state?.(s)}
function settle(ok){const a=waiters;waiters=[];a.forEach(fn=>fn(ok))}
function stop(){clearInterval(beat);beat=null;const old=ws;ws=null;ready=false;if(old){old.onmessage=old.onopen=old.onclose=old.onerror=null;try{old.close()}catch{}}settle(false)}
function schedule(){if(!enabled||!own||retry)return;retry=setTimeout(()=>{retry=null;open()},delay);delay=Math.min(delay*2,30000)}
function open(){
 if(!enabled||!own||ws)return;
 state('connecting');let sock;
 try{sock=new WebSocket('wss://0.peerjs.com/peerjs?key=peerjs&id='+encodeURIComponent(peerId(own))+'&token='+encodeURIComponent(token)+'&version=1.5.5')}catch{state('offline');schedule();return}
 ws=sock;
 const timeout=setTimeout(()=>{if(ws===sock&&!ready){stop();state('offline');schedule()}},12000);
 sock.onopen=()=>{if(ws!==sock)return;beat=setInterval(()=>{if(sock.readyState===1)sock.send(JSON.stringify({type:'HEARTBEAT'}))},5000)};
 sock.onmessage=e=>{
  if(ws!==sock)return;let m;try{m=JSON.parse(e.data)}catch{return}
  if(m.type==='OPEN'){clearTimeout(timeout);ready=true;delay=1000;state('ready');settle(true);return}
  if(['ERROR','ID-TAKEN','INVALID-KEY'].includes(m.type)){clearTimeout(timeout);stop();state(m.type==='ID-TAKEN'?'collision':'offline');schedule();return}
  if(m.type==='EXPIRE'||m.type==='LEAVE'){const c=fromId(m.src)||fromId(m.dst);if(c&&c!==own)handlers.unavailable?.(routeFor(c));return}
  const c=fromId(m.src),type=String(m.type||'').toLowerCase(),d=m.payload?.bloop;
  if(!c||c===own||!['offer','answer','candidate'].includes(type)||!d||d.type!==type)return;
  if(type==='candidate'?!d.candidate:!d.sdp)return;
  handlers.signal?.({ip:routeFor(c),msg:JSON.stringify({...d,from:c})});
 };
 sock.onerror=()=>{};sock.onclose=()=>{clearTimeout(timeout);if(ws!==sock)return;stop();state('offline');schedule()};
}
function start(code,callbacks={}){handlers={...handlers,...callbacks};const c=parseCode(code);if(!c)return;if(c!==own){stop();clearTimeout(retry);retry=null;own=c;token=crypto.randomUUID().replaceAll('-','')}if(enabled)open();else state('disabled')}
function waitReady(){if(ready)return Promise.resolve(true);if(!enabled||!own)return Promise.resolve(false);open();return new Promise(resolve=>{let done=false;const fn=ok=>{if(done)return;done=true;clearTimeout(t);resolve(ok)};const t=setTimeout(()=>{waiters=waiters.filter(x=>x!==fn);fn(false)},13000);waiters.push(fn)})}
function send(route,d){const c=codeFor(route);if(!ready||!c||c===own||!d||!['offer','answer','candidate'].includes(d.type))return false;
 const clean={...d};delete clean.initiatorAvatar;delete clean.initiatorName;
 const payload={type:'data',connectionId:'bloop-'+[own,c].sort().join('-'),bloop:clean};
 if(d.sdp)payload.sdp=d.sdp;if(d.candidate)payload.candidate=d.candidate;
 try{ws.send(JSON.stringify({type:d.type.toUpperCase(),dst:peerId(c),payload}));return true}catch{return false}
}
function setEnabled(v){enabled=!!v;if(!enabled){clearTimeout(retry);retry=null;stop();state('disabled')}else if(own)open()}
const api={parseCode,routeFor,codeFor,start,waitReady,send,setEnabled,get status(){return status},get enabled(){return enabled}};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BloopInternet=api;
})(typeof window!=='undefined'?window:globalThis);
