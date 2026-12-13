'use strict';
const isVpnIP=ip=>typeof ip==='string'&&/^26(?:\.\d{1,3}){3}$/.test(ip)&&ip.split('.').every(x=>+x<=255)&&ip!=='26.255.255.255'&&ip!=='26.0.0.0';
function findAdapter(interfaces){
 for(const [name,entries] of Object.entries(interfaces||{})){
  if(!/radmin|famatech/i.test(name))continue;
  for(const i of entries||[])if((i.family==='IPv4'||i.family===4)&&!i.internal&&isVpnIP(i.address))return {name,address:i.address,netmask:i.netmask};
 }return null;
}
function cleanSignal(data,ip){
 if(!data||typeof data!=='object'||!isVpnIP(ip))return null;
 const candidateOK=s=>{const p=String(s||'').trim().replace(/^a=/,'').split(/\s+/);return /^candidate:/.test(p[0])&&p[4]===ip&&p[6]==='typ'&&p[7]==='host'};
 if(data.type==='candidate')return data.candidate&&candidateOK(data.candidate.candidate)?data:null;
 if(!['offer','answer'].includes(data.type)||data.sdp?.type!==data.type||typeof data.sdp.sdp!=='string')return null;
 const sdp=data.sdp.sdp.split(/\r?\n/).filter(line=>!line.startsWith('a=candidate:')||candidateOK(line)).join('\r\n');
 return {...data,sdp:{type:data.type,sdp}};
}
const validCode=c=>typeof c==='string'&&/^BLOOP(?:-[A-Z0-9]{4}){2,4}$/.test(c);
function parsePresence(buffer,remote,own){
 if(!isVpnIP(remote)||remote===own.address||buffer.length>1024)return null;
 let p;try{p=JSON.parse(buffer.toString('utf8'))}catch{return null}
 if(p?.type!=='bloop-radmin'||p.version!==2||!validCode(p.friendCode)||p.friendCode===own.friendCode||typeof p.nickname!=='string'||!p.nickname.trim())return null;
 return {ip:remote,friendCode:p.friendCode,nickname:p.nickname.trim().slice(0,32),lastSeen:Date.now()};
}
module.exports={isVpnIP,findAdapter,cleanSignal,parsePresence,validCode};
