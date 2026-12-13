window.onerror = function(message, source, lineno, colno, error) {
  console.error('JS ERROR:', message, 'at', source, ':', lineno, error);
  if (typeof showToast === 'function') showToast('Ошибка: ' + message);
  return false;
};

// НАСТОЯЩЕЕ ШИФРОВАНИЕ (AES-GCM + PBKDF2)
const E2EE = {
  getKey: async (password) => {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), { name: 'PBKDF2' }, false, ['deriveBits', 'deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: enc.encode('bloop-salt-v1'), iterations: 100000, hash: 'SHA-256' }, keyMaterial, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  },
  encrypt: async (text, key) => {
    try {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const enc = new TextEncoder();
      const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
      const buf = new Uint8Array(iv.length + ciphertext.byteLength);
      buf.set(iv, 0);
      buf.set(new Uint8Array(ciphertext), iv.length);
      return btoa(String.fromCharCode(...buf));
    } catch (e) { return text; }
  },
  decrypt: async (hash, key) => {
    try {
      const buf = new Uint8Array(atob(hash).split('').map(c => c.charCodeAt(0)));
      const iv = buf.slice(0, 12);
      const ciphertext = buf.slice(12);
      const dec = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
      return new TextDecoder().decode(dec);
    } catch (e) {
      try { return decodeURIComponent(escape(atob(hash))); } catch (err) { return hash; }
    }
  }
};

const defaultAvatar = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%238ca2b3'><path d='M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z'/></svg>";
const defaultBanner = "linear-gradient(135deg, #1f3040, #17212b)";
const CHUNK_SIZE = 16 * 1024;

let appState = {
  user: { nickname: '', desc: '', avatar: defaultAvatar, banner: '', friendCode: '', isRegistered: false },
  contacts: [],
  incomingRequests: [],
  activeContactId: null,
  activeTab: 'contacts'
};

const peers = new Map();
const nearbyUsers = new Map();

const pendingPeerActions = new Map();
let groupCall = null;

// Все пользовательские сессии формируются из контактов. Отдельных комнат подключения нет.

let callTimerInterval = null,ringTimer=null;
let callSeconds = 0;
let cropperInstance = null;
let currentAvatarTarget = '';
let cropType = 'avatar';
let localStream = null;
let screenStream = null;
let isMuted = false;
let isInCall = false;
let cameraStream = null;
let incomingOfferData = null;
let callTitle = 'Звонок';

let callSettings = { masterVolume: 1.0, mutedPeers: new Set() };
let callChatMessages = [];
let userBinds = { muteMic: null };
let isCapturingBind = false;
let capturingBindName = null;
let captureCodes = [];
let keysDown = new Set();
let contextMenuTarget = null;
let messageMenuTarget = null;
let incomingFriendQueue = [];
let editingMsgId = null;

let typingTimeout = null;
let lastTypingTime = 0;

let confirmResolve = null;
let promptResolve = null;

function generateFriendCode() {
  const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',bytes=crypto.getRandomValues(new Uint8Array(16));
  return 'BLOOP-'+Array.from(bytes,b=>alphabet[b&31]).join('').match(/.{4}/g).join('-');
}
function safeParse(str) { try { return JSON.parse(str); } catch (e) { return null; } }
function $(id) { return document.getElementById(id); }
function ipToNum(ip) { return String(ip).split('.').reduce((a, b) => a * 256 + (+b || 0), 0); }
function genMsgId() { return Date.now() + '_' + Math.random().toString(36).substring(2, 9); }

function getPeerByFriendCode(fc) {
  const c = appState.contacts.find(x => x.type === 'peer' && x.friendCode === fc);
  if (c && c.ip) return peers.get(c.ip);
  return null;
}

/* ============================================================
   КАСТОМНЫЕ ДИАЛОГИ
   ============================================================ */
function showCustomConfirm(text, title = 'ПОДТВЕРЖДЕНИЕ') {
  return new Promise((resolve) => {
    confirmResolve = resolve;
    $('confirm-title').textContent = title;
    $('confirm-text').textContent = text;
    openModal('custom-confirm-modal');
  });
}

function showCustomPrompt(text, defaultValue = '', title = 'ВВОД') {
  return new Promise((resolve) => {
    promptResolve = resolve;
    $('prompt-title').textContent = title;
    $('prompt-input').value = defaultValue;
    openModal('custom-prompt-modal');
    setTimeout(() => $('prompt-input').focus(), 100);
  });
}

/* ============================================================
   ИНИЦИАЛИЗАЦИЯ
   ============================================================ */
document.addEventListener('DOMContentLoaded', async () => {
  ['stage-1','stage-2','stage-3'].forEach(id => $(id)?.classList.remove('active'));
  loadStateFromStorage();
  loadBinds();
  setupEventListeners();
  setupMiniCallDrag();
  setupGlobalKeyHandlers();
  setupContextMenuHandlers();
  renderActiveTab();
  setupNetworkListeners();
  refreshNetworkPanel();
  publishDiscoveryProfile();
  setInterval(publishDiscoveryProfile, 5000);
  setInterval(()=>{if(appState.user.isRegistered){reconnectKnownFriends();flushAllOutbox();for(const p of peers.values())flushCallbacks(p);}},18000);

  if (window.api?.getLocalIP) {
    try {
      const myIP = await window.api.getLocalIP();
      if ($('my-ip-display')) $('my-ip-display').textContent = myIP;
    } catch (e) {}
  }

  const isReg = appState.user?.isRegistered;

  if (isReg) {
    $('stage-1').classList.add('passed');
    $('stage-2').classList.add('passed');
    $('stage-3').classList.add('active');
    updateProfileUI();
    const last = appState.contacts.find(c=>c.id===appState.activeContactId && c.type!=='ai'); if(last) switchChat(last.id);
  } else {
    $('stage-1').classList.add('passed'); $('stage-2').classList.add('active');
    $('reg-avatar-preview').innerHTML = `<img src="${defaultAvatar}">`;
    $('main-player-avatar').innerHTML = `<img src="${defaultAvatar}">`;
  }

  BloopIntro.play({ registered: !!isReg });
});

/* ============================================================
   ПРОФИЛЬ
   ============================================================ */
function broadcastProfile() {
  peers.forEach(peer => {
    if (!peer.dataChannel || peer.dataChannel.readyState !== 'open') return;
    sendOverChannel(peer, {
      type: 'profile_update',
      nickname: appState.user.nickname,
      avatar: appState.user.avatar,
      banner: appState.user.banner,
      desc: appState.user.desc,
      friendCode: appState.user.friendCode
    });
  });
}

function handleProfileUpdate(peer, data) {
  peer.friendCode = data.friendCode || peer.friendCode;
  peer.friendName = data.nickname || peer.friendName;
  peer.friendAvatar = data.avatar || peer.friendAvatar;

  const contact = appState.contacts.find(c => c.type === 'peer' && c.friendCode === data.friendCode);
  if (contact) {
    contact.name = data.nickname || contact.name;
    contact.ip=peer.ip;contact.lanIP=peer.ip;
    contact.avatar = data.avatar || contact.avatar;
    contact.banner = data.banner || contact.banner;
    contact.desc = data.desc || contact.desc;
  }

  const req = appState.incomingRequests.find(r => r.friendCode === data.friendCode);
  if (req) {
    req.nickname = data.nickname || req.nickname;
    req.avatar = data.avatar || req.avatar;
    renderFriendRequests();
  }
  saveStateToStorage();
  renderActiveTab();
  if(contact)for(const g of appState.contacts.filter(x=>x.type==='group'&&x.ownerCode===appState.user.friendCode&&x.members.includes(contact.friendCode)))sendOverChannel(peer,groupAnnouncement(g));
  flushPeerOutbox(peer);flushCallbacks(peer);
  if (isInCall) renderCallParticipants();
  if (contact && contact.id === appState.activeContactId) {
    $('chat-with-name').textContent = contact.name;
  }
}

/* ============================================================
   WS И СЕТЬ
   ============================================================ */
async function publishDiscoveryProfile() {
  if (!window.api?.setDiscoveryProfile || !appState.user?.isRegistered || !appState.user.friendCode) return;
  try { await window.api.setDiscoveryProfile({nickname:appState.user.nickname,friendCode:appState.user.friendCode,knownIPs:appState.contacts.filter(c=>c.type==='peer').map(c=>c.lanIP||c.ip).filter(Boolean)}); } catch (_) {}
}

let radminState={connected:false,ready:false,address:''};
const connectionAttempts=new Map();
function renderRadminStatus(s){
 if(s)radminState=s;
 const label=!radminState.connected?'Подключи Radmin VPN':!radminState.ready?'Сеть недоступна':'Radmin подключён';
 $('internet-label').textContent=label;$('internet-dot').dataset.state=radminState.ready?'ready':'offline';
 $('network-state-label').textContent=label;$('network-local-address').textContent=radminState.address||'—';
 const count=nearbyUsers.size;
 $('radmin-directory-status').textContent=!radminState.ready?'Подключись к общей закрытой сети Radmin VPN.':count?'В сети: '+count+' · выбирай собеседника':'Ожидаем участников. У друзей должен быть создан профиль и запущен Bloop.';
 $('radmin-empty-note').textContent=!radminState.ready?'Подключись к общей закрытой сети Radmin VPN.':count?'Выбери собеседника слева или создай группу.':'Ожидаем друзей в общей сети.';
}
function renderNearbyUsers(){
 const list=$('nearby-users-list');if(!list)return;
 const q=String($('nearby-search')?.value||'').trim().toLocaleLowerCase().replace(/^@/,'');list.textContent='';renderRadminStatus();
 const users=[...nearbyUsers.values()].filter(u=>u.nickname.toLocaleLowerCase().includes(q)).sort((a,b)=>a.nickname.localeCompare(b.nickname));
 if(!users.length){const p=document.createElement('p');p.className='setting-explain';p.textContent=q?'Совпадений нет':radminState.ready?'Пока никого нет':'Нет подключения';list.append(p);return}
 for(const u of users){
  const row=document.createElement('div');row.className='radmin-person';
  const c=appState.contacts.find(x=>x.type==='peer'&&x.friendCode===u.friendCode),img=document.createElement('img');img.src=c?.avatar||defaultAvatar;img.className='avatar-ai';img.onerror=()=>img.src=defaultAvatar;
  const info=document.createElement('div'),name=document.createElement('strong'),small=document.createElement('small');name.textContent=u.nickname;small.textContent='В сети';info.append(name,small);
  const btn=document.createElement('button');btn.className='brutal-btn';btn.textContent='Открыть чат';btn.onclick=()=>{const contact=rememberRadminUser(u);contact.hiddenFromList=false;saveStateToStorage();closeModal('find-user-modal');appState.activeTab='contacts';switchChat(contact.id)};
  row.append(img,info,btn);list.append(row);
 }
}
function rememberRadminUser(u){
 let c=appState.contacts.find(x=>x.type==='peer'&&x.friendCode===u.friendCode);
 if(!c){c={id:'peer_'+u.friendCode,type:'peer',friendCode:u.friendCode,history:[],avatar:defaultAvatar};appState.contacts.push(c)}
 const changed=c.name!==u.nickname||c.lanIP!==u.ip||c.ip!==u.ip||!c.radmin;
 Object.assign(c,{name:u.nickname,ip:u.ip,lanIP:u.ip,radmin:true,online:true});
 if(changed)saveStateToStorage();return c;
}
function preferredRoute(c){
 if(!radminState.ready||!c||c.hiddenFromList)return null;
 return nearbyUsers.get(c.friendCode)?.ip||null;
}
function signalSend(route,msg){if(!radminState.ready||!route)return false;window.api.sendWsMessage(route,msg);return true}
async function connectRoute(route){return window.api.connectToPeer(route)}
function reconnectKnownFriends(){
 if(!appState.user.isRegistered)return;
 const candidates=appState.contacts.filter(c=>{const route=c.type==='peer'&&preferredRoute(c);return route&&peers.get(route)?.dataChannel?.readyState!=='open'&&Date.now()-(connectionAttempts.get(c.friendCode)||0)>45000});
 for(const c of candidates.slice(0,3)){connectionAttempts.set(c.friendCode,Date.now());ensureContactConnected(c,null,true)}
}
function publicAddress(user){return '@'+String(user.nickname||user.name||'Bloop').trim().slice(0,32)}
async function queueCallback(contact){
  if(!contact?.friendCode)return;

  const now=Date.now();appState.callbackOutbox=appState.callbackOutbox.filter(x=>now-x.at<7*86400000);
  if(!appState.callbackOutbox.some(x=>x.to===contact.friendCode&&now-x.at<60000)){
    appState.callbackOutbox.push({id:crypto.randomUUID(),to:contact.friendCode,at:now});
    if(!saveStateToStorage())return showToast('Не удалось сохранить запрос. Проверь свободное место.');
  }
  showToast('Запрос перезвонить сохранён. Доставим, когда оба будете на связи.');
  const peer=peers.get(preferredRoute(contact));if(peer)flushCallbacks(peer);
}
function flushCallbacks(peer){
  if(!peer?.friendCode||peer.dataChannel?.readyState!=='open')return;
  const now=Date.now(),items=appState.callbackOutbox.filter(x=>now-x.at<7*86400000);
  let changed=items.length!==appState.callbackOutbox.length;appState.callbackOutbox=items;
  for(const x of items.filter(x=>x.to===peer.friendCode)){
    if(now-(x.lastTry||0)<15000)continue;
    if(sendOverChannel(peer,{type:'callback_request',id:x.id,at:x.at,from:appState.user.friendCode})){x.lastTry=now;changed=true}
  }
  if(changed)saveStateToStorage();
}
function renderMissedCalls(){
  const list=$('missed-calls-list');if(!list)return;list.textContent='';
  const items=(appState.missedCalls||[]).filter(x=>appState.contacts.some(c=>c.type==='peer'&&c.friendCode===x.from));
  if(!items.length){const el=document.createElement('p');el.className='setting-explain';el.textContent='Нет запросов';list.append(el);return}
  for(const x of items.slice().reverse()){
    const c=appState.contacts.find(c=>c.type==='peer'&&c.friendCode===x.from);
    const row=document.createElement('div');row.className='missed-row';
    const info=document.createElement('div'),name=document.createElement('strong'),date=document.createElement('small');name.textContent=c.name;date.textContent=new Date(x.at).toLocaleString('ru-RU');info.append(name,date);
    const call=document.createElement('button');call.className='network-copy';call.textContent='Перезвонить';call.onclick=()=>{if(isInCall)return showToast('Ты уже в звонке');x.read=true;saveStateToStorage();updateNotifBadge();closeModal('settings-modal');appState.activeTab='contacts';switchChat(c.id);startCall()};
    const dismiss=document.createElement('button');dismiss.textContent='×';dismiss.title='Убрать запрос';dismiss.onclick=()=>{appState.missedCalls=appState.missedCalls.filter(i=>i.id!==x.id);saveStateToStorage();renderMissedCalls();updateNotifBadge()};
    row.append(info,call,dismiss);list.append(row);
  }
}
function setupNetworkListeners(){
 if(!window.api)return;
 window.api.onRadminStatus?.(s=>{renderRadminStatus(s);if(!s.ready){nearbyUsers.clear();for(const p of [...peers.values()]){if(p.inCall)removeParticipantFromCall(p);closePeer(p.ip)}}renderActiveTab();renderNearbyUsers()});
 function found(user){
  if(!appState.user.isRegistered||!user||user.friendCode===appState.user.friendCode)return;
  const old=nearbyUsers.get(user.friendCode);nearbyUsers.set(user.friendCode,{...user,seenAt:Date.now()});
  if(old&&old.ip!==user.ip){const p=peers.get(old.ip);if(p?.inCall)removeParticipantFromCall(p);closePeer(old.ip)}
  const contact=rememberRadminUser(user),p=peers.get(user.ip);
  if(p){p.friendCode=user.friendCode;p.friendName=user.nickname;if(p.socketConnected)beginPeerHandshake(p)}
  if(!contact.hiddenFromList&&Date.now()-(connectionAttempts.get(user.friendCode)||0)>12000&&p?.dataChannel?.readyState!=='open'){
    connectionAttempts.set(user.friendCode,Date.now());ensureContactConnected(contact,null,true);
  }
  if(!old||old.nickname!==user.nickname||old.ip!==user.ip){renderActiveTab();renderNearbyUsers()}
 }
 window.api.onLanPeerFound?.(found);
 window.api.onLanPeerLost?.(({friendCode,ip})=>{if(nearbyUsers.get(friendCode)?.ip!==ip)return;nearbyUsers.delete(friendCode);const c=appState.contacts.find(x=>x.friendCode===friendCode);if(c)c.online=false;const p=peers.get(ip);if(p?.inCall)removeParticipantFromCall(p);closePeer(ip);window.api.disconnectFromPeer(ip);renderActiveTab();renderNearbyUsers()});
 window.api.getLanPeers?.().then(users=>(users||[]).forEach(found)).catch(()=>{});
 window.api.onWsConnected(({role,ip,local})=>{
   const p=getOrCreatePeer(ip);p.socketConnected=true;p.localIP=local;
   const u=[...nearbyUsers.values()].find(x=>x.ip===ip);if(u){p.friendCode=u.friendCode;p.friendName=u.nickname;beginPeerHandshake(p)}
 });
 window.api.onWsMessage(({ip,msg})=>{const p=getOrCreatePeer(ip);p.signalChain=(p.signalChain||Promise.resolve()).catch(()=>{}).then(()=>receiveSignal({ip,msg}))});
 window.api.onWsError(({msg})=>console.warn('Radmin:',msg));
 window.api.onWsDisconnected(({ip})=>{const p=peers.get(ip);if(p){if(p.inCall)removeParticipantFromCall(p);closePeer(ip)}renderActiveTab()});
}
function beginPeerHandshake(peer){
 if(peer.negotiationStarted||!peer.socketConnected||!peer.friendCode)return;
 peer.negotiationStarted=true;
 peer.handshakeTimer=setTimeout(()=>{if(peers.get(peer.ip)===peer&&peer.dataChannel?.readyState!=='open'){window.api.disconnectFromPeer(peer.ip);closePeer(peer.ip);renderActiveTab()}},18000);
 if(ipToNum(peer.localIP)<=ipToNum(peer.ip))return;
 peer.isCaller=true;
 (async()=>{try{createPeerPC(peer);peer.dataChannel=peer.pc.createDataChannel('chat');setupDataChannel(peer);const offer=await peer.pc.createOffer();await peer.pc.setLocalDescription(offer);signalSend(peer.ip,JSON.stringify({type:'offer',sdp:offer,isVideoCall:false,from:appState.user.friendCode}))}catch(e){console.warn('Radmin handshake:',e.message);window.api.disconnectFromPeer(peer.ip);closePeer(peer.ip)}})();
}
async function receiveSignal({ip,msg}){
    const data=safeParse(msg),u=[...nearbyUsers.values()].find(x=>x.ip===ip);
    if(!data||!u||(data.from&&data.from!==u.friendCode))return;
    const peer=getOrCreatePeer(ip);peer.friendCode=u.friendCode;peer.friendName=u.nickname;
    try{
      if(data.type==='offer'){
        if(!data.isVideoCall&&!data.isRenegotiation)peer.negotiationStarted=true;
        if(data.isVideoCall&&!data.isRenegotiation&&!appState.contacts.some(c=>c.type==='peer'&&c.friendCode===u.friendCode&&!c.hiddenFromList))return;
        // Renegotiation (camera / screen share) is not a new incoming call.
        // Handle it before isVideoCall, otherwise a video update can trigger a bogus call modal.
        if (data.isRenegotiation) {
          if (!peer.pc) createPeerPC(peer);
          if (peer.pc.signalingState === 'have-local-offer') {
            // Resolve offer glare by rolling back our unaccepted local offer.
            await peer.pc.setLocalDescription({ type: 'rollback' });
          } else if (peer.pc.signalingState !== 'stable') {
            console.warn('Ignoring colliding renegotiation offer from', ip, peer.pc.signalingState);
            return;
          }
          await peer.pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
          await flushPendingCandidates(peer);
          const answer = await peer.pc.createAnswer();
          await peer.pc.setLocalDescription(answer);
          signalSend(ip, JSON.stringify({ type: 'answer', sdp: answer, isRenegotiation: true }));
        } else if (data.isVideoCall) {
          if (data.groupId && groupCall && groupCall.groupId === data.groupId) {
            if (!peer.pc) createPeerPC(peer);
            await peer.pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
            await flushPendingCandidates(peer);
            await sendMediaToPeer(peer);
            const answer = await peer.pc.createAnswer();
            await peer.pc.setLocalDescription(answer);
            signalSend(ip, JSON.stringify({ type: 'answer', sdp: answer }));
          } else {
            peer.pendingOffer = data.sdp;
            peer.pendingOfferFrom = data.from;
            peer.pendingOfferKind = data.groupId ? 'group' : 'direct';
            peer.pendingGroupId = data.groupId || null;
            peer.pendingGroupName = data.groupName || null;
            peer.pendingInitiatorName = data.initiatorName || null;
            peer.pendingInitiatorAvatar = data.initiatorAvatar || null;
            peer.pendingInitiatorCode = data.from;
            showIncomingCall(peer);
          }
        } else {
          if (!peer.pc) createPeerPC(peer);
          await peer.pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
          await flushPendingCandidates(peer);
          const answer = await peer.pc.createAnswer();
          await peer.pc.setLocalDescription(answer);
          signalSend(ip, JSON.stringify({ type: 'answer', sdp: answer }));
        }
      } else if (data.type === 'answer') {
        if (!peer.pc || peer.pc.signalingState !== 'have-local-offer') return;
        await peer.pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        await flushPendingCandidates(peer);
        if(peer.awaitingAnswer&&!data.isRenegotiation){peer.awaitingAnswer=false;clearTimeout(ringTimer);}
      } else if (data.type === 'candidate') {
        if(!peer.pc){if(peer.pendingCandidates.length<128)peer.pendingCandidates.push(data.candidate);return}
        if (peer.pc.remoteDescription?.type) {
          try { await peer.pc.addIceCandidate(new RTCIceCandidate(data.candidate)); } catch (e) {}
        } else {
          if (!peer.pendingCandidates) peer.pendingCandidates = [];
          if(peer.pendingCandidates.length<128)peer.pendingCandidates.push(data.candidate);
        }
      }
    } catch (e) { console.error('WS msg error:', e); }
}

function getOrCreatePeer(ip) {
  if (!peers.has(ip)) {
    peers.set(ip, {
      ip, pc: null, dataChannel: null,
      friendCode: null, friendName: null, friendAvatar: null,
      isCaller: false, pendingCandidates: [], pendingOffer: null,
      inCall: false, remoteStream: null, sharingScreen: false,
      remoteAudio: null,
      incomingFiles: new Map()
    });
  }
  return peers.get(ip);
}

function closePeer(ip) {
  const peer = peers.get(ip);
  if (!peer) return;
  clearTimeout(peer.disconnectTimer);clearTimeout(peer.handshakeTimer);if(peer.dataChannel){peer.dataChannel.onclose=null;peer.dataChannel.onmessage=null}if(peer.pc)peer.pc.onconnectionstatechange=null;
  try { peer.dataChannel?.close(); } catch (e) {}
  try { peer.pc?.close(); } catch (e) {}
  if (peer.remoteAudio) { try { peer.remoteAudio.remove(); } catch (e) {} peer.remoteAudio = null; }
  peers.delete(ip);
}

function createPeerPC(peer) {
  if (peer.pc) return;
  peer.pc = new RTCPeerConnection({iceServers:[]});
  peer.pendingCandidates=peer.pendingCandidates||[];

  peer.pc.onicecandidate = (e) => {
    if (e.candidate) {
      signalSend(peer.ip, JSON.stringify({ type: 'candidate', candidate: e.candidate, from: appState.user.friendCode }));
    }
  };
  peer.pc.ontrack = (e) => handleRemoteTrack(peer, e);
  peer.pc.ondatachannel = (e) => { peer.dataChannel = e.channel; setupDataChannel(peer); };
  peer.pc.onconnectionstatechange = () => {
    const state=peer.pc?.connectionState;
    clearTimeout(peer.disconnectTimer);
    if(state==='failed'){if(peer.inCall){showToast('Соединение потеряно');removeParticipantFromCall(peer);}window.api.disconnectFromPeer(peer.ip);closePeer(peer.ip);}
    else if(state==='disconnected')peer.disconnectTimer=setTimeout(()=>{if(peer.pc?.connectionState==='disconnected'){if(peer.inCall){showToast('Соединение потеряно');removeParticipantFromCall(peer)}window.api.disconnectFromPeer(peer.ip);closePeer(peer.ip);renderActiveTab()}},10000);
    renderActiveTab();
  };
}

async function flushPendingCandidates(peer) {
  if (!peer.pendingCandidates) return;
  while (peer.pendingCandidates.length > 0) {
    const c = peer.pendingCandidates.shift();
    try { await peer.pc.addIceCandidate(new RTCIceCandidate(c)); } catch (e) {}
  }
}

function setupDataChannel(peer) {
  if (!peer.dataChannel) return;

  peer.dataChannel.onopen = () => {
    clearTimeout(peer.handshakeTimer);
    sendOverChannel(peer, {
      type: 'profile_update',
      nickname: appState.user.nickname,
      avatar: appState.user.avatar,
      banner: appState.contacts.some(c=>c.type==='peer'&&c.friendCode===peer.friendCode)?appState.user.banner:'',
      desc: appState.contacts.some(c=>c.type==='peer'&&c.friendCode===peer.friendCode)?appState.user.desc:'',
      friendCode: appState.user.friendCode
    });

    const queued = pendingPeerActions.get(peer.ip) || [];
    pendingPeerActions.delete(peer.ip);
    queued.forEach(action=>{const {_queuedAt,...payload}=action;if(!_queuedAt||Date.now()-_queuedAt<30000)sendOverChannel(peer,payload)});renderActiveTab();
  };

  peer.dataChannel.onmessage = (e) => {
    const data = safeParse(e.data);
    if (data) handleChannelMessage(peer, data);
  };

  peer.dataChannel.onclose=()=>{if(peer.inCall)removeParticipantFromCall(peer);window.api.disconnectFromPeer(peer.ip);closePeer(peer.ip);renderActiveTab()};
}

function sendOverChannel(peer, obj) {
  if (peer.dataChannel && peer.dataChannel.readyState === 'open') {
    try { peer.dataChannel.send(JSON.stringify(obj)); return true; }
    catch (e) { return false; }
  }
  return false;
}

function queuePeerAction(peer, action) {
  if (!peer) return false;
  if (sendOverChannel(peer, action)) return true;
  const queue = pendingPeerActions.get(peer.ip) || [];
  if(queue.length>=40)queue.shift();queue.push({...action,_queuedAt:Date.now()});
  pendingPeerActions.set(peer.ip, queue);
  return false;
}

async function ensureContactConnected(contact, action, quiet=false) {
  if (!contact || contact.type !== 'peer') return false;
  const route=preferredRoute(contact);if(!route)return false;contact.ip=route;const peer=getOrCreatePeer(route);
  if (action) queuePeerAction(peer, action);
  if (peer.dataChannel?.readyState === 'open') return true;
  try {
    const result=await connectRoute(contact.ip);
    if(result?.error&&!quiet)showToast(`Не удалось подключиться к ${contact.name}: ${result.error}`);
    return !result?.error;
  } catch (e) {
    console.warn('Auto-connect failed:', e);
    return false;
  }
}

function groupAnnouncement(g) {
  return {type:'group_created_v2',groupId:g.id,name:g.name,ownerCode:appState.user.friendCode,memberCodes:[appState.user.friendCode,...g.members]};
}
function groupMemberContact(code) {
  const friend=appState.contacts.find(c=>c.type==='peer'&&c.friendCode===code);
  if(friend) return friend;
  const nearby=nearbyUsers.get(code);
  const route=nearby?.ip;return route?{type:'peer',friendCode:code,name:nearby?.nickname||code,ip:route}:null;
}
function safeAvatar(v){return typeof v==='string'&&v.length<=700000&&/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v)?v:defaultAvatar}
async function handleChannelMessage(peer, data) {
  if(!data||typeof data.type!=='string')return;
  const u=[...nearbyUsers.values()].find(x=>x.ip===peer.ip);
  if(!u||peer.friendCode!==u.friendCode)return;
  const code=u.friendCode;
  if((data.friendCode&&data.friendCode!==code)||(data.from&&data.from!==code)||(data.fromCode&&data.fromCode!==code))return;
  if(!appState.contacts.some(c=>c.type==='peer'&&c.friendCode===code&&!c.hiddenFromList))return;
  if(data.groupId&&!['group_created_v2'].includes(data.type)&&!appState.contacts.some(c=>c.type==='group'&&c.id===data.groupId&&c.members.includes(code)))return;
  for(const k of ['avatar','initiatorAvatar'])if(k in data)data[k]=safeAvatar(data[k]);
  if(typeof data.nickname==='string')data.nickname=data.nickname.slice(0,32);
  if(data.type==='group_created_v2'){
    const owner=appState.contacts.find(c=>c.type==='peer'&&c.friendCode===peer.friendCode);
    if(!owner || data.ownerCode!==peer.friendCode || typeof data.groupId!=='string' || !/^group_[a-zA-Z0-9-]{1,80}$/.test(data.groupId) || typeof data.name!=='string' || !Array.isArray(data.memberCodes))return;
    const codes=[...new Set(data.memberCodes.filter(x=>typeof x==='string'&&x.length<=40))];
    if(codes.length<3||codes.length>32||!codes.includes(appState.user.friendCode)||!codes.includes(data.ownerCode))return;
    const existing=appState.contacts.find(c=>c.id===data.groupId);
    if(existing)return;
    appState.contacts.push({id:data.groupId,type:'group',name:data.name.trim().slice(0,64)||'Группа',ownerCode:data.ownerCode,members:codes.filter(c=>c!==appState.user.friendCode),history:[]});
    saveStateToStorage();renderActiveTab();showToast(owner.name+' добавил тебя в группу «'+data.name.slice(0,64)+'»');return;
  }
  if (data.type === 'camera_state') {
    peer.remoteVideoEnabled = !!data.enabled;
    if (peer.inCall) renderCallParticipants();
    return;
  }
  if (data.type === 'profile_update') { handleProfileUpdate(peer, data); return; }

  if (data.type === 'typing') {
    const c = appState.contacts.find(x => x.id === appState.activeContactId);
    const same = c && ((data.groupId && c.id === data.groupId) || (!data.groupId && c.type === 'peer' && c.friendCode === data.from));
    if (same) showTypingIndicator();
    return;
  }

  if (data.type === 'chat_wallpaper') {
    const contact = appState.contacts.find(c => c.type === 'peer' && c.friendCode === data.from);
    if (contact) {
      contact.wallpaper = data.wallpaper;
      saveStateToStorage();
      if (contact.id === appState.activeContactId) applyWallpaperToChat(contact.wallpaper);
    }
    return;
  }

  /* -------- ДРУЗЬЯ -------- */
  if (data.type === 'message_edit') {
    let contact = null;
    if (data.groupId) contact = appState.contacts.find(c => c.type === 'group' && c.id === data.groupId);
    else if (data.from) contact = appState.contacts.find(c => c.type === 'peer' && c.friendCode === data.from);
    if (!contact) return;
    const msg = contact.history.find(m => m.id === data.msgId);
    if (msg) {
      const pass = data.groupId ? data.groupId : [appState.user.friendCode, data.from].sort().join('');
      const key = await E2EE.getKey(pass);
      msg.text = await E2EE.decrypt(data.newText, key);
      msg.edited = true;
      saveStateToStorage();
      if (contact.id === appState.activeContactId) updateMessageUI(msg);
    }
    return;
  }

  if (data.type === 'message_delete') {
    let contact = null;
    if (data.groupId) contact = appState.contacts.find(c => c.type === 'group' && c.id === data.groupId);
    else if (data.from) contact = appState.contacts.find(c => c.type === 'peer' && c.friendCode === data.from);
    if (!contact) return;
    const idx = contact.history.findIndex(m => m.id === data.msgId);
    if (idx !== -1) {
      contact.history.splice(idx, 1);
      saveStateToStorage();
      if (contact.id === appState.activeContactId) {
        const el = document.querySelector(`[data-msg-id="${data.msgId}"]`);
        if (el) el.closest('.message-row').remove();Polish.refreshSearch();
      }
    }
    return;
  }

  if (data.type === 'file_start') {
    if(!Number.isInteger(data.totalChunks)||data.totalChunks<1||data.totalChunks>8192||typeof data.fileId!=='string'||data.fileId.length>120||typeof data.mime!=='string'||! /^(image|video)\//.test(data.mime))return;
    if(peer.incomingFiles)for(const [id,entry] of peer.incomingFiles)if(Date.now()-Number(entry.updatedAt||0)>120000)peer.incomingFiles.delete(id);
    if(peer.incomingFiles?.size>=4)return;
    if (!peer.incomingFiles) peer.incomingFiles = new Map();
    peer.incomingFiles.set(data.fileId, { chunks: new Array(data.totalChunks), mime: data.mime, filename: data.filename, sender: data.sender,updatedAt:Date.now() });
    return;
  }
  if (data.type === 'file_chunk') {
    const f = peer.incomingFiles?.get(data.fileId);
    if (f&&Number.isInteger(data.index)&&data.index>=0&&data.index<f.chunks.length&&typeof data.data==='string'&&data.data.length<24000) {
      let binary;try{binary=atob(data.data)}catch{return;}
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      f.chunks[data.index] = bytes;f.updatedAt=Date.now();
    }
    return;
  }
  if (data.type === 'file_end') {
    const f = peer.incomingFiles?.get(data.fileId);
    if (f) {
      if(f.chunks.filter(Boolean).length!==f.chunks.length){peer.incomingFiles.delete(data.fileId);showToast('Файл получен не полностью');return;}
      const blob = new Blob(f.chunks, { type: f.mime });
      let localUrl = URL.createObjectURL(blob);
      if (window.api?.saveMedia) {
        try {
          const arrayBuffer = await blob.arrayBuffer();
          const ext = f.mime.split('/')[1] || 'bin';
          localUrl = await window.api.saveMedia(arrayBuffer, ext);
        } catch (e) { console.error('Ошибка сохранения файла на диск', e); }
      }
      const msgType = f.mime.startsWith('video') ? 'video' : 'image';

      let contact = null;
      if (data.groupId) contact = appState.contacts.find(c => c.type === 'group' && c.id === data.groupId);
      else if (data.from) contact = appState.contacts.find(c => c.type === 'peer' && c.friendCode === data.from);
      if (!contact && peer.friendCode) contact = appState.contacts.find(c => c.type === 'peer' && c.friendCode === peer.friendCode);
      if (!contact){peer.incomingFiles.delete(data.fileId);return;}

      if(contact.history.some(m=>m.id===data.fileId)){peer.incomingFiles.delete(data.fileId);return;}
      const msg = { id: data.fileId, sender: 'them', text: localUrl, msgType,createdAt:Date.now() };
      contact.history.push(msg);Polish.received(contact);
      if (contact.id === appState.activeContactId) appendMessageToDOM(msg, contact);
      saveStateToStorage();
      peer.incomingFiles.delete(data.fileId);
    }
    return;
  }

  if(data.type==='callback_request'){
    const c=appState.contacts.find(c=>c.type==='peer'&&c.friendCode===peer.friendCode);
    if(!c||typeof data.id!=='string'||!/^[a-f0-9-]{36}$/.test(data.id)||!Number.isFinite(data.at)||Math.abs(Date.now()-data.at)>7*86400000)return;
    if(!appState.missedCalls.some(x=>x.id===data.id)){
      if(!Array.isArray(appState.callbackSeen))appState.callbackSeen=[];
      if(!appState.callbackSeen.includes(data.id)){
        appState.missedCalls.push({id:data.id,from:c.friendCode,at:data.at,read:false});appState.missedCalls=appState.missedCalls.slice(-100);appState.callbackSeen.push(data.id);appState.callbackSeen=appState.callbackSeen.slice(-500);
        if(!saveStateToStorage()){appState.callbackSeen.pop();appState.missedCalls.pop();return}
        showToast(c.name+' просит перезвонить');window.api?.notify?.('Bloop',c.name+' просит перезвонить');renderMissedCalls();updateNotifBadge();
      }
    }
    sendOverChannel(peer,{type:'callback_ack',id:data.id});return;
  }
  if(data.type==='callback_ack'){
    appState.callbackOutbox=appState.callbackOutbox.filter(x=>!(x.id===data.id&&x.to===peer.friendCode));saveStateToStorage();return;
  }
  if(data.type==='text_ack'){
    const code=peer.friendCode;
    for(const c of appState.contacts){const m=c.history?.find(x=>x.id===data.id&&x.sender==='me'&&x.delivery&&Object.hasOwn(x.delivery,code));if(m){m.delivery[code]='delivered';saveStateToStorage();refreshDelivery(m);break}}
    return;
  }
  if (data.type === 'text') {
    if(typeof data.text!=='string'||data.text.length>100000||typeof data.id!=='string'||!/^[a-zA-Z0-9_-]{1,120}$/.test(data.id))return;
    const pass = data.groupId ? data.groupId : [appState.user.friendCode, data.from].sort().join('');
    const key = await E2EE.getKey(pass);
    const plain = await E2EE.decrypt(data.text, key);
    const msgType = data.msgType || 'text';

    if (data.groupId) {
      const group = appState.contacts.find(c => c.type === 'group' && c.id === data.groupId);
      if (group) {
        if(!group.members.includes(peer.friendCode))return;
        if(group.history.some(m=>m.id===data.id)){sendOverChannel(peer,{type:'text_ack',id:data.id});return}
        const msg={id:data.id,sender:'them',text:plain,msgType:'text',fromName:peer.friendName||data.fromName||'Участник',createdAt:Date.now()};
        group.history.push(msg);Polish.received(group);
        if (group.id === appState.activeContactId) appendMessageToDOM(msg, group);
        else showToast(`Сообщение в ${group.name}`);
        if(saveStateToStorage())sendOverChannel(peer,{type:'text_ack',id:msg.id});
      }
      return;
    }

    let contact = appState.contacts.find(c => c.type === 'peer' && c.friendCode === data.from);
    if (!contact && peer.friendCode) contact = appState.contacts.find(c => c.type === 'peer' && c.friendCode === peer.friendCode);
    if (!contact) return;
    if(contact.history.some(m=>m.id===data.id)){sendOverChannel(peer,{type:'text_ack',id:data.id});return}
    const msg={id:data.id,sender:'them',text:plain,msgType:'text',createdAt:Date.now()};
    contact.history.push(msg);Polish.received(contact);
    if (contact.id === appState.activeContactId) appendMessageToDOM(msg, contact);
    else showToast(`Сообщение от ${contact.name}`);
    if(saveStateToStorage())sendOverChannel(peer,{type:'text_ack',id:msg.id});
    return;
  }

  if(data.type==='call_rejected'){if(peer.inCall){showToast('Звонок отклонён');removeParticipantFromCall(peer)}return}
  if(data.type==='call_ended'){
    if(incomingOfferData?.peer===peer){incomingOfferData=null;peer.pendingOffer=null;closeModal('incoming-call-modal');}
    if(peer.inCall)removeParticipantFromCall(peer);return;
  }

  if (data.type === 'call_chat_message') {
    if (!isInCall) return;
    callChatMessages.push({ id: data.id, sender: 'them', text: data.text, fromCode: data.fromCode, fromName: data.fromName, timestamp: data.timestamp });
    if (isCallChatOpen()) renderCallChatMessages();
    return;
  }

  if (data.type === 'screen_share_started') {
    peer.sharingScreen = true;
    if (peer.inCall) renderCallParticipants();
    return;
  }
  if (data.type === 'screen_share_stopped') {
    peer.sharingScreen = false;
    if (peer.inCall) renderCallParticipants();
    return;
  }

  if (data.type === 'group_call_invite') {
    if(isInCall || incomingOfferData){sendOverChannel(peer,{type:'call_rejected'});return;}
    peer.pendingOffer = null;
    peer.incomingGroupCall = {
      groupId: data.groupId, groupName: data.groupName,
      memberCodes: Array.isArray(data.memberCodes) ? data.memberCodes : [],
      initiatorCode: data.initiatorCode, initiatorName: data.initiatorName, initiatorAvatar: data.initiatorAvatar
    };
    showGroupCallInvite(peer);
    return;
  }

  if (data.type === 'group_call_join') {
    if (groupCall && groupCall.groupId === data.groupId) {
      peer.friendCode = data.friendCode || peer.friendCode;
      peer.friendName = data.nickname || peer.friendName;
      peer.friendAvatar = data.avatar || peer.friendAvatar;
      peer.inCall = true;
      if (!groupCall.participants.has(data.friendCode)) {
        groupCall.participants.add(data.friendCode);
        startMediaWithPeer(peer).catch(e=>console.warn('Group call negotiation:',e));
        renderCallParticipants();
      }
    }
    return;
  }
}

/* ============================================================
   ЛОГИКА ГРУППОВОГО ЗВОНКА (MESH)
   ============================================================ */
async function startGroupCall() {
  const contact = appState.contacts.find(c => c.id === appState.activeContactId);
  if (!contact || contact.type !== 'group') return showToast('Выберите группу');
  if (isInCall) return showToast('Уже в звонке');

  const members = contact.members
    .map(groupMemberContact)
    .filter(Boolean);
  const reachable=members.filter(c=>preferredRoute(c));
  if (reachable.length === 0) return showToast('Друзья пока не обнаружены в сети');

  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    groupCall = {
      groupId: contact.id, groupName: contact.name,
      initiatorCode: appState.user.friendCode,
      participants: new Set([appState.user.friendCode])
    };
    isInCall = true;
    isMuted = false;
    callChatMessages = [];
    setMuteUI(false);
    callTitle = `Групповой звонок: ${contact.name}`;
    openCallScreen();

    const invite = {
      type: 'group_call_invite',
      groupId: contact.id, groupName: contact.name,
      memberCodes: [appState.user.friendCode, ...contact.members],
      initiatorCode: appState.user.friendCode, initiatorName: appState.user.nickname, initiatorAvatar: appState.user.avatar
    };
    reachable.forEach(member => ensureContactConnected(member, invite));
    showToast(`Приглашения отправлены ${reachable.length} участникам`);
  } catch (e) {
    console.error('Group call start failed:', e);
    if (localStream) { localStream.getTracks().forEach(track => track.stop()); localStream = null; }
    isInCall = false; groupCall = null;
    BloopScenes.show('main');
    showToast(e?.name === 'NotAllowedError' ? 'Разрешите доступ к микрофону' : 'Не удалось начать групповой звонок');
  }
}

async function acceptGroupInvite(info) {
  const { peer } = info;
  const g = peer.incomingGroupCall;
  if (!g) return;

  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    isInCall = true;
    isMuted = false;
    callChatMessages = [];
    setMuteUI(false);

    groupCall = {
      groupId: info.groupId,
      groupName: info.groupName,
      initiatorCode: g.initiatorCode,
      participants: new Set([g.initiatorCode, appState.user.friendCode])
    };

    callTitle = `Групповой звонок: ${info.groupName}`;
    openCallScreen();

    addParticipantToCall(peer, g.initiatorCode, g.initiatorName, g.initiatorAvatar);

    // Group IDs are local storage IDs and can differ across devices. The invite carries
    // stable friend codes so each participant can establish its own direct mesh links.
    const memberCodes = Array.isArray(g.memberCodes) ? g.memberCodes : [];
    memberCodes.forEach(fc => {
      if (fc === appState.user.friendCode) return;
      const member = groupMemberContact(fc);
      if (!member) return;
      ensureContactConnected(member, {
        type: 'group_call_join',
        groupId: info.groupId,
        friendCode: appState.user.friendCode,
        nickname: appState.user.nickname,
        avatar: appState.user.avatar
      });
    });
  } catch (e) {
    console.error('Accept group call failed:', e);
    if (localStream) { localStream.getTracks().forEach(track => track.stop()); localStream = null; }
    isInCall = false; groupCall = null;
    BloopScenes.show('main');
    showToast(e?.name === 'NotAllowedError' ? 'Разрешите доступ к микрофону' : 'Не удалось подключиться к групповому звонку');
    sendOverChannel(peer, { type: 'call_rejected' });
  }
}

async function startMediaWithPeer(peer) {
  if (!peer.pc) createPeerPC(peer);
  if (peer.pc.signalingState !== 'stable') throw new Error('WebRTC signaling is not stable');

  if (localStream) {
    for (const track of localStream.getTracks()) {
      const sender = peer.pc.getSenders().find(item => item.track === track) || getSenderForKind(peer, track.kind);
      if (sender) await sender.replaceTrack(track);
      else peer.pc.addTrack(track, localStream);
    }
  }

  try {
    const offer = await peer.pc.createOffer();
    await peer.pc.setLocalDescription(offer);
    if(!signalSend(peer.ip, JSON.stringify({
      type: 'offer',
      sdp: offer,
      isVideoCall: true,
      from: appState.user.friendCode,
      groupId: groupCall?.groupId,
      groupName: groupCall?.groupName,
      initiatorName: appState.user.nickname,
      initiatorAvatar: appState.user.avatar
    })))throw Error('Сигнальный сервер недоступен');
  } catch (e) {
    console.error('startMedia error', e);
    throw e;
  }
}

/* ============================================================
   ОСТАЛЬНОЙ КОД ЗВОНКОВ
   ============================================================ */
async function startCall() {
  const contact = appState.contacts.find(c => c.id === appState.activeContactId);
  if (!contact || contact.type !== 'peer') return showToast('Выберите друга');
  if(isInCall)return showToast('Уже в звонке');
  contact.ip=preferredRoute(contact);if(!contact.ip)return queueCallback(contact);
  let peer=peers.get(contact.ip);
  if(!peer?.pc || peer.dataChannel?.readyState!=='open'){
    if(startCall.connecting)return;
    startCall.connecting=true;showToast('Подключаемся к '+contact.name+'…');
    try{await ensureContactConnected(contact);for(let i=0;i<75&&!isInCall;i++){peer=peers.get(contact.ip);if(peer?.dataChannel?.readyState==='open')break;await new Promise(r=>setTimeout(r,200));}}
    finally{startCall.connecting=false;}
  }
  if(isInCall)return;
  if(!peer?.pc||peer.dataChannel?.readyState!=='open')return queueCallback(contact);

  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    isInCall = true;
    isMuted = false;
    callChatMessages = [];
    setMuteUI(false);
    callTitle = `Звонок: ${contact.name}`;
    openCallScreen();
    addParticipantToCall(peer, contact.friendCode, contact.name, contact.avatar);
    peer.awaitingAnswer=true;
    await startMediaWithPeer(peer);
    showToast('Идёт вызов...');
    clearTimeout(ringTimer);ringTimer=setTimeout(()=>{if(isInCall&&peer.awaitingAnswer){queueCallback(contact);endCall(false)}},30000);
  } catch (e) {
    console.error('Outgoing call start failed:', e);
    if (localStream) { localStream.getTracks().forEach(track => track.stop()); localStream = null; }
    isInCall = false; groupCall = null;
    const peer = contact?.ip ? peers.get(contact.ip) : null;
    if (peer) { peer.inCall = false; document.querySelector(`[data-peer-ip="${peer.ip}"]`)?.remove(); }
    BloopScenes.show('main');
    showToast(e?.name === 'NotAllowedError' ? 'Разрешите доступ к микрофону' : 'Не удалось начать звонок');
  }
}

async function acceptCall() {
  closeModal('incoming-call-modal');
  const info = incomingOfferData;
  incomingOfferData = null;
  if (!info) return;
  if (info.kind === 'group') return acceptGroupInvite(info);

  const { peer } = info;
  if (!peer.pc) createPeerPC(peer);

  try {
    await peer.pc.setRemoteDescription(new RTCSessionDescription(peer.pendingOffer));
    await flushPendingCandidates(peer);
    localStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    const incomingContact = appState.contacts.find(c => c.type === 'peer' && c.friendCode === peer.pendingOfferFrom);
    await sendMediaToPeer(peer);
    const answer = await peer.pc.createAnswer();
    await peer.pc.setLocalDescription(answer);
    signalSend(peer.ip, JSON.stringify({ type: 'answer', sdp: answer }));

    isInCall = true;
    isMuted = false;
    callChatMessages = [];
    setMuteUI(false);

    const contact = appState.contacts.find(c => c.type === 'peer' && c.friendCode === peer.pendingOfferFrom);
    callTitle = `Звонок: ${contact?.name || peer.pendingInitiatorName || 'Собеседник'}`;
    openCallScreen();
    addParticipantToCall(peer, peer.pendingOfferFrom, contact?.name || peer.pendingInitiatorName, contact?.avatar || peer.pendingInitiatorAvatar);
  } catch (e) {
    console.error('accept error', e);
    if (localStream) { localStream.getTracks().forEach(track => track.stop()); localStream = null; }
    isInCall = false;
    BloopScenes.show('main');
    showToast('Не удалось подключить звонок. Проверьте сеть и разрешения.');
  }
}

function getSenderForKind(peer, kind) {
  if (!peer?.pc) return null;
  const active = peer.pc.getSenders().find(sender => sender.track?.kind === kind);
  if (active) return active;
  const transceiver = peer.pc.getTransceivers().find(item => item.receiver?.track?.kind === kind);
  return transceiver?.sender || null;
}

function getVideoSender(peer) {
  if (!peer?.pc) return null;
  return getSenderForKind(peer, 'video');
}

async function toggleCamera() {
  if (!isInCall) return showToast('Сначала начните звонок');
  const button = $('btn-camera');
  if(button.disabled)return;button.disabled=true;
  try {
    if (cameraStream) {
      const cameraTrack = cameraStream.getVideoTracks()[0];
      cameraStream.getTracks().forEach(track => track.stop());
      cameraStream = null;
      for (const peer of peers.values()) {
        if (!peer.inCall || !peer.pc) continue;
        // If screen sharing replaced the camera track, keep the screen live and
        // clear only the camera track that should be restored after sharing ends.
        if (peer.screenSender && peer.preScreenTrack === cameraTrack) {
          peer.preScreenTrack = null;
          continue;
        }
        const sender = peer.cameraSender || getVideoSender(peer);
        if (sender) await sender.replaceTrack(null).catch(() => {});
        peer.cameraTrack = null;
        peer.cameraSender = null;
        sendOverChannel(peer, { type: 'camera_state', enabled: false });
      }
      const selfVideo = $('self-tile')?.querySelector('video');
      if (selfVideo) selfVideo.remove();
      if (button) { button.classList.remove('active'); button.querySelector('span').textContent = 'Камера'; button.title = 'Включить камеру'; }
      showToast('Камера выключена');
      return;
    }

    const callStarted=callSessionId;
    const captured = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } },
      audio: false
    });
    if(!isInCall||callStarted!==callSessionId){captured.getTracks().forEach(t=>t.stop());return;}cameraStream=captured;
    const track = cameraStream.getVideoTracks()[0];
    for (const peer of peers.values()) {
      if (!peer.inCall || !peer.pc) continue;
      let sender = getVideoSender(peer);
      if (peer.screenSender && peer.screenSender === sender) {
        peer.preScreenTrack = track;
        peer.cameraTrack = track;
        peer.cameraSender = sender;
        sendOverChannel(peer, { type: 'camera_state', enabled: true });
        continue;
      }
      if (sender) await sender.replaceTrack(track);
      else {
        sender = peer.pc.addTrack(track, cameraStream);
        const offer = await peer.pc.createOffer();
        await peer.pc.setLocalDescription(offer);
        signalSend(peer.ip, JSON.stringify({ type: 'offer', sdp: offer, isRenegotiation: true, from: appState.user.friendCode }));
      }
      peer.cameraSender = sender;
      peer.cameraTrack = track;
      sendOverChannel(peer, { type: 'camera_state', enabled: true });
    }
    const selfTile = $('self-tile');
    if (selfTile) {
      let video = selfTile.querySelector('video');
      if (!video) { video = document.createElement('video'); video.muted = true; video.autoplay = true; video.playsInline = true; video.style.cssText = 'width:100%;height:100%;object-fit:cover;'; selfTile.prepend(video); }
      video.srcObject = cameraStream;
    }
    if (button) { button.classList.add('active'); button.querySelector('span').textContent = 'Камера вкл.'; button.title = 'Выключить камеру'; }
    showToast('Камера включена');
  } catch (error) {
    console.error('Camera toggle failed:', error);
    if (cameraStream) { cameraStream.getTracks().forEach(track => track.stop()); cameraStream = null; }
    showToast(error?.name === 'NotAllowedError' ? 'Разрешите доступ к камере' : 'Не удалось включить камеру. Проверьте разрешение на доступ.');
  }finally{button.disabled=false}
}

async function sendMediaToPeer(peer) {
  if (!peer.pc || !localStream) return;
  const audioTrack = localStream.getAudioTracks()[0];
  if (!audioTrack) return;
  const existing = getSenderForKind(peer, 'audio');
  if (existing) await existing.replaceTrack(audioTrack);
  else peer.pc.addTrack(audioTrack, localStream);
}

function showIncomingCall(peer) {
  if(isInCall||incomingOfferData){sendOverChannel(peer,{type:'call_rejected'});peer.pendingOffer=null;return;}
  incomingOfferData = { peer, kind: 'direct' };
  $('incoming-call-subtitle').textContent = 'Индивидуальный звонок';
  $('incoming-caller-name').textContent=peer.friendName||peer.pendingInitiatorName||'Пользователь';
  openModal('incoming-call-modal');window.api?.notify?.('Входящий звонок',peer.friendName||peer.pendingInitiatorName||'Друг звонит');
}

function showGroupCallInvite(peer) {
  const g = peer.incomingGroupCall;
  incomingOfferData = { peer, kind: 'group', groupId: g.groupId, groupName: g.groupName };
  $('incoming-call-subtitle').textContent = `Группа: ${g.groupName || '—'}`;
  $('incoming-caller-name').textContent = `Звонок от ${g.initiatorName || 'Пользователя'}`;
  openModal('incoming-call-modal');window.api?.notify?.('Групповой звонок',g.groupName||'Группа');
}

function declineCall() {
  closeModal('incoming-call-modal');
  const info = incomingOfferData;
  incomingOfferData = null;
  if (!info) return;
  const missedName = info.kind === 'group' ? (info.groupName || 'Групповой звонок') : (info.peer.pendingInitiatorName || 'Собеседник');
  sendOverChannel(info.peer, { type: 'call_rejected' });
  info.peer.pendingOffer = null;
}

function endCall(silent = false) {
  callSessionId++;Polish.resetAudio();
  if(devCall){stopDevCall();return}
  clearTimeout(ringTimer);
  for(const p of peers.values()){if(p.awaitingAnswer&&p.pc?.signalingState==='have-local-offer')p.pc.setLocalDescription({type:'rollback'}).catch(()=>{});p.awaitingAnswer=false;}
  if (!silent) {
    peers.forEach(peer => {
      if (peer.inCall) sendOverChannel(peer, { type: 'call_ended' });
      if (peer.inCall && peer.sharingScreen) sendOverChannel(peer, { type: 'screen_share_stopped', from: appState.user.friendCode });
      if (peer.inCall) sendOverChannel(peer, { type: 'camera_state', enabled: false });
    });
  }

  if (localStream) { localStream.getTracks().forEach(track => track.stop()); localStream = null; }
  if (cameraStream) { cameraStream.getTracks().forEach(track => track.stop()); cameraStream = null; }
  if (screenStream) { screenStream.getTracks().forEach(track => track.stop()); screenStream = null; }
  if ($('btn-camera')) { $('btn-camera').classList.remove('active'); $('btn-camera').querySelector('span').textContent = 'Камера'; $('btn-camera').title = 'Включить камеру'; }
  if ($('btn-share-screen')) $('btn-share-screen').style.display = 'flex';
  if ($('btn-stop-share')) $('btn-stop-share').style.display = 'none';

  BloopScenes.show('main');
  $('call-settings-panel').classList.add('hidden');
  $('call-chat-panel').classList.add('hidden');
  clearInterval(callTimerInterval);
  $('call-video-grid').innerHTML = '';
  $('my-screen-container')?.remove();

  peers.forEach(peer => {
    peer.inCall = false;
    // The RTCPeerConnection also owns the text-chat data channel. Stop only media
    // tracks; closing the whole PC here silently breaks messaging after the first call.
    if (peer.pc) {
      peer.pc.getSenders().forEach(sender => {
        if (sender.track && (sender.track.kind === 'audio' || sender.track.kind === 'video')) {
          sender.replaceTrack(null).catch(() => {});
        }
      });
    }
    peer.cameraSender = null;
    peer.cameraTrack = null;
    peer.screenSender = null;
    peer.screenTrack = null;
    peer.preScreenTrack = null;
    peer.sharingScreen = false;
    peer.remoteVideoEnabled = false;
    // Keep remoteStream and remoteAudio attached to the live peer connection. Reusing
    // the transceivers lets the next call resume without renegotiating the chat channel.
  });
  groupCall = null;
  callChatMessages = [];
  isInCall = false;
  isMuted = false;
  callSettings.mutedPeers.clear();applyAudioSettings();
}

let callSessionId=0;
function openCallScreen() {
  callSessionId++;
  BloopScenes.show('call');
  $('call-video-grid').innerHTML = '';
  $('call-title').textContent = callTitle || 'Звонок';
  $('mini-call-title').textContent = callTitle || 'Звонок';

  const selfTile = document.createElement('div');
  selfTile.className = 'video-container';
  selfTile.id = 'self-tile';
  selfTile.innerHTML = `
    <div class="call-avatar-large"><img src="${appState.user.avatar || defaultAvatar}"></div>
    <div class="participant-name">Вы</div>
  `;
  $('call-video-grid').appendChild(selfTile);

  callSeconds = 0;const started=performance.now();
  $('call-timer').textContent='00:00';$('mini-call-timer').textContent='00:00';
  if($('arctic-call-quality')) $('arctic-call-quality').textContent='Ожидание участников';
  clearInterval(callTimerInterval);
  callTimerInterval = setInterval(() => {
    callSeconds=Math.max(0,Math.floor((performance.now()-started)/1000));
    const m = String(Math.floor(callSeconds / 60)).padStart(2, '0');
    const s = String(callSeconds % 60).padStart(2, '0');
    const t = `${m}:${s}`;
    if ($('call-timer')) $('call-timer').textContent = t;
    if ($('mini-call-timer')) $('mini-call-timer').textContent = t;
    updateCallQuality();
  }, 1000);
}

let measuringCall=false;
async function updateCallQuality(){
  if(devCall||!isInCall||measuringCall)return;measuringCall=true;const session=callSessionId;
  try{
    const active=[...peers.values()].filter(p=>p.inCall&&p.pc),results=await Promise.all(active.map(async p=>{
      try{const stats=await p.pc.getStats();let rtt=null,loss=null,level=null;
        stats.forEach(s=>{
          if(s.type==='candidate-pair'&&s.state==='succeeded'&&s.nominated&&Number.isFinite(s.currentRoundTripTime))rtt=Math.round(s.currentRoundTripTime*1000);
          if(s.type==='inbound-rtp'&&(s.kind==='audio'||s.mediaType==='audio')){
            if(Number.isFinite(s.packetsReceived)&&Number.isFinite(s.packetsLost)&&s.packetsReceived+s.packetsLost>0)loss=Math.max(0,s.packetsLost)/(s.packetsReceived+Math.max(0,s.packetsLost))*100;
            if(Number.isFinite(s.audioLevel))level=s.audioLevel;
            if(Number.isFinite(s.totalAudioEnergy)&&Number.isFinite(s.totalSamplesDuration)){
              const old=p.arcticAudioSample;if(old&&s.totalSamplesDuration>old.duration)level=Math.sqrt(Math.max(0,s.totalAudioEnergy-old.energy)/(s.totalSamplesDuration-old.duration));
              p.arcticAudioSample={energy:s.totalAudioEnergy,duration:s.totalSamplesDuration};
            }
          }
        });
        if(session===callSessionId&&isInCall){const tile=document.querySelector('[data-peer-ip="'+p.ip+'"]');if(tile)tile.classList.toggle('speaking',level!==null&&level>.035);}
        return {rtt,loss,connected:p.pc.connectionState==='connected'};
      }catch{return {rtt:null,loss:null,connected:false};}
    }));
    if(!isInCall||session!==callSessionId)return;
    const el=$('arctic-call-quality');if(!el)return;
    const connected=results.filter(x=>x.connected),rtts=connected.map(x=>x.rtt).filter(x=>x!==null),losses=connected.map(x=>x.loss).filter(x=>x!==null);
    el.textContent=connected.length ? (connected.length+1)+' на связи'+(rtts.length?' · '+Math.max(...rtts)+' мс':'')+(losses.length?' · потери '+Math.max(...losses).toFixed(1)+'%':'') : 'Ожидание участников';
    el.title='Максимальный измеренный RTT и накопленные потери входящих аудиопакетов';
  }finally{measuringCall=false;}
}
function addParticipantToCall(peer, friendCode, name, avatar) {
  peer.inCall = true;
  peer.friendCode = friendCode || peer.friendCode;
  peer.friendName = name || peer.friendName;
  peer.friendAvatar = avatar || peer.friendAvatar;
  if (groupCall && friendCode) groupCall.participants.add(friendCode);
  renderCallParticipants();
  renderParticipantMuteList();
}

function fillTileWithAvatar(tile, peer) {
  tile.textContent = '';
  const wrap = document.createElement('div');
  wrap.className = 'call-avatar-large';
  const img = document.createElement('img');
  img.src = peer.friendAvatar || defaultAvatar;
  img.onerror = () => { img.src = defaultAvatar; };
  wrap.appendChild(img);
  const name = document.createElement('div');
  name.className = 'participant-name';
  name.textContent = peer.friendName || 'Собеседник';
  tile.appendChild(wrap);
  tile.appendChild(name);
}

function renderCallParticipants() {
  if(devCall)return;
  const grid = $('call-video-grid');
  if (!grid) return;

  Array.from(grid.querySelectorAll('[data-peer-ip]')).forEach(el => {
    const p = peers.get(el.getAttribute('data-peer-ip'));
    if (!p || !p.inCall) el.remove();
  });

  peers.forEach(peer => {
    if (!peer.inCall) return;
    let tile = grid.querySelector(`[data-peer-ip="${peer.ip}"]`);
    if (!tile) {
      tile = document.createElement('div');
      tile.className = 'video-container';
      tile.setAttribute('data-peer-ip', peer.ip);
      fillTileWithAvatar(tile, peer);

      tile.onclick = () => {
        const isFocused = tile.classList.contains('focused');
        document.querySelectorAll('.video-container').forEach(t => t.classList.remove('focused'));
        if (!isFocused) {
          tile.classList.add('focused');
          if (!tile.querySelector('.focus-close-btn')) {
            const closeBtn = document.createElement('button');
            closeBtn.className = 'focus-close-btn';
            closeBtn.textContent = '×';
            closeBtn.onclick = (e) => { e.stopPropagation(); tile.classList.remove('focused'); };
            tile.appendChild(closeBtn);
          }
        }
      };

      grid.appendChild(tile);
    }

    const existingVideo = tile.querySelector('video');
    if ((peer.remoteVideoEnabled !== false || peer.sharingScreen) && peer.remoteStream && peer.remoteStream.getVideoTracks().some(track => track.readyState === 'live')) {
      if (!existingVideo) {
        tile.textContent = '';
        const v = document.createElement('video');
        v.srcObject = peer.remoteStream;
        v.autoplay = true; v.playsInline = true;
        v.style.cssText = 'width:100%; height:100%; object-fit:contain; background:#000;';
        tile.appendChild(v);
        const name = document.createElement('div');
        name.className = 'participant-name';
        name.textContent = peer.friendName || 'Собеседник';
        tile.appendChild(name);
        tile.classList.add('active-speaker');
        tile.classList.toggle('screen-share', !!peer.sharingScreen);
        const shares = grid.querySelectorAll('.screen-share');
        if (peer.sharingScreen && shares.length === 1) {
          if (!tile.querySelector('.focus-close-btn')) {
            const closeBtn = document.createElement('button');
            closeBtn.className = 'focus-close-btn';
            closeBtn.textContent = '×';
            closeBtn.onclick = (e) => { e.stopPropagation(); tile.classList.remove('focused'); };
            tile.appendChild(closeBtn);
          }
        }
      } else if (existingVideo.srcObject !== peer.remoteStream) {
        existingVideo.srcObject = peer.remoteStream;
      }
      tile.classList.toggle('screen-share', !!peer.sharingScreen);
    } else if (!peer.sharingScreen && existingVideo) {
      tile.classList.remove('active-speaker');
      tile.classList.remove('screen-share');
      fillTileWithAvatar(tile, peer);
    }
  });
}

function removeParticipantFromCall(peer) {
  peer.inCall = false;if(devCall)return;
  const tile = document.querySelector(`[data-peer-ip="${peer.ip}"]`);
  if (tile) tile.remove();
  if (groupCall) renderCallParticipants();
  renderParticipantMuteList();
  const anyone = Array.from(peers.values()).some(p => p.inCall);
  if (!anyone && isInCall) endCall(true);
}

function handleRemoteTrack(peer, event) {
  if (event.track.kind === 'video') {
    if (!peer.remoteStream) peer.remoteStream = new MediaStream();
    const incomingStream = event.streams?.[0];
    const tracks = incomingStream ? incomingStream.getVideoTracks() : [event.track];
    tracks.forEach(track => {
      if (!peer.remoteStream.getTracks().some(existing => existing.id === track.id)) peer.remoteStream.addTrack(track);
    });
    peer.remoteVideoEnabled = true;
    event.track.onended = () => {
      if (peer.remoteStream?.getTracks().some(track => track.id === event.track.id)) peer.remoteStream.removeTrack(event.track);
      if (!peer.remoteStream?.getVideoTracks().some(track => track.readyState === 'live')) peer.remoteVideoEnabled = false;
      if (peer.inCall) renderCallParticipants();
    };
    if (peer.inCall) renderCallParticipants();
    return;
  }

  if (event.track.kind === 'audio') {
    let audioEl = peer.remoteAudio;
    if (!audioEl) {
      audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.playsInline = true;
      audioEl.setAttribute('data-peer-audio', peer.ip);
      document.body.appendChild(audioEl);
      peer.remoteAudio = audioEl;
    }
    const stream = event.streams[0] || new MediaStream([event.track]);
    if (audioEl.srcObject !== stream) {
      audioEl.srcObject = stream;
      audioEl.volume = 1.0;
      const p = audioEl.play();
      if (p && p.catch) p.catch(err => console.warn('play failed', err));
    }
    applyVolumeToPeer(peer);
  }
}

function applyVolumeToPeer(peer) {
  if (!peer.remoteAudio) return;
  const key1 = peer.friendCode;
  const key2 = peer.ip;
  const isMutedPeer = callSettings.mutedPeers.has(key1) || callSettings.mutedPeers.has(key2);
  peer.remoteAudio.volume = isMutedPeer||Polish.deafened ? 0 : Math.max(0, Math.min(1, callSettings.masterVolume*Polish.getVolume(key1||key2)));
}

function applyAudioSettings() { peers.forEach(p => applyVolumeToPeer(p)); }

function setMuteUI(muted) {
  $('btn-mute').style.display = muted ? 'none' : 'flex';
  $('btn-unmute').style.display = muted ? 'flex' : 'none';
  const miniBtn = $('mini-btn-mute');
  if (miniBtn) {
    miniBtn.setAttribute('aria-pressed',String(muted));miniBtn.title=muted?'Включить микрофон':'Выключить микрофон';
    miniBtn.querySelector('.icon-unmuted').style.display = muted ? 'none' : 'block';
    miniBtn.querySelector('.icon-muted').style.display = muted ? 'block' : 'none';
  }
}

function toggleMute() {
  if (!isInCall) return;
  isMuted = !isMuted;
  if (localStream) localStream.getAudioTracks().forEach(t => t.enabled = !isMuted);
  setMuteUI(isMuted);$('self-tile')?.classList.toggle('self-muted',isMuted);
}

function openCallSettings() {
  const panel=$('call-settings-panel');if(!panel.classList.contains('hidden')){closeCallSettings();return;}
  $('call-chat-panel').classList.add('hidden');panel.classList.remove('hidden');
  $('master-volume').value = String(Math.round(callSettings.masterVolume * 100));
  $('master-vol-label').textContent = Math.round(callSettings.masterVolume * 100) + '%';
  renderParticipantMuteList();
}
function closeCallSettings() { $('call-settings-panel').classList.add('hidden'); }

function renderParticipantMuteList() {
  if(devCall){renderDevMuteList();return}
  const list = $('participant-mute-list');
  if (!list) return;
  list.innerHTML = '';
  const inCallPeers = Array.from(peers.values()).filter(p => p.inCall);
  if (inCallPeers.length === 0) {
    const e = document.createElement('p');
    e.style.cssText = 'color:#8ca2b3; font-size:0.8rem;';
    e.textContent = 'Пока никого нет';
    list.appendChild(e);
    return;
  }
  inCallPeers.forEach(p => {
    const row = document.createElement('label');
    row.className = 'participant-mute-row';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    const key = p.friendCode || p.ip;
    cb.checked = callSettings.mutedPeers.has(key);
    cb.onchange = () => {
      if (cb.checked) callSettings.mutedPeers.add(key);
      else callSettings.mutedPeers.delete(key);
      applyVolumeToPeer(p);
    };
    const name = document.createElement('span');
    name.textContent = p.friendName || p.ip;
    const av = document.createElement('img');
    av.src = p.friendAvatar || defaultAvatar;
    av.className = 'participant-mute-avatar';
    row.appendChild(av); row.appendChild(name); row.appendChild(cb);
    list.appendChild(row);list.appendChild(Polish.volumeControl(key,()=>applyVolumeToPeer(p)));
  });
}

function minimizeCall() {
  if(!isInCall)return;
  $('call-settings-panel').classList.add('hidden');$('call-chat-panel').classList.add('hidden');
  BloopScenes.show('mini');requestAnimationFrame(Polish.clampMini);
  $('mini-call-title').textContent = callTitle || 'Звонок';
  $('mini-call-timer').textContent = $('call-timer').textContent || '00:00';
  setMuteUI(isMuted);
}
function expandCall() {
  if(isInCall)BloopScenes.show('call');
}

function setupMiniCallDrag() {
  const mini = $('mini-call');
  const handle = $('mini-drag-handle');
  if (!mini || !handle) return;
  let dragging = false;
  let offset = { x: 0, y: 0 };
  handle.addEventListener('mousedown', (e) => {
    dragging = true;
    const rect = mini.getBoundingClientRect();
    offset.x = e.clientX - rect.left;
    offset.y = e.clientY - rect.top;
    mini.style.bottom = 'auto'; mini.style.right = 'auto';
    mini.style.left = rect.left + 'px'; mini.style.top = rect.top + 'px';
    e.preventDefault();
  });
  document.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const w = mini.offsetWidth, h = mini.offsetHeight;
    mini.style.left = Math.max(0, Math.min(window.innerWidth - w, e.clientX - offset.x)) + 'px';
    mini.style.top = Math.max(0, Math.min(window.innerHeight - h, e.clientY - offset.y)) + 'px';
  });
  document.addEventListener('mouseup', () => { dragging = false; });
  window.addEventListener('blur',()=>{dragging=false});
  window.addEventListener('resize',Polish.clampMini);
}

function isCallChatOpen() {
  const p = $('call-chat-panel');
  return p && !p.classList.contains('hidden');
}

function toggleCallChat() {
  const panel = $('call-chat-panel');
  if (!panel) return;
  if (isCallChatOpen()) panel.classList.add('hidden');
  else {
    $('call-settings-panel').classList.add('hidden');panel.classList.remove('hidden');
    renderCallChatMessages();
    setTimeout(() => {if(isInCall&&isCallChatOpen()&&BloopScenes.current==='call')$('call-chat-input').focus()}, 50);
  }
}

function renderCallChatMessages() {
  const list = $('call-chat-messages');
  if (!list) return;
  list.innerHTML = '';
  callChatMessages.forEach(m => {
    const row = document.createElement('div');
    row.className = `mini-chat-msg ${m.sender === 'me' ? 'mine' : ''}`;
    if (m.sender !== 'me' && m.fromName) {
      const sender = document.createElement('div');
      sender.className = 'mini-chat-sender';
      sender.textContent = m.fromName;
      row.appendChild(sender);
    }
    const txt = document.createElement('div');
    txt.textContent = m.text;
    row.appendChild(txt);
    list.appendChild(row);
  });
  list.scrollTop = list.scrollHeight;
}

function sendCallChatMessage() {
  const input = $('call-chat-input');
  const text = input.value.trim();
  if (!text) return;
  if (!isInCall) return;

  const msg = { id: genMsgId(), sender: 'me', text, fromCode: appState.user.friendCode, fromName: appState.user.nickname, timestamp: Date.now() };
  callChatMessages.push(msg);

  const payload = { type: 'call_chat_message', id: msg.id, text, fromCode: msg.fromCode, fromName: msg.fromName, timestamp: msg.timestamp };
  if(!devCall)peers.forEach(p => { if (p.inCall && p.dataChannel?.readyState === 'open') sendOverChannel(p, payload); });

  input.value = '';
  renderCallChatMessages();
}

async function toggleScreenShare() {
  const btnShare = $('btn-share-screen');
  const btnStop = $('btn-stop-share');
  if(btnShare.disabled)return;

  if (screenStream) {
    const oldStream = screenStream;
    for (const peer of peers.values()) {
      if (!peer.inCall || !peer.pc) continue;
      const sender = peer.screenSender || getVideoSender(peer);
      const restoreTrack = peer.preScreenTrack?.readyState === 'live' ? peer.preScreenTrack : null;
      if (sender) await sender.replaceTrack(restoreTrack).catch(() => {});
      peer.screenSender = null;
      peer.screenTrack = null;
      peer.preScreenTrack = null;
      sendOverChannel(peer, { type: 'screen_share_stopped', from: appState.user.friendCode });
      sendOverChannel(peer, { type: 'camera_state', enabled: !!restoreTrack });
    }
    oldStream.getTracks().forEach(track => track.stop());
    screenStream = null;
    btnShare.style.display = 'flex';
    btnStop.style.display = 'none';
    $('my-screen-container')?.remove();
    return;
  }

  try {
    if(!isInCall)return showToast('Сначала начни звонок');
    btnShare.disabled=true;
    const session=callSessionId,captured=await navigator.mediaDevices.getDisplayMedia({video:{width:{ideal:1920,max:1920},height:{ideal:1080,max:1080},frameRate:{ideal:30,max:30}},audio:false});
    if(!isInCall||session!==callSessionId){captured.getTracks().forEach(t=>t.stop());return;}screenStream=captured;
    const track = screenStream.getVideoTracks()[0];
    if(!track)throw new Error('Нет видеопотока');
    track.contentHint='detail';

    const vc = document.createElement('div');
    vc.className = 'video-container screen-share';
    vc.id = 'my-screen-container';
    const v = document.createElement('video');
    v.srcObject = screenStream;
    v.autoplay = true; v.playsInline = true; v.muted = true;
    v.style.cssText = 'width:100%; height:100%; object-fit:contain; background:#000;';
    vc.appendChild(v);
    const lbl = document.createElement('div');
    lbl.className = 'participant-name';
    lbl.textContent = 'Ваш экран';
    vc.appendChild(lbl);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'focus-close-btn';
    closeBtn.textContent = '×';
    closeBtn.onclick = (e) => { e.stopPropagation(); vc.classList.remove('focused'); };
    vc.appendChild(closeBtn);
    vc.onclick=()=>{const on=!vc.classList.contains('focused');$('call-video-grid').querySelectorAll('.focused').forEach(t=>t.classList.remove('focused'));vc.classList.toggle('focused',on)};
    $('call-video-grid').prepend(vc);

    btnShare.style.display = 'none';
    btnStop.style.display = 'flex';
    track.onended = () => { if (screenStream) toggleScreenShare(); };

    for (const peer of peers.values()) {
      if (!peer.inCall || !peer.pc) continue;
      let sender = getVideoSender(peer);
      const needsNegotiation = !sender;
      if (sender) {
        peer.preScreenTrack = sender.track?.kind === 'video' ? sender.track : null;
        peer.screenSender = sender;
        await sender.replaceTrack(track);
      } else {
        sender = peer.pc.addTrack(track, screenStream);
        peer.screenSender = sender;
      }
      peer.screenTrack = track;
      sendOverChannel(peer, { type: 'screen_share_started', from: appState.user.friendCode });
      sendOverChannel(peer, { type: 'camera_state', enabled: true });
      if (needsNegotiation) {
        const offer = await peer.pc.createOffer();
        await peer.pc.setLocalDescription(offer);
        signalSend(peer.ip, JSON.stringify({ type: 'offer', sdp: offer, isRenegotiation: true, from: appState.user.friendCode }));
      }
    }
  } catch (e) {
    console.error('share error', e);
    if (screenStream) { screenStream.getTracks().forEach(track => track.stop()); screenStream = null; }
    $('my-screen-container')?.remove();
    btnShare.style.display = 'flex';
    btnStop.style.display = 'none';
    showToast(e?.name === 'NotAllowedError' ? 'Доступ к демонстрации экрана отменён' : 'Не удалось начать демонстрацию экрана');
  }finally{btnShare.disabled=false}
}

function copyCallLink() {
  const text = `bloop://call/${appState.user.friendCode}`;
  let ok = false;
  if (window.api?.writeClipboard) ok = window.api.writeClipboard(text);
  if (!ok && navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
  showToast('Ссылка скопирована');
}
window.copyCallLink = copyCallLink;

/* ============================================================
   ОБЫЧНЫЕ СООБЩЕНИЯ (E2EE)
   ============================================================ */
const outboxLocks=new Set();
function deliveryLabel(m){
 const states=Object.values(m.delivery||{});if(!states.length)return '';
 if(states.every(s=>s==='delivered'))return 'Доставлено';
 if(states.includes('queued'))return 'В очереди · '+states.filter(s=>s!=='queued').length+'/'+states.length;
 return 'Отправлено';
}
function refreshDelivery(m){const el=$('delivery-'+m.id);if(el)el.textContent=deliveryLabel(m)}
async function flushPeerOutbox(peer){
 if(!peer?.friendCode||peer.dataChannel?.readyState!=='open'||outboxLocks.has(peer.friendCode))return;
 const code=peer.friendCode;outboxLocks.add(code);
 try{for(const contact of appState.contacts){
 if(contact.type==='group'&&contact.ownerCode===appState.user.friendCode&&contact.members.includes(code))sendOverChannel(peer,groupAnnouncement(contact));
 for(const msg of (contact.history||[])){
  if(msg.sender!=='me'||msg.msgType!=='text'||msg.delivery?.[code]!=='queued')continue;
  const pass=contact.type==='group'?contact.id:[appState.user.friendCode,code].sort().join('');
  const key=await E2EE.getKey(pass),encrypted=await E2EE.encrypt(msg.text,key);
  if(!sendOverChannel(peer,{type:'text',id:msg.id,text:encrypted,msgType:'text',from:appState.user.friendCode,fromName:appState.user.nickname,groupId:contact.type==='group'?contact.id:null,createdAt:msg.createdAt}))return;
  if(msg.delivery[code]!=='delivered')msg.delivery[code]='sent';saveStateToStorage();refreshDelivery(msg);
 }}
 }catch(e){console.warn('Outbox:',e)}finally{outboxLocks.delete(code)}
}
function flushAllOutbox(){
 for(const peer of peers.values())flushPeerOutbox(peer);
 const targets=new Set();
 for(const c of appState.contacts)for(const m of c.history||[])for(const [code,s] of Object.entries(m.delivery||{}))if(s==='queued')targets.add(code);
 for(const code of [...targets].slice(0,3)){const c=groupMemberContact(code);if(c&&Date.now()-(connectionAttempts.get(code)||0)>45000){connectionAttempts.set(code,Date.now());ensureContactConnected(c,null,true)}}
}
async function sendMessage() {
  const input = $('chat-input');
  const text = input.value.trim();
  if(!text)return;
  if(text.length>16000)return showToast('Сообщение слишком длинное (максимум 16000 символов)');
  const contact = appState.contacts.find(c => c.id === appState.activeContactId);
  if (!contact) return;

  if (editingMsgId) {
    const msg = contact.history.find(m => m.id === editingMsgId);
    if (msg) {
      const oldText=msg.text,oldEdited=msg.edited;msg.text=text;msg.edited=true;
      if(!saveStateToStorage()){msg.text=oldText;msg.edited=oldEdited;return showToast('Не удалось сохранить изменение');}
      updateMessageUI(msg);cancelEditMessage();

      const pass = contact.type === 'group' ? contact.id : [appState.user.friendCode, contact.friendCode].sort().join('');
      const key = await E2EE.getKey(pass);
      const encText = await E2EE.encrypt(text, key);

      const payload = { type: 'message_edit', msgId: msg.id, newText: encText, from: appState.user.friendCode, groupId: contact.type === 'group' ? contact.id : null };
      if (contact.type === 'peer' && contact.ip) {
        const p = peers.get(contact.ip);
        if (p) sendOverChannel(p, payload);
      } else if (contact.type === 'group') {
        contact.members.forEach(fc => {
          const m = appState.contacts.find(x => x.type === 'peer' && x.friendCode === fc);
          if (m?.ip) { const p = peers.get(m.ip); if (p) sendOverChannel(p, payload); }
        });
      }
    }
    return;
  }


  const recipients=contact.type==='group'?contact.members:contact.type==='peer'?[contact.friendCode]:[];
  if(!recipients.length)return;
  const msg={id:genMsgId(),sender:'me',text,msgType:'text',createdAt:Date.now(),delivery:Object.fromEntries(recipients.map(code=>[code,'queued']))};
  contact.history.push(msg);const previousDraft=contact.polishDraft;contact.polishDraft='';
  if(!saveStateToStorage()){contact.history.pop();contact.polishDraft=previousDraft;return showToast('Не удалось сохранить сообщение. Проверь свободное место.');}
  appendMessageToDOM(msg, contact);
  input.value = '';
  autoResizeInput();

  for(const code of recipients){const c=groupMemberContact(code);if(c)ensureContactConnected(c,null,true)}
  flushAllOutbox();
}

async function sendFile(file) {
  const contact = appState.contacts.find(c => c.id === appState.activeContactId);
  if (!contact) return;
  if(!/^(image|video)\//.test(file.type)||file.size<1||Math.ceil(file.size/CHUNK_SIZE)>8192)return showToast('Поддерживаются фото и видео до 128 МиБ');

  let targets = [];
  if (contact.type === 'group') {
    contact.members.forEach(fc => {
      const m = appState.contacts.find(c => c.type === 'peer' && c.friendCode === fc);
      if (m?.ip) { const p = peers.get(m.ip); if (p) targets.push(p); }
    });
  } else if (contact.type === 'peer' && contact.ip) {
    const p = peers.get(contact.ip);
    if (p) targets.push(p);
  }

  targets=targets.filter(p=>p.dataChannel?.readyState==='open');
  const expected=contact.type==='group'?contact.members.length:1;
  if(targets.length!==expected||!targets.length)return showToast('Для отправки файла все получатели должны быть на связи');
  const msgType = file.type.startsWith('video') ? 'video' : 'image';
  const buffer = await file.arrayBuffer();

  let localUrl = URL.createObjectURL(file);
  if (window.api?.saveMedia) {
    try {
      const ext = file.name.split('.').pop() || 'bin';
      localUrl = await window.api.saveMedia(buffer, ext);
    } catch (e) { console.error('Ошибка сохранения файла на диск', e); }
  }

  if(!appState.contacts.includes(contact))return;
  if(targets.some(p=>p.dataChannel?.readyState!=='open'))return showToast('Передача отменена: соединение потеряно');
  const msg = { id: genMsgId(), sender: 'me', text: localUrl, msgType,createdAt:Date.now() };
  contact.history.push(msg);
  if(!saveStateToStorage()){contact.history.pop();return showToast('Не удалось сохранить файл в истории');}
  appendMessageToDOM(msg, contact);

  if (contact.type === 'ai') return;

  const fileId = msg.id;
  const totalChunks = Math.ceil(buffer.byteLength / CHUNK_SIZE);

  for (const peer of targets) {
    if(!sendOverChannel(peer, { type: 'file_start', fileId, totalChunks, mime: file.type, filename: file.name, sender: appState.user.nickname, from: appState.user.friendCode, groupId: contact.type === 'group' ? contact.id : null }))return showToast('Не удалось начать передачу файла');
  }

  for (let i = 0; i < totalChunks; i++) {
    const chunk = buffer.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
    let binary = '';
    const bytes = new Uint8Array(chunk);
    for (let j = 0; j < bytes.byteLength; j++) binary += String.fromCharCode(bytes[j]);
    const base64 = btoa(binary);

    for (const peer of targets) {
      if(!sendOverChannel(peer, { type: 'file_chunk', fileId, index: i, data: base64 }))return showToast('Передача прервана');
      const deadline=Date.now()+15000;
      while (peer.dataChannel?.readyState==='open' && peer.dataChannel.bufferedAmount > 512 * 1024 && Date.now()<deadline) {
        await new Promise(r => setTimeout(r, 20));
      }
      if(peer.dataChannel?.readyState!=='open'||peer.dataChannel.bufferedAmount>512*1024)return showToast('Передача прервана: соединение недоступно');
    }
  }

  for (const peer of targets) {
    if(!sendOverChannel(peer, { type: 'file_end', fileId, from: appState.user.friendCode, groupId: contact.type === 'group' ? contact.id : null }))return showToast('Передача прервана');
  }
}

/* ============================================================
   ОСТАЛЬНЫЕ УТИЛИТЫ И UI
   ============================================================ */
function replyAI(contact) {
  const a = ['Привет! Я Bloop AI.', 'Расскажи подробнее.', 'Понял 🎮', 'Круто!', 'Найди друга по нику и добавь его в контакты.'];
  const r = a[Math.floor(Math.random() * a.length)];
  setTimeout(() => {
    const msg = { id: genMsgId(), sender: 'them', text: r, msgType: 'text' };
    contact.history.push(msg);
    if (contact.id === appState.activeContactId) appendMessageToDOM(msg, contact);
    saveStateToStorage();
  }, 600);
}

function showToast(message) {
  const c = $('toast-container');
  if (!c) return;
  Polish.toast(c,String(message));
}

function hardReset() {
  Polish.disableDrafts();localStorage.removeItem('bloop_state');
  localStorage.removeItem('bloop_binds');
  localStorage.removeItem('bloop_theme');
  localStorage.removeItem('bloop_grad_color');
  sessionStorage.clear();
  window.location.reload();
}

function loadStateFromStorage() {
  appState.outgoingFriendRequests={};appState.callbackOutbox=[];appState.missedCalls=[];
  const saved = localStorage.getItem('bloop_state');
  if (saved) {
    const parsed = safeParse(saved);
    if (parsed) {
      appState=parsed;appState.callbackOutbox=Array.isArray(appState.callbackOutbox)?appState.callbackOutbox:[];appState.missedCalls=Array.isArray(appState.missedCalls)?appState.missedCalls:[];if(!appState.outgoingFriendRequests||typeof appState.outgoingFriendRequests!=='object')appState.outgoingFriendRequests={};
      const removedLegacyCallHistory = Object.prototype.hasOwnProperty.call(appState, 'callHistory');
      delete appState.callHistory; // История звонков не является отдельным разделом приложения.
      appState.activeTab = appState.activeTab === 'groups' ? 'groups' : 'contacts';
      if (!Array.isArray(appState.contacts)) appState.contacts = [];
      appState.incomingRequests=[];appState.outgoingFriendRequests={};
      if (!appState.user) appState.user = { nickname: '', desc: '', avatar: defaultAvatar, banner: '', friendCode: generateFriendCode(), isRegistered: false };
      if (!appState.user.friendCode) appState.user.friendCode = generateFriendCode();
      if (!appState.user.avatar) appState.user.avatar = defaultAvatar;
      delete appState.user.cloudUsername;delete appState.user.legacyFriendCode;for(const c of appState.contacts){delete c.cloud;delete c.cloudUsername;delete c.cloudOnline;delete c.cloudRemoved;}
      // Плейсхолдеры не сохраняются, но на всякий случай вычистим
      appState.contacts = appState.contacts.filter(c => !c.isPlaceholder);
      appState.contacts.forEach(c => {
        if (!Array.isArray(c.history)) c.history = [];
        c.history.forEach(m => { if (!m.id) m.id = genMsgId(); });
      });
      if (removedLegacyCallHistory) saveStateToStorage();
    } else { hardReset(); return; }
  } else {
    appState.user.friendCode = generateFriendCode();
    appState.contacts = [];
    saveStateToStorage();
  }
}

function saveStateToStorage() {
  try {
    const toSave = {
      ...appState,
      contacts: appState.contacts.filter(c => !c.isPlaceholder)
    };
    localStorage.setItem('bloop_state', JSON.stringify(toSave));return true;
  }catch(e){console.warn('Storage:',e);return false}
}

function updateProfileUI() {
  if ($('main-player-name')) $('main-player-name').textContent = appState.user.nickname || 'Профиль';
  if($('arctic-local-code'))$('arctic-local-code').textContent='Локальный профиль';
  if ($('main-player-avatar')) $('main-player-avatar').innerHTML = `<img src="${appState.user.avatar || defaultAvatar}">`;
  renderFriendRequests();
}

function openModal(id) { $(id)?.classList.add('active'); }
function closeModal(id) { $(id)?.classList.remove('active'); }

function openCropper(imageSrc, target, type = 'avatar') {
  currentAvatarTarget = target;
  cropType = type;
  if(cropperInstance)cropperInstance.destroy();
  cropperInstance=null;
  const img=new Image(), preview=$('arctic-crop-preview'),save=$('btn-save-crop');
  const sliders=['arctic-crop-zoom','arctic-crop-x','arctic-crop-y'].map($);
  sliders.forEach((el,i)=>el.value=i===0?'1':'.5');
  const aspect=type==='banner'?3:type==='wallpaper'?16/9:1;
  preview.width=480;preview.height=Math.round(480/aspect);save.disabled=true;openModal('avatar-crop-modal');
  function draw(canvas,w,h){
    canvas.width=w;canvas.height=h;
    const zoom=Number(sliders[0].value),sw=Math.min(img.naturalWidth,img.naturalHeight*(w/h))/zoom,sh=sw/(w/h);
    const sx=(img.naturalWidth-sw)*Number(sliders[1].value),sy=(img.naturalHeight-sh)*Number(sliders[2].value);
    canvas.getContext('2d').drawImage(img,sx,sy,sw,sh,0,0,w,h);return canvas;
  }
  const redraw=()=>{if(img.naturalWidth)draw(preview,480,Math.round(480/aspect));};
  const controller={getCroppedCanvas({width,height}){return draw(document.createElement('canvas'),width,height);},destroy(){sliders.forEach(el=>el.oninput=null);img.onload=null;img.onerror=null;}};
  cropperInstance=controller;sliders.forEach(el=>el.oninput=redraw);
  img.onload=()=>{if(cropperInstance!==controller)return;redraw();save.disabled=false;};
  img.onerror=()=>{showToast('Не удалось открыть изображение');closeModal('avatar-crop-modal');};img.src=imageSrc;
}

const BLOOP_RELEASES = [
 {id:'2.0.6',version:'2.0.6',label:'Релиз',tag:'FLOW MOTION',title:'Bloop 2.0.6',date:'Характер движения',summary:'Единая система анимаций Frost Classic, аккуратные подсказки, переходы чатов и настройка интенсивности.',changes:['Переходы между чатами и разделами настроек, плавная линия вкладок.','Выразительный и спокойный режимы движения, понятные подсказки действий.','Более мягкое появление и исчезновение окон, доработка ледяного перехода.','Оригинальный фон, айсберг и сетевая логика сохранены.']},
 {id:'2.0.5',version:'2.0.5',label:'Релиз',tag:'FLOW',title:'Bloop 2.0.5',date:'Мелочи, которые важны',summary:'Закрепление чатов, разделители дат, быстрые действия, звук под рукой и надёжнее мини-звонок.',changes:['Закреплённые контакты и группы сохраняются в профиле.','Даты в переписке и компактное меню сообщения по наведению.','Входящий звук переключается из полного и мини-звонка.','Уведомления не дублируются, таймер звонка устойчив к задержкам и мини-плашка не уходит за окно.']},
 {id:'2.0.4',version:'2.0.4',label:'Релиз',tag:'FLOW',title:'Bloop 2.0.4',date:'Полировка Flow',summary:'Черновики после перезапуска и более аккуратная обработка передачи файлов.',changes:['Черновики сохраняются при повторном запуске, полный сброс не восстанавливает удалённые данные.','Перед отправкой файла проверяются активные соединения, зависшие входящие передачи удаляются.','Тестируется загрузка сохранённого черновика.']},
 {id:'2.0.3',version:'2.0.3',label:'Релиз',tag:'FLOW',title:'Bloop 2.0.3',date:'Удобство и движение',summary:'Frost Classic без редизайна: аккуратные микровзаимодействия, новые функции чата и управления звуком.',changes:['Черновики, непрочитанные, поиск по чату и кнопка возврата к последним сообщениям.','Копирование текста, быстрые клавиши, индивидуальная громкость и отключение входящего звука.','Анимации новых сообщений и панелей, понятные состояния элементов.','Защита от неполных файлов, сохранение времени при редактировании и исправление повторного бинда.']},
 {id:'2.0.2',version:'2.0.2',label:'Релиз',tag:'CLASSIC',title:'Bloop 2.0.2',date:'Возвращение Frost',summary:'Интерфейс и механики из 1.7.4, новые мягкие отражения воды без сетки.',changes:['Восстановлен исходный срез Frost перед обновлением Depth.','Сетчатая текстура и клеточный WebGL-шейдер заменены мягкими раздельными водными бликами.','Сохранены айсберг, ледяные переходы, Radmin, DEV и обновления.','Улучшены локальные эффекты без глобального свечения курсора.']}, 
 {id:'2.0.1',version:'2.0.1',label:'Релиз',tag:'GLACIER',title:'Bloop 2.0.1',date:'Детализация льда и воды',summary:'Развитие North: более сложная ледяная кромка, внутренние слои льда, отражения на воде и глубокое окружение.',changes:['Неровная ледяная стена с мелкими сколами, гранями и внутренними прожилками.','Мягкие отражения у поверхности воды и многослойный дальний рельеф.','Согласованные материалы кнопок, чатов и звонка.','Без фотографий, пузырьков, WebGL и изменений сети.']},
 {id:'2.0.0',version:'2.0.0',label:'Релиз',tag:'NORTH',title:'Bloop 2.0.0',date:'Север',summary:'Единый графический стиль: ледяная стена, северный свет, спокойные матовые панели.',changes:['Полностью заменено оформление окружения, без фотографий, WebGL и имитации пузырьков.','Главная сцена, звонок, настройки, профиль и сообщения оформлены в одной системе.','Сохранены сетевые функции, DEV, черновики, громкость и автообновление.','Добавлены проверки границ главной сцены и сохранение тестовых кадров.']},
 {id:'1.9.1',version:'1.9.1',label:'Релиз',tag:'ABYSS',title:'Bloop 1.9.1',date:'Полировка композиции',summary:'Контраст ледяной пещеры и пропорции карточек звонка приближены к референсу.',changes:['Исправлен конфликт со старым затемнением ледяной стены.','Соотношение большой и боковой областей звонка приближено к 2:1.','Добавлено сохранение реальных тестовых кадров интерфейса в сборке.']},
 {id:'1.9.0',version:'1.9.0',label:'Релиз',tag:'ABYSS',title:'Bloop 1.9.0',date:'Ледяная глубина',summary:'Материалы из утверждённых референсов, новая оптика и отдельная ледяная пещера звонка.',changes:['Текстуры настоящего визуального референса вместо линий и многоугольников.','Динамическое преломление фактуры воды, объёмные лучи, пузырьки и внутренний свет льда.','Стеклянные панели, отдельная сцена звонка, большой собеседник и компактный док.','Статические материалы при отключённых эффектах. Сохранены Radmin, чаты и DEV.']},
 {id:'1.8.1',version:'1.8.1',label:'Релиз',tag:'DEPTH',title:'Bloop 1.8.1',date:'Проверка удобства',summary:'Полировка большого обновления Depth и тесты реального интерфейса.',changes:['Редактирование корректно активирует отправку.','Панели звонка закрываются при сворачивании.','Проверки черновиков, избранного, поиска и DEV-звонка в Electron.']},
 {id:'1.8.0',version:'1.8.0',label:'Релиз',tag:'DEPTH',title:'Bloop 1.8.0',date:'Глубина',summary:'Улучшения чатов, звонков, управления и живой арктической среды.',changes:['Три режима освещения и три уровня эффектов.','Избранные чаты, черновики, непрочитанные, поиск и быстрые действия.','Индивидуальная громкость, отключение входящего звука и выбор качества демонстрации.','Новые эффекты отправки, даты, активные состояния, клавиатурные сокращения.']},

 {id:'1.7.4',version:'1.7.4',label:'Релиз',tag:'FROST',title:'Bloop 1.7.4',date:'Ледяной переход',summary:'Независимые сцены, замерзание стекла при переходе и более ясные элементы звонка.',changes:['Главный интерфейс полностью отключён при полноэкранном звонке.','Иней закрывает сцену перед переключением и тает после него.','Сворачивание не сбрасывает таймер или медиапотоки.','Уточнены состояния кнопок, чат и настройки открываются отдельно.']},
 {id:'1.7.3',version:'1.7.3',label:'Релиз',tag:'LIVING WATER',title:'Bloop 1.7.3',date:'Живая вода и лёд',summary:'Динамические водяные преломления, свет внутри айсберга и локальные реакции интерфейса.',changes:['Анимируемая водяная каустика с GPU и CSS-резервом.','Свет перемещается внутри ледяной стены, её форма сохраняется.','Разные реакции карточек, кнопок, сообщений и поля ввода.','Ограничена частота отрисовки, эффекты останавливаются в фоне.']},
 {id:'1.7.2',version:'1.7.2',label:'Релиз',tag:'GLACIAL',title:'Bloop 1.7.2',date:'Восстановление референса',summary:'Цельная ледяная боковая стена, мягкие подводные лучи и обновлённая композиция.',changes:['Айсберг теперь занимает всю боковую панель, а не узкую полоску.','Убрана прямоугольная рамка бокового меню.','Каустика приглушена и сосредоточена у поверхности.','Масштаб профилей, кнопок и сообщений приведён к референсу.']},
 {id:'1.7.1',version:'1.7.1',label:'Релиз',tag:'GLACIAL',title:'Bloop 1.7.1',date:'Полировка нового интерфейса',summary:'Исправлена изоляция экрана звонка, добавлена проверка компоновки Electron.',changes:['Плавный световой перелив на стеклянных элементах без слежения за курсором.','Защита от повторного запуска захвата камеры и экрана.','Проверка фиксированной сетки при разных размерах окна.']},
 {id:'1.7.0',version:'1.7.0',label:'Релиз',tag:'GLACIAL',title:'Bloop 1.7.0',date:'Новый дизайн',summary:'Стеклянный интерфейс, световая сцена и фиксированная сетка звонка.',changes:['Вода, цельная ледяная форма вдоль края, каустика и световые переливы.','Звонок без прокрутки с большой областью демонстрации.','Камера и чат в панели управления.','Удалено свечение курсора. Radmin и DEV сохранены.']},
 {id:'1.6.0',version:'1.6.0',label:'Релиз',tag:'RADMIN',title:'Bloop 1.6.0',date:'Частная сеть',summary:'Bloop работает через общую закрытую сеть Radmin VPN. Облачная регистрация и ручной поиск по коду удалены.',changes:['Автоматическое обнаружение участников через VPN-адаптер.','Сохранение чатов и профилей, группы и голосовые звонки без отдельного хоста.','Индикация подключения и автоматическое восстановление.','Сохранены DEV-режим, вода, эффекты и автообновление.']},
 {id:'1.5.0',version:'1.5.0',label:'Релиз',tag:'ARCTIC',title:'Bloop 1.5.0',date:'Каталог и оптика',summary:'Подготовлено подключение глобального каталога; улучшены отражения льда и курсора.',changes:['Сетевой аккаунт и поиск по уникальному @юзернейму после развёртывания сервера.','Серверные заявки в друзья и запросы перезвонить.','Оптимизированная частота синхронизации для четырёх пользователей.','Движущийся свет, переливы на гранях льда и мягкий отклик на курсор.']},
  {id:'1.4.0',version:'1.4.0',label:'Релиз',tag:'ARCTIC',title:'Bloop 1.4.0',date:'Доступность и DEV',summary:'Работа в трее, запросы перезвонить, адрес профиля и локальный тест звонка.',changes:['При закрытии окна Bloop может оставаться на связи; автозапуск включается отдельно.','Интернет-маршрут предпочтителен; LAN остаётся резервом.','Запросы перезвонить хранятся локально до встречи двух клиентов в сети.','DEV-предпросмотр звонка и выбор экрана или окна.','Упрощён профиль, улучшена водная сцена.']},
  {id:'1.3.0',version:'1.3.0',label:'Релиз',tag:'ARCTIC',title:'Bloop 1.3.0',date:'Связь без ручного IP',summary:'Экспериментальный интернет-поиск по коду и обновлённая арктическая сцена.',changes:['Поиск по полному коду через бесплатный PeerServer; LAN остаётся резервным вариантом.','Автоматическое подключение к сохранённым друзьям и фильтр контактов.','Локальная очередь текстовых сообщений, отметки отправки и доставки.','Улучшены световые эффекты и добавлен режим снижения нагрузки.']},
  {id:'1.2.0',version:'1.2.0',label:'Релиз',tag:'ARCTIC',title:'Bloop 1.2.0',date:'Интерфейс и связь',summary:'Быстрый запуск без заставки, новая повседневная компоновка и улучшения общения.',changes:['Мгновенный вход и локальное редактирование аватарок.','Группы передаются друзьям при соединении.','Статусы контактов и реальные показатели WebRTC в звонке.','Демонстрация экрана больше не перекрывает весь интерфейс автоматически.']},
  { id: '1.1.0', version: '1.1.0', label: 'Релиз', tag: 'ARCTIC', title: 'Bloop 1.1.0 Arctic', date: 'Новый визуальный слой', summary: 'Новая арктическая сцена и интерфейс; существующие профили и сетевой движок сохранены.', changes: ['Погружение с поверхности воды и новая ледяная стена.', 'Переработаны профиль, контакты, группы, чат, звонки и настройки.', 'Поиск по имени и коду друга в доступной сети.', 'Анимации с учётом системного режима уменьшенного движения.'] },
  { id: '1.0.1', version: '1.0.1', label: 'Релиз', tag: 'UPDATE', title: 'Bloop 1.0.1', date: 'Исправление обновлений', summary: 'Технический выпуск: внешний вид и связь пока не изменены.', changes: ['Фактическая версия приложения вместо статического текста.', 'Проверка обновлений через публичный стабильный канал GitHub.', 'Кнопка установки загруженного обновления.'] },
  { id: '1.0.0-beta.1', version: '1.0.0-beta.1', label: 'Релиз', tag: 'BETA', title: 'Bloop 1.0.0-beta.1', date: 'Автоматическая сборка', summary: 'Проверка публикации установщика.', changes: ['Автоматическая сборка и публикация через GitHub Actions.'] },
  { id: '1.0.0-beta', version: '1.0.0-beta.0', label: 'Релиз', tag: 'BETA', title: 'Bloop 1.0.0 Beta', date: 'Первый публичный бета-релиз', summary: 'Базовая версия мессенджера для тестирования в локальной сети и общей VPN-сети.', changes: ['Чаты, контакты и группы.', 'Голосовые и видеозвонки, групповые звонки и демонстрация экрана.', 'Автоматическое обнаружение пользователей в локальной сети.', 'Добавлена страница истории обновлений и инфраструктура проверки релизов. Источник GitHub нужно настроить перед публикацией.'] }
];
let installedBloopVersion = '';
function renderReleaseHistory() {
  const strip = $('release-strip');
  if (!strip) return;
  strip.innerHTML = '';
  BLOOP_RELEASES.forEach((release, index) => {
    const button = document.createElement('button');
    button.className = 'release-chip' + (index === 0 ? ' active' : '');
    button.dataset.release = release.id;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', index === 0 ? 'true' : 'false');
    const version = document.createElement('span'); version.textContent = release.version;
    const label = document.createElement('small'); label.textContent = release.version === installedBloopVersion ? 'Установлена' : release.label;
    button.append(version, label);
    button.addEventListener('click', () => selectRelease(release.id));
    strip.appendChild(button);
  });
  selectRelease(BLOOP_RELEASES[0].id);
}
function selectRelease(id) {
  const release = BLOOP_RELEASES.find(item => item.id === id);
  if (!release) return;
  document.querySelectorAll('.release-chip').forEach(button => {
    const active = button.dataset.release === id;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  const details = $('release-details');
  if (!details) return;
  details.replaceChildren();
  const meta = document.createElement('div'); meta.className = 'release-details-meta';
  const tag = document.createElement('span'); tag.className = 'release-tag'; tag.textContent = release.tag;
  const date = document.createElement('span'); date.textContent = release.date; meta.append(tag, date);
  const heading = document.createElement('h3'); heading.textContent = release.title;
  const summary = document.createElement('p'); summary.textContent = release.summary;
  const list = document.createElement('ul');
  release.changes.forEach(change => { const li = document.createElement('li'); li.textContent = change; list.appendChild(li); });
  details.append(meta, heading, summary, list);
}
function setUpdateStatus(text) {
  const el = $('updates-status'); if (el) el.textContent = text;
}
function switchSettingsTab(tabId) {
  const changed=!$('settings-tab-'+tabId)?.classList.contains('active');
  document.querySelectorAll('.settings-tab').forEach(t => {
    if (t.dataset.tab === tabId) t.classList.add('active');
    else t.classList.remove('active');
  });
  document.querySelectorAll('.settings-pane').forEach(p => {
    if (p.id === `settings-tab-${tabId}`) p.classList.add('active');
    else p.classList.remove('active');
  });
  if(changed)BloopMotion.settingsChanged(tabId);
}

function openUserProfile() {
  $('profile-public-address').textContent='Профиль на этом устройстве';$('profile-storage-note').textContent='Radmin VPN';
  $('profile-nickname').textContent = appState.user.nickname || 'Гость';
  $('profile-description').textContent = appState.user.desc || 'Описание отсутствует';

  const bannerEl = $('profile-banner');
  if (appState.user.banner) {
    bannerEl.style.backgroundImage = `url(${appState.user.banner})`;
    bannerEl.style.backgroundSize = 'cover';
    bannerEl.style.backgroundPosition = 'center';
  } else {
    bannerEl.style.backgroundImage = 'none';
    bannerEl.style.background = defaultBanner;
  }

  $('profile-avatar').innerHTML = `<img src="${appState.user.avatar || defaultAvatar}">`;

  const friends = appState.contacts.filter(c => c.type === 'peer');
  $('profile-friends-count').textContent = friends.length;

  const grid = $('profile-friends-grid');
  grid.innerHTML = '';
  friends.forEach(f => {
    const img = document.createElement('img');
    img.src = f.avatar || defaultAvatar;
    img.title = f.name;
    grid.appendChild(img);
  });

  $('profile-nickname').classList.remove('hidden-input');
  $('profile-nickname-input').classList.add('hidden-input');
  $('profile-nickname-input').value = appState.user.nickname;

  $('profile-description').classList.remove('hidden-input');
  $('profile-description-input').classList.add('hidden-input');
  $('profile-description-input').value = appState.user.desc || '';

  $('btn-edit-banner').style.display = 'flex';
  $('btn-edit-avatar').style.display = 'flex';
  $('btn-profile-delete-account').style.display = 'block';
  if ($('profile-nickname')) $('profile-nickname').onclick = () => {
    $('profile-nickname').classList.add('hidden-input');
    $('profile-nickname-input').classList.remove('hidden-input');
    $('profile-nickname-input').focus();
  };
  if ($('profile-description')) $('profile-description').onclick = () => {
    $('profile-description').classList.add('hidden-input');
    $('profile-description-input').classList.remove('hidden-input');
    $('profile-description-input').focus();
  };

  openModal('user-profile-modal');
}

function openContactProfile(contact) {
  if (!contact) return;
  $('profile-public-address').textContent=contactStatus(contact).label;$('profile-storage-note').textContent='Участник сети';
  $('profile-nickname').textContent = contact.name || 'Собеседник';
  $('profile-description').textContent = contact.desc || 'Описание отсутствует';

  const bannerEl = $('profile-banner');
  if (contact.banner) {
    bannerEl.style.backgroundImage = `url(${contact.banner})`;
    bannerEl.style.backgroundSize = 'cover';
    bannerEl.style.backgroundPosition = 'center';
  } else {
    bannerEl.style.backgroundImage = 'none';
    bannerEl.style.background = defaultBanner;
  }

  $('profile-avatar').innerHTML = `<img src="${contact.avatar || defaultAvatar}">`;

  const friends = appState.contacts.filter(c => c.type === 'peer');
  $('profile-friends-count').textContent = friends.length;

  const grid = $('profile-friends-grid');
  grid.innerHTML = '';
  friends.forEach(f => {
    const img = document.createElement('img');
    img.src = f.avatar || defaultAvatar;
    img.title = f.name;
    grid.appendChild(img);
  });

  $('profile-nickname').classList.remove('hidden-input');
  $('profile-nickname-input').classList.add('hidden-input');

  $('profile-description').classList.remove('hidden-input');
  $('profile-description-input').classList.add('hidden-input');

  $('btn-edit-banner').style.display = 'none';
  $('btn-edit-avatar').style.display = 'none';
  $('btn-profile-delete-account').style.display = 'none';
  $('profile-nickname').onclick = null;
  $('profile-description').onclick = null;

  openModal('user-profile-modal');
}

function setupEventListeners() {
  setupDevUI();
  Polish.setup();BloopMotion.setup();
  const find=()=>{refreshNetworkPanel();renderNearbyUsers();openModal('find-user-modal');setTimeout(()=>$('nearby-search')?.focus(),80)};
  $('radmin-refresh').onclick=async()=>{try{renderRadminStatus(await window.api.refreshRadmin());renderNearbyUsers()}catch{showToast('Не удалось проверить Radmin')}};
  $('contact-filter').oninput=renderActiveTab;
  const effects=$('arctic-effects');effects.checked=localStorage.getItem('bloop_effects')!=='off';document.body.classList.toggle('effects-off',!effects.checked);effects.onchange=()=>{localStorage.setItem('bloop_effects',effects.checked?'on':'off');document.body.classList.toggle('effects-off',!effects.checked)};
  for(const id of ['arctic-new-group','arctic-empty-group']) if($(id)) $(id).onclick=openCreateGroupModal;
  if($('arctic-copy-code')) $('arctic-copy-code').onclick=()=>{window.api?.writeClipboard(appState.user.friendCode);showToast('Код друга скопирован');};
  if($('reg-upload-text')) $('reg-upload-text').onclick=()=>$('reg-avatar-input').click();
  for (const id of ['arctic-find','arctic-empty-find']) if ($(id)) $(id).onclick = find;
  $('input-nickname')?.setAttribute('maxlength','32');
  if ($('btn-quit-app')) $('btn-quit-app').onclick = () => window.api?.quitApp();
  window.api?.getBackgroundSettings?.().then(s=>{const keep=$('background-keep'),startup=$('background-startup');keep.checked=s.keep;keep.disabled=!s.available;startup.checked=s.startup;startup.disabled=!s.canStartup;keep.onchange=()=>window.api.setBackgroundSettings({keep:keep.checked}).catch(()=>showToast('Не удалось изменить настройку'));startup.onchange=()=>window.api.setBackgroundSettings({startup:startup.checked}).catch(()=>showToast('Не удалось изменить автозапуск'))}).catch(()=>{});
  window.api?.onWindowVisible?.(v=>document.body.classList.toggle('window-hidden',!v));
  if ($('main-player-name')) $('main-player-name').onclick = openUserProfile;
  if ($('main-player-avatar')) $('main-player-avatar').onclick = openUserProfile;

  if ($('btn-confirm-yes')) $('btn-confirm-yes').onclick = () => { if (confirmResolve) confirmResolve(true); closeModal('custom-confirm-modal'); confirmResolve = null; };
  if ($('btn-confirm-no')) $('btn-confirm-no').onclick = () => { if (confirmResolve) confirmResolve(false); closeModal('custom-confirm-modal'); confirmResolve = null; };

  if ($('btn-prompt-yes')) $('btn-prompt-yes').onclick = () => { if (promptResolve) promptResolve($('prompt-input').value); closeModal('custom-prompt-modal'); promptResolve = null; };
  if ($('btn-prompt-no')) $('btn-prompt-no').onclick = () => { if (promptResolve) promptResolve(null); closeModal('custom-prompt-modal'); promptResolve = null; };
  if ($('prompt-input')) $('prompt-input').onkeydown = (e) => { if (e.key === 'Enter') $('btn-prompt-yes').click(); };

  document.querySelectorAll('.close-modal-btn').forEach(btn => {
    btn.onclick = () => {
      const modalId = btn.dataset.close;
      if (modalId) closeModal(modalId);
    };
  });

  if ($('btn-edit-banner')) $('btn-edit-banner').onclick = () => $('profile-banner-input').click();
  if ($('btn-edit-avatar')) $('btn-edit-avatar').onclick = () => $('profile-avatar-input').click();

  if ($('profile-banner-input')) $('profile-banner-input').onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = (ev) => openCropper(ev.target.result, 'profile', 'banner');
    r.readAsDataURL(f);
    e.target.value = '';
  };
  if ($('profile-avatar-input')) $('profile-avatar-input').onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = (ev) => openCropper(ev.target.result, 'profile', 'avatar');
    r.readAsDataURL(f);
    e.target.value = '';
  };

  if ($('profile-nickname-input')) $('profile-nickname-input').onkeydown = (e) => {
    if (e.key === 'Enter') {
      const val = e.target.value.trim();
      if (val) {
        appState.user.nickname = val;
        $('profile-nickname').textContent = val;
        saveStateToStorage();
        updateProfileUI();
        broadcastProfile();
      }
      $('profile-nickname-input').classList.add('hidden-input');
      $('profile-nickname').classList.remove('hidden-input');
    }
    if (e.key === 'Escape') {
      $('profile-nickname-input').classList.add('hidden-input');
      $('profile-nickname').classList.remove('hidden-input');
    }
  };
  if ($('profile-nickname-input')) $('profile-nickname-input').onblur = () => {
    $('profile-nickname-input').classList.add('hidden-input');
    $('profile-nickname').classList.remove('hidden-input');
  };

  if ($('profile-description-input')) $('profile-description-input').onkeydown = (e) => {
    if (e.key === 'Enter') {
      const val = e.target.value.trim();
      appState.user.desc = val;
      $('profile-description').textContent = val || 'Описание отсутствует';
      saveStateToStorage();
      broadcastProfile();
      $('profile-description-input').classList.add('hidden-input');
      $('profile-description').classList.remove('hidden-input');
    }
    if (e.key === 'Escape') {
      $('profile-description-input').classList.add('hidden-input');
      $('profile-description').classList.remove('hidden-input');
    }
  };
  if ($('profile-description-input')) $('profile-description-input').onblur = () => {
    $('profile-description-input').classList.add('hidden-input');
    $('profile-description').classList.remove('hidden-input');
  };

  if ($('btn-profile-delete-account')) $('btn-profile-delete-account').onclick = async () => {
    const confirmed = await showCustomConfirm('Вы уверены, что хотите удалить аккаунт? Все данные будут стёрты безвозвратно.');
    if(confirmed)hardReset();
  };

  if ($('btn-chat-settings')) $('btn-chat-settings').onclick = () => openModal('chat-wallpaper-modal');
  if ($('btn-set-wallpaper')) $('btn-set-wallpaper').onclick = () => $('chat-wallpaper-input').click();
  if ($('btn-reset-wallpaper')) $('btn-reset-wallpaper').onclick = () => {
    const contact = appState.contacts.find(c => c.id === appState.activeContactId);
    if (contact) {
      contact.wallpaper = '';
      saveStateToStorage();
      applyWallpaperToChat('');
      closeModal('chat-wallpaper-modal');
      if (contact.type === 'peer' && contact.ip) {
        const p = peers.get(contact.ip);
        if (p) sendOverChannel(p, { type: 'chat_wallpaper', from: appState.user.friendCode, wallpaper: '' });
      }
    }
  };
  if ($('chat-wallpaper-input')) $('chat-wallpaper-input').onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = (ev) => openCropper(ev.target.result, 'chat', 'wallpaper');
    r.readAsDataURL(f);
    e.target.value = '';
  };

  if ($('btn-accept-call')) $('btn-accept-call').onclick = acceptCall;
  if ($('btn-decline-call')) $('btn-decline-call').onclick = declineCall;
  if ($('btn-end-call')) $('btn-end-call').onclick = () => endCall(false);
  if ($('btn-call')) $('btn-call').onclick = startCall;
  if ($('btn-group-call')) $('btn-group-call').onclick = startGroupCall;
  if ($('btn-share-screen')) $('btn-share-screen').onclick = toggleScreenShare;
  if ($('btn-stop-share')) $('btn-stop-share').onclick = toggleScreenShare;
  if ($('btn-mute')) $('btn-mute').onclick = toggleMute;
  if ($('btn-unmute')) $('btn-unmute').onclick = toggleMute;

  if ($('btn-accept-incoming-friend')) $('btn-accept-incoming-friend').onclick = acceptIncomingFriend;
  if ($('btn-decline-incoming-friend')) $('btn-decline-incoming-friend').onclick = declineIncomingFriend;

  if ($('btn-call-minimize')) $('btn-call-minimize').onclick = minimizeCall;
  if ($('mini-btn-expand')) $('mini-btn-expand').onclick = expandCall;
  if ($('mini-btn-end')) $('mini-btn-end').onclick = () => endCall(false);
  if ($('mini-btn-mute')) $('mini-btn-mute').onclick = toggleMute;

  if ($('btn-call-settings')) $('btn-call-settings').onclick = openCallSettings;
  if ($('btn-close-call-settings')) $('btn-close-call-settings').onclick = closeCallSettings;
  if ($('master-volume')) $('master-volume').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10) || 0;
    callSettings.masterVolume = v / 100;
    $('master-vol-label').textContent = v + '%';
    applyAudioSettings();
  });

  if ($('btn-call-messages')) $('btn-call-messages').onclick = toggleCallChat;
  $('btn-dock-chat').onclick=toggleCallChat;
  if ($('btn-close-call-chat')) $('btn-close-call-chat').onclick = () => $('call-chat-panel').classList.add('hidden');
  if ($('btn-send-call-chat')) $('btn-send-call-chat').onclick = sendCallChatMessage;
  if ($('call-chat-input')) $('call-chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); sendCallChatMessage(); }
  });


  if ($('nearby-search')) $('nearby-search').addEventListener('input', renderNearbyUsers);
  if ($('btn-find-friends')) $('btn-find-friends').onclick = () => { closeModal('settings-modal'); find(); };
  if ($('btn-copy-local-address')) $('btn-copy-local-address').onclick = () => { const value = $('network-local-address')?.textContent || ''; if (value && value.includes('.')) { window.api?.writeClipboard(value); showToast('IP скопирован'); } else showToast('Сетевой IP не найден'); };
  refreshNetworkPanel();
  renderReleaseHistory();
  window.api?.getAppVersion?.().then(version => {
    installedBloopVersion = version;
    if ($('updates-current-version')) $('updates-current-version').textContent = version;
    document.title = `Bloop ${version}`;
    renderReleaseHistory();
  }).catch(() => { if ($('updates-current-version')) $('updates-current-version').textContent = 'Не определена'; });
  if ($('btn-install-update')) $('btn-install-update').onclick = async () => {
    const result = await window.api?.installUpdate?.();
    if (!result?.ok) setUpdateStatus('Обновление ещё не готово к установке.');
  };
  if ($('btn-check-updates')) $('btn-check-updates').onclick = async () => {
    setUpdateStatus('Проверяем наличие новой версии…');
    const result = await window.api?.checkForUpdates?.();
    if (result?.status === 'unavailable') setUpdateStatus(result.message || 'Автообновления недоступны в этой сборке.');
  };
  window.api?.onUpdateStatus?.((info) => {
    if (!info) return;
    const messages = {
      checking: 'Проверяем наличие обновлений…',
      available: `Найдена версия ${info.version || ''}. Загрузка началась автоматически.`,
      'not-available': `Обновлений нет. Установлена ${installedBloopVersion || 'текущая версия'}${info.version ? '; на сервере ' + info.version : ''}.`,
      downloading: `Загрузка обновления: ${Math.round(info.percent || 0)}%`,
      downloaded: `Версия ${info.version || ''} загружена. Она установится после перезапуска Bloop.`,
      error: `Ошибка обновления: ${info.message || 'неизвестная ошибка'}`
    };
    setUpdateStatus(messages[info.status] || info.message || 'Состояние обновления изменилось.');
    if (info.status === 'downloaded') {
      const install = $('btn-install-update');
      if (install) { install.classList.remove('hidden'); install.style.display = ''; }
      showToast('Обновление загружено. Нажмите «Установить» в настройках.');
    }
  });



  if ($('btn-create-group-inline')) $('btn-create-group-inline').onclick = (e) => { e.stopPropagation(); openCreateGroupModal(); };
  if ($('btn-do-create-group')) $('btn-do-create-group').onclick = createGroup;

  if ($('btn-settings')) $('btn-settings').onclick = () => {
    if ($('settings-friend-code')) $('settings-friend-code').value = appState.user.friendCode;
    switchSettingsTab('binds');
    renderFriendRequests();
    renderReleaseHistory();
    openModal('settings-modal');
  };

  document.querySelectorAll('.settings-tab').forEach(tab => {
    tab.onclick = () => {
      switchSettingsTab(tab.dataset.tab);
      if (tab.dataset.tab === 'notifications') renderFriendRequests();
      if (tab.dataset.tab === 'updates') { renderReleaseHistory(); window.api?.checkForUpdates?.(); }
      if (tab.dataset.tab === 'friends' && $('settings-friend-code')) $('settings-friend-code').value = appState.user.friendCode;
    };
  });

  if ($('btn-bind-mic')) $('btn-bind-mic').onclick = () => startBindCapture('muteMic');
  if ($('btn-clear-bind-mic')) $('btn-clear-bind-mic').onclick = () => {
    userBinds.muteMic = null;
    saveBinds();
    renderBindsUI();
    showToast('Бинд очищен');
  };

  if ($('btn-confirm-bind')) $('btn-confirm-bind').onclick = confirmBindCapture;
  if ($('btn-reset-bind')) $('btn-reset-bind').onclick = () => { captureCodes = []; updateCaptureUI(); };
  if ($('btn-cancel-bind')) $('btn-cancel-bind').onclick = cancelBindCapture;

  if ($('btn-to-profile')) $('btn-to-profile').onclick = () => {
    BloopIntro.dive(2);
    $('stage-1').classList.replace('active', 'passed');
    setTimeout(() => $('stage-2').classList.add('active'), 100);
  };

  if ($('btn-save-profile')) $('btn-save-profile').onclick = () => {
    const nick = $('input-nickname').value.trim();
    if (!nick) { $('nick-error').style.display = 'block'; return; }
    $('nick-error').style.display = 'none';
    appState.user.nickname = nick;
    appState.user.desc = $('input-desc').value.trim();
    appState.user.isRegistered = true;
    saveStateToStorage();refreshNetworkPanel();publishDiscoveryProfile();
    updateProfileUI();
    broadcastProfile();
    BloopIntro.dive(3);
    $('stage-2').classList.replace('active', 'passed');
    setTimeout(() => {
      $('stage-3').classList.add('active');
      const first=appState.contacts.find(c=>c.type!=='ai');if(first)switchChat(first.id);
    }, 100);
  };

  if ($('btn-copy-code')) $('btn-copy-code').onclick = () => {
    let ok = false;
    if (window.api?.writeClipboard) ok = window.api.writeClipboard(appState.user.friendCode);
    if (!ok && navigator.clipboard) navigator.clipboard.writeText(appState.user.friendCode).catch(() => {});
    showToast('Скопировано!');
  };

  const setSidebarTab = (tab) => {
    appState.activeTab = tab;
    ['contacts', 'groups'].forEach(name => {
      const button = $('tab-' + name);
      if (button) button.classList.toggle('active', name === tab);
    });
    if ($('btn-create-group-inline')) $('btn-create-group-inline').classList.toggle('visible', tab === 'groups');
    renderActiveTab();
  };
  if ($('tab-contacts')) $('tab-contacts').onclick = () => setSidebarTab('contacts');
  if ($('tab-groups')) $('tab-groups').onclick = () => setSidebarTab('groups');
  if ($('btn-camera')) $('btn-camera').onclick = toggleCamera;

  const input = $('chat-input');
  if ($('btn-send')) $('btn-send').onclick = sendMessage;
  if (input) {
    input.addEventListener('keydown', (e) => {
      if(e.isComposing||e.keyCode===229)return;
      if(e.key==='ArrowUp'&&!input.value&&!editingMsgId){const c=Polish.active(),m=[...(c?.history||[])].reverse().find(x=>x.sender==='me'&&x.msgType==='text');if(m){e.preventDefault();startEditMessage(m,c);}return;}
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
    });
    input.addEventListener('input', () => {
      autoResizeInput();Polish.rememberDraft();
      sendTypingStatus();
    });
  }

  if ($('btn-cancel-edit')) $('btn-cancel-edit').onclick = cancelEditMessage;

  const fileInput = $('chat-file-input');
  if ($('btn-attach')) $('btn-attach').onclick = () => fileInput.click();
  if (fileInput) fileInput.onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    sendFile(file);
    e.target.value = '';
  };

  if ($('reg-avatar-preview')) $('reg-avatar-preview').onclick = () => $('reg-avatar-input').click();
  if ($('reg-avatar-input')) $('reg-avatar-input').onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = (ev) => openCropper(ev.target.result, 'reg', 'avatar');
    r.readAsDataURL(f);
    e.target.value = '';
  };

  if ($('btn-cancel-crop')) $('btn-cancel-crop').onclick = () => { closeModal('avatar-crop-modal'); if (cropperInstance) cropperInstance.destroy(); };
  if ($('btn-save-crop')) $('btn-save-crop').onclick = () => {
    if (!cropperInstance) return;

    let w = 200, h = 200;
    if (cropType === 'banner') { w = 600; h = 200; }
    else if (cropType === 'wallpaper') { w = 800; h = 450; }

    const b64 = cropperInstance.getCroppedCanvas({ width: w, height: h, fillColor: '#1f3040' }).toDataURL('image/jpeg', 0.85);

    if (currentAvatarTarget === 'profile') {
      if (cropType === 'banner') {
        appState.user.banner = b64;
        $('profile-banner').style.backgroundImage = `url(${b64})`;
        $('profile-banner').style.backgroundSize = 'cover';
        $('profile-banner').style.backgroundPosition = 'center';
      } else {
        appState.user.avatar = b64;
        $('profile-avatar').innerHTML = `<img src="${b64}">`;
        updateProfileUI();
      }
      broadcastProfile();
    } else if (currentAvatarTarget === 'chat') {
      const contact = appState.contacts.find(c => c.id === appState.activeContactId);
      if (contact) {
        contact.wallpaper = b64;
        applyWallpaperToChat(b64);
        if (contact.type === 'peer' && contact.ip) {
          const p = peers.get(contact.ip);
          if (p) sendOverChannel(p, { type: 'chat_wallpaper', from: appState.user.friendCode, wallpaper: b64 });
        }
        closeModal('chat-wallpaper-modal');
      }
    } else if (currentAvatarTarget === 'reg' || currentAvatarTarget === 'settings') {
      appState.user.avatar = b64;
      if ($('reg-avatar-preview')) $('reg-avatar-preview').innerHTML = `<img src="${b64}">`;
      updateProfileUI();
      broadcastProfile();
    }

    saveStateToStorage();
    closeModal('avatar-crop-modal');
    cropperInstance.destroy();
  };
}

function updateMessageUI(msg) {
  const el = document.querySelector(`[data-msg-id="${msg.id}"]`);
  if (!el) return;
  if (msg.msgType === 'text') {
    el.textContent = msg.text;
    if(msg.sender!=='me'&&msg.fromName){const author=document.createElement('small');author.className='message-author';author.textContent=msg.fromName;el.prepend(author)}
    if(msg.delivery){const meta=document.createElement('small');meta.className='message-delivery';meta.id='delivery-'+msg.id;meta.textContent=deliveryLabel(msg);el.append(meta)}
    if (msg.edited) {
      const span = document.createElement('span');
      span.className = 'edited-mark';
      span.textContent = ' (изм.)';
      el.appendChild(span);
    }
    if(Number.isFinite(msg.createdAt)){const when=document.createElement('time');when.className='message-time';when.textContent=new Date(msg.createdAt).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});el.append(when);}
    Polish.refreshSearch();
  }
}
function cancelEditMessage() {
  const wasEditing=!!editingMsgId;editingMsgId = null;
  if(wasEditing)Polish.restoreDraft(Polish.active());
  $('edit-message-banner').classList.add('hidden');
  autoResizeInput();
}
function startEditMessage(msg, contact) {
  if (msg.msgType !== 'text'||msg.sender!=='me'||contact.id!==appState.activeContactId) return;
  if(!editingMsgId)Polish.rememberDraft();
  editingMsgId = msg.id;
  $('chat-input').value = msg.text;
  $('chat-input').focus();
  $('edit-message-banner').classList.remove('hidden');
  autoResizeInput();
}
function deleteMessage(msg, contact, forAll) {
  const idx = contact.history.findIndex(m => m.id === msg.id);
  if (idx === -1) return;
  contact.history.splice(idx, 1);
  saveStateToStorage();
  const el = document.querySelector(`[data-msg-id="${msg.id}"]`);
  if (el) el.closest('.message-row').remove();Polish.rebuildDays();Polish.refreshSearch();

  if (forAll) {
    const payload = { type: 'message_delete', msgId: msg.id, from: appState.user.friendCode, groupId: contact.type === 'group' ? contact.id : null };
    if (contact.type === 'peer' && contact.ip) {
      const p = peers.get(contact.ip);
      if (p) sendOverChannel(p, payload);
    } else if (contact.type === 'group') {
      contact.members.forEach(fc => {
        const m = appState.contacts.find(x => x.type === 'peer' && x.friendCode === fc);
        if (!m?.ip) return;
        const p = peers.get(m.ip);
        if (p) sendOverChannel(p, payload);
      });
    }
  }
}
function hideContextMenus() {
  $('contact-context-menu')?.classList.add('hidden');
  $('message-context-menu')?.classList.add('hidden');
  $('delete-message-menu')?.classList.add('hidden');
}
function setupContextMenuHandlers() {
  if ($('ctx-view-profile')) $('ctx-view-profile').onclick = (e) => {
    e.stopPropagation();
    if (contextMenuTarget) openContactProfile(contextMenuTarget);
    hideContextMenus();
  };

  if ($('ctx-reconnect')) $('ctx-reconnect').onclick = (e) => {
    e.stopPropagation();
    if (contextMenuTarget) {
      ensureContactConnected(contextMenuTarget);
      showToast(`Подключаемся к ${contextMenuTarget.name} автоматически`);
    }
    hideContextMenus();
  };

  if ($('ctx-remove-friend')) $('ctx-remove-friend').onclick = async (e) => {
    e.stopPropagation();
    if (contextMenuTarget) {
      const confirmed=await showCustomConfirm(`Скрыть ${contextMenuTarget.name} из списка? История сохранится.`);
      if (confirmed) removeFriend(contextMenuTarget);
    }
    hideContextMenus();
  };

  if ($('ctx-edit-message')) $('ctx-edit-message').onclick = (e) => { e.stopPropagation(); if (messageMenuTarget) startEditMessage(messageMenuTarget.msg, messageMenuTarget.contact); hideContextMenus(); };

  if ($('ctx-delete-message')) $('ctx-delete-message').onclick = (e) => {
    e.stopPropagation();
    if (messageMenuTarget) {
      const rect = $('message-context-menu').getBoundingClientRect();
      hideContextMenus();
      showDeleteMessageMenu(messageMenuTarget.msg, messageMenuTarget.contact, rect.left, rect.top);
    }
  };

  if ($('ctx-del-me')) $('ctx-del-me').onclick = (e) => { e.stopPropagation(); if (messageMenuTarget) deleteMessage(messageMenuTarget.msg, messageMenuTarget.contact, false); hideContextMenus(); };
  if ($('ctx-del-all')) $('ctx-del-all').onclick = (e) => { e.stopPropagation(); if (messageMenuTarget) deleteMessage(messageMenuTarget.msg, messageMenuTarget.contact, true); hideContextMenus(); };

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.context-menu')) hideContextMenus();
  });
  document.addEventListener('contextmenu', (e) => {
    if (!e.target.closest('.contact-item') && !e.target.closest('.message-bubble')) hideContextMenus();
  });
}
function showContactContextMenu(contact, x, y) {
  const menu = $('contact-context-menu');
  contextMenuTarget = contact;
  $('flow-pin-contact').textContent=contact.flowPinned?'Открепить чат':'Закрепить чат';
  for(const id of ['ctx-view-profile','ctx-reconnect','ctx-remove-friend'])$(id).hidden=contact.type!=='peer';
  menu.classList.remove('hidden');menu.style.left=Math.max(5,Math.min(x,window.innerWidth-menu.offsetWidth-5))+'px';menu.style.top=Math.max(5,Math.min(y,window.innerHeight-menu.offsetHeight-5))+'px';
}
function showMessageContextMenu(msg, contact, x, y) {
  const menu = $('message-context-menu');
  messageMenuTarget = { msg, contact };
  $('polish-copy-message').hidden=msg.msgType!=='text';$('ctx-edit-message').hidden=msg.sender!=='me'||msg.msgType!=='text';$('ctx-delete-message').hidden=msg.sender!=='me';
  menu.classList.remove('hidden');menu.style.left=Math.max(5,Math.min(x,window.innerWidth-menu.offsetWidth-5))+'px';menu.style.top=Math.max(5,Math.min(y,window.innerHeight-menu.offsetHeight-5))+'px';
}
function showDeleteMessageMenu(msg, contact, x, y) {
  const menu = $('delete-message-menu');
  messageMenuTarget = { msg, contact };
  menu.style.left = Math.min(x, window.innerWidth - 180) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - 90) + 'px';
  menu.classList.remove('hidden');
}
function removeFriend(contact){
 if(!contact)return;contact.hiddenFromList=true;
 const p=peers.get(contact.ip);if(p?.inCall)removeParticipantFromCall(p);closePeer(contact.ip);window.api.disconnectFromPeer(contact.ip);
 if(appState.activeContactId===contact.id){appState.activeContactId=null;$('chat-messages').textContent=''}
 saveStateToStorage();renderActiveTab();showToast('Контакт скрыт. Вернуть его можно через участников сети.');
}
function appendMessageToDOM(msg, contact) {
  const chat = $('chat-messages');
  if (!chat || contact.id!==appState.activeContactId) return;
  const near=Polish.nearBottom();
  const isMe = msg.sender === 'me';
  const row = document.createElement('div');
  row.className = `message-row ${isMe ? 'user-row' : 'bot-row'}`;

  if (!isMe) {
    const avC = document.createElement('div');
    avC.className = 'msg-avatar-container';
    const av = document.createElement('img');
    av.className = 'msg-avatar';
    av.src = contact.avatar || defaultAvatar;
    av.onerror = () => av.src = defaultAvatar;
    avC.appendChild(av);
    row.appendChild(avC);
  }
  const bubble = document.createElement('div');
  bubble.className = `message-bubble ${isMe ? 'user-bubble' : 'bot-bubble'}`;
  bubble.dataset.msgId = msg.id || '';

  bubble.oncontextmenu=(e)=>{e.preventDefault();showMessageContextMenu(msg,contact,e.clientX,e.clientY);};

  if (msg.msgType === 'image') {
    const img = document.createElement('img');
    img.src = msg.text;
    img.style.cssText = 'max-width:100%; max-height: 400px; border-radius:6px; display:block;';
    bubble.appendChild(img);
  } else if (msg.msgType === 'video') {
    const v = document.createElement('video');
    v.src = msg.text; v.controls = true;
    v.style.cssText = 'max-width:100%; max-height: 400px; border-radius:6px; display:block;';
    bubble.appendChild(v);
  } else {
    bubble.textContent = msg.text;
    if (msg.edited) {
      const span = document.createElement('span');
      span.className = 'edited-mark';
      span.textContent = ' (изм.)';
      bubble.appendChild(span);
    }
  }
  if(!isMe&&msg.fromName){const author=document.createElement('small');author.className='message-author';author.textContent=msg.fromName;bubble.prepend(author)}
  if(isMe&&msg.delivery){const meta=document.createElement('small');meta.className='message-delivery';meta.id='delivery-'+msg.id;meta.textContent=deliveryLabel(msg);bubble.append(meta)}
  if(Number.isFinite(msg.createdAt)){const when=document.createElement('time');when.className='message-time';when.textContent=new Date(msg.createdAt).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});bubble.append(when)}
  row.appendChild(bubble);Polish.decorateMessage(row,bubble,msg,contact);
  if(!Polish.replaying)row.classList.add('polish-new-message');
  chat.appendChild(row);
  if(!Polish.replaying){if(near||isMe)Polish.jump(true);else Polish.newBelow();Polish.refreshSearch();}
}
function autoResizeInput() {
  const input = $('chat-input');
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 120) + 'px';
  $('btn-send').disabled=!input.value.trim()||!appState.activeContactId;
}
function showTypingIndicator() {
  const ind = $('typing-indicator');
  if (!ind) return;
  const fresh=ind.classList.contains('hidden');ind.classList.remove('hidden');if(fresh)BloopMotion.typing(ind);
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => {
    ind.classList.add('hidden');
  }, 2000);
}
function sendTypingStatus() {
  if (!appState.activeContactId) return;
  const contact = appState.contacts.find(c => c.id === appState.activeContactId);
  if (!contact || contact.type === 'ai' || contact.type === 'pending') return;

  const now = Date.now();
  if (now - lastTypingTime < 1000) return;
  lastTypingTime = now;

  const payload = { type: 'typing', from: appState.user.friendCode, groupId: contact.type === 'group' ? contact.id : null };
  if (contact.type === 'peer' && contact.ip) {
    const p = peers.get(contact.ip);
    if (p) sendOverChannel(p, payload);
  } else if (contact.type === 'group') {
    contact.members.forEach(fc => {
      const m = appState.contacts.find(x => x.type === 'peer' && x.friendCode === fc);
      if (m?.ip) { const p = peers.get(m.ip); if (p) sendOverChannel(p, payload); }
    });
  }
}
function applyWallpaperToChat(wallpaper) {
  const chat = $('chat-messages');
  if (!chat) return;
  if (wallpaper) {
    chat.style.backgroundImage = `url(${wallpaper})`;
    chat.style.backgroundSize = 'cover';
    chat.style.backgroundPosition = 'center';
    chat.style.boxShadow = 'inset 0 0 0 1000px rgba(10, 17, 24, 0.6)';
  } else {
    chat.style.backgroundImage = '';
    chat.style.boxShadow = '';
  }
}
function switchChat(contactId) {
  const contact = appState.contacts.find(c => c.id === contactId);
  if (!contact) { Polish.beforeSwitch();cancelEditMessage();appState.activeContactId = null;Polish.restoreDraft(null);$('arctic-chat')?.classList.remove('has-contact');return; }
  const visualChange=BloopMotion.chatId!==contactId;
  Polish.beforeSwitch();cancelEditMessage();
  appState.activeContactId=contactId;appState.activeTab=contact.type==='group'?'groups':'contacts';Polish.markRead(contact);if(contact.type==='peer'){contact.ip=preferredRoute(contact);if(contact.ip)ensureContactConnected(contact,null,true)}saveStateToStorage();
  Polish.restoreDraft(contact);
  renderActiveTab();
  $('chat-with-name').textContent = contact.name;
  const chat = $('chat-messages');
  chat.innerHTML = '';
  Polish.replaying=true;
  try{if(contact.history)contact.history.forEach(m=>appendMessageToDOM(m,contact));}finally{Polish.replaying=false;}
  Polish.jump(true);

  applyWallpaperToChat(contact.wallpaper);BloopMotion.chatChanged(contactId,visualChange);

  const callBtn = $('btn-call');
  const groupCallBtn = $('btn-group-call');
  const chatSettingsBtn = $('btn-chat-settings');

  if (contact.type === 'group') {
    callBtn.style.display = 'none';
    groupCallBtn.style.display = 'flex';
    chatSettingsBtn.style.display = 'flex';
  } else if (contact.type === 'peer') {
    callBtn.style.display = 'flex';
    groupCallBtn.style.display = 'none';
    chatSettingsBtn.style.display = 'flex';
  } else {
    callBtn.style.display = 'none';
    groupCallBtn.style.display = 'none';
    chatSettingsBtn.style.display = 'none';
  }
}
function renderActiveTab() {
  const current=appState.contacts.find(c=>c.id===appState.activeContactId && c.type!=='ai');
  $('arctic-chat')?.classList.toggle('has-contact', !!current);
  for(const tab of ['contacts','groups']) $('tab-'+tab)?.classList.toggle('active',appState.activeTab===tab);
  if($('arctic-chat-status')) $('arctic-chat-status').textContent=current?.type==='group' ? (current.members.length+1)+' участника(ов)' : current ? contactStatus(current).label : '';
  const av=$('chat-header-avatar');if(current&&av){const src=current.avatar||defaultAvatar;if(av.getAttribute('src')!==src)av.src=src;av.onerror=()=>{av.onerror=null;av.src=defaultAvatar};$('chat-header-presence').dataset.state=current.type==='group'?'group':contactStatus(current).state;}
  const focused=document.activeElement?.dataset?.polishContact;
  if (appState.activeTab === 'groups') renderGroups();
  else renderContacts();
  Polish.tabBadges();BloopMotion.syncTabs();
  if(focused)[...$('contact-list').children].find(el=>el.dataset.polishContact===focused)?.focus({preventScroll:true});
}
function contactStatus(c) {
  const peer=c?.ip && peers.get(c.ip);
  if(peer?.dataChannel?.readyState==='open') return {label:'Подключён',state:'connected'};

  if(c && nearbyUsers.has(c.friendCode)) return {label:'В сети',state:'nearby'};
  return {label:'Не в сети',state:'offline'};
}
function renderContacts() {
  const list = $('contact-list');
  if (!list) return;
  list.innerHTML = '';
  const q=String($('contact-filter')?.value||'').trim().toLowerCase();
  const filtered=appState.contacts.filter(c=>c.type==='peer'&&!c.hiddenFromList&&(!q||String(c.name).toLowerCase().includes(q.replace(/^@/,'')))).sort((a,b)=>Polish.comparePinned(a,b)||Number(contactStatus(b).state==='connected')-Number(contactStatus(a).state==='connected'));
  if (filtered.length === 0) {
    const e = document.createElement('div');
    e.style.cssText = 'color:#8ca2b3; font-size:0.75rem; padding:10px;';
    e.textContent = q?'Ничего не найдено':'Ожидаем участников сети';
    list.appendChild(e);
    return;
  }
  filtered.forEach(c => {
    const el = document.createElement('div');
    el.className = `contact-item ${c.id === appState.activeContactId ? 'active' : ''}`;
    el.onclick = () => switchChat(c.id);
    el.oncontextmenu = (e) => {
      if (c.type !== 'peer') return;
      e.preventDefault();
      showContactContextMenu(c, e.clientX, e.clientY);
    };
    const img = document.createElement('img');
    img.src = c.avatar || defaultAvatar;
    img.className = 'avatar-ai';
    img.onerror = () => img.src = defaultAvatar;
    const s=document.createElement('span');s.className='contact-copy';
    const n=document.createElement('strong');n.textContent=c.name;
    const status=contactStatus(c);const small=document.createElement('small');small.textContent=status.label;
    s.append(n,small);const dot=document.createElement('i');dot.className='presence-dot '+status.state;
    el.append(img,s,dot);Polish.decorateContact(el,c);
    list.appendChild(el);
  });
}
function renderGroups() {
  const list = $('contact-list');
  if (!list) return;
  list.innerHTML = '';
  const q=String($('contact-filter')?.value||'').trim().toLowerCase();
  const groups=appState.contacts.filter(c=>c.type==='group'&&(!q||String(c.name).toLowerCase().includes(q))).sort(Polish.comparePinned);
  if (groups.length === 0) {
    const e = document.createElement('div');
    e.style.cssText = 'color:#8ca2b3; font-size:0.75rem; padding:10px;';
    e.textContent = q?'Ничего не найдено':'Групп пока нет';
    list.appendChild(e);
    return;
  }
  groups.forEach(g => {
    const el = document.createElement('div');
    el.className = `contact-item ${g.id === appState.activeContactId ? 'active' : ''}`;
    el.onclick = () => switchChat(g.id);
    el.oncontextmenu=e=>{e.preventDefault();showContactContextMenu(g,e.clientX,e.clientY)};
    const img = document.createElement('img');
    img.src = defaultAvatar;
    img.className = 'avatar-ai';
    const s=document.createElement('span');s.className='contact-copy';
    const n=document.createElement('strong');n.textContent=g.name;
    const small=document.createElement('small');small.textContent=(g.members.length+1)+' участников';
    s.append(n,small);el.append(img,s);Polish.decorateContact(el,g);
    list.appendChild(el);
  });
}
function openCreateGroupModal() {
  groupSelectedMembers = new Set();
  $('group-name-input').value = '';
  $('group-error').style.display = 'none';
  renderGroupMemberList();
  openModal('create-group-modal');
}
function renderGroupMemberList() {
  const list = $('group-member-list');
  list.innerHTML = '';
  const friends = appState.contacts.filter(c => c.type === 'peer');
  if($('arctic-group-count')) $('arctic-group-count').textContent='Всего: '+(groupSelectedMembers.size+1)+' (минимум 3)';
  if($('btn-do-create-group')) $('btn-do-create-group').disabled=groupSelectedMembers.size<2;
  if (friends.length === 0) {
    const e = document.createElement('div');
    e.style.cssText = 'color:#8ca2b3; font-size:0.75rem; padding:8px;';
    e.textContent = 'Сначала добавьте друзей';
    list.appendChild(e);
    return;
  }
  friends.forEach(f => {
    const el = document.createElement('div');
    el.className = `group-contact-item ${groupSelectedMembers.has(f.friendCode) ? 'selected' : ''}`;
    el.onclick = () => {
      if (groupSelectedMembers.has(f.friendCode)) groupSelectedMembers.delete(f.friendCode);
      else groupSelectedMembers.add(f.friendCode);
      renderGroupMemberList();
    };
    const left = document.createElement('div');
    left.style.cssText = 'display:flex; align-items:center; gap:8px;';
    const img = document.createElement('img');
    img.src = f.avatar || defaultAvatar;
    img.style.cssText = 'width:24px; height:24px; border-radius:50%;';
    const n = document.createElement('span');
    n.textContent = f.name;
    left.appendChild(img); left.appendChild(n);
    el.appendChild(left);
    const check = document.createElement('span');
    check.className = 'check-icon';
    check.textContent = '✓';
    el.appendChild(check);
    list.appendChild(el);
  });
}
function createGroup() {
  const name = $('group-name-input').value.trim();
  if (!name || groupSelectedMembers.size < 2) { $('group-error').style.display = 'block'; return; }
  const group = {
    id: 'group_' + crypto.randomUUID(), name: name.slice(0,64), type: 'group',
    ownerCode:appState.user.friendCode, members: Array.from(groupSelectedMembers), history: []
  };
  appState.contacts.push(group);
  saveStateToStorage();
  closeModal('create-group-modal');
  appState.activeTab = 'groups';
  $('tab-contacts').classList.remove('active');
  $('tab-groups').classList.add('active');
  $('btn-create-group-inline')?.classList.add('visible');
  renderActiveTab();
  switchChat(group.id);
  for(const code of group.members){const c=appState.contacts.find(x=>x.type==='peer'&&x.friendCode===code);if(c) ensureContactConnected(c, groupAnnouncement(group));}
  showToast(`Группа «${name}» создана. Приглашения отправляются доступным друзьям.`);
}
function acceptIncomingFriend() {
  const req = incomingFriendQueue[0];
  if (!req) return;
  const peer = peers.get(req.ip);
  if (peer) sendOverChannel(peer, { type: 'friend_accept', nickname: appState.user.nickname, avatar: appState.user.avatar, friendCode: appState.user.friendCode });
  const exists = appState.contacts.find(c => c.type === 'peer' && c.friendCode === req.friendCode);
  if (!exists) {
    appState.contacts.push({ id: 'peer_' + (req.friendCode || Date.now()), name: req.nickname, avatar: req.avatar, type: 'peer', history: [], friendCode: req.friendCode, ip: req.ip });
  } else {
    exists.name = req.nickname; exists.avatar = req.avatar; exists.ip = req.ip;
  }
  const idx = appState.incomingRequests.findIndex(r => r.friendCode === req.friendCode);
  if (idx !== -1) appState.incomingRequests.splice(idx, 1);
  incomingFriendQueue.shift();
  saveStateToStorage();
  renderActiveTab();
  renderFriendRequests();
  showToast('Запрос принят');
  showNextIncomingFriend();
}
function declineIncomingFriend() {
  const req = incomingFriendQueue[0];
  if (!req) return;
  const peer = peers.get(req.ip);
  if (peer) sendOverChannel(peer, { type: 'friend_reject', reason: 'declined' });
  const idx = appState.incomingRequests.findIndex(r => r.friendCode === req.friendCode);
  if (idx !== -1) appState.incomingRequests.splice(idx, 1);
  incomingFriendQueue.shift();
  saveStateToStorage();
  renderFriendRequests();
  showNextIncomingFriend();
}
function showIncomingFriendRequest(req) {
  incomingFriendQueue.push(req);
  if (incomingFriendQueue.length === 1) showNextIncomingFriend();
  updateNotifBadge();
}
function showNextIncomingFriend() {
  if (incomingFriendQueue.length === 0) { closeModal('incoming-friend-modal'); return; }
  const req = incomingFriendQueue[0];
  $('incoming-friend-avatar').src = req.avatar || defaultAvatar;
  $('incoming-friend-name').textContent = req.nickname;
  openModal('incoming-friend-modal');
}
function acceptFriendRequest(index) {
  const req = appState.incomingRequests[index];
  if (!req) return;
  const peer = peers.get(req.ip);
  if (peer) sendOverChannel(peer, { type: 'friend_accept', nickname: appState.user.nickname, avatar: appState.user.avatar, friendCode: appState.user.friendCode });
  const exists = appState.contacts.find(c => c.type === 'peer' && c.friendCode === req.friendCode);
  if (!exists) {
    appState.contacts.push({ id: 'peer_' + (req.friendCode || Date.now()), name: req.nickname, avatar: req.avatar, type: 'peer', history: [], friendCode: req.friendCode, ip: req.ip });
  }
  appState.incomingRequests.splice(index, 1);
  saveStateToStorage();
  renderActiveTab();
  renderFriendRequests();
  showToast('Запрос принят!');
}
function renderFriendRequests() {
  renderMissedCalls();
  const list = $('friend-requests-list');
  if (!list) return;
  list.innerHTML = '';
  updateNotifBadge();
  if (appState.incomingRequests.length === 0) {
    const e = document.createElement('div');
    e.style.color = '#8ca2b3'; e.style.fontSize = '0.85rem'; e.style.textAlign = 'center'; e.style.marginTop = '20px';
    e.textContent = 'Нет новых запросов';
    list.appendChild(e);
    return;
  }
  appState.incomingRequests.forEach((req, idx) => {
    const el = document.createElement('div');
    el.className = 'friend-request-item';

    const left = document.createElement('div');
    left.style.cssText = 'display:flex; align-items:center; gap:10px;';
    const img = document.createElement('img');
    img.src = req.avatar || defaultAvatar;
    img.style.cssText = 'width:32px; height:32px; border-radius:50%;';
    img.onerror = () => img.src = defaultAvatar;
    const name = document.createElement('span');
    name.textContent = req.nickname;
    name.style.fontWeight = '600';
    left.appendChild(img); left.appendChild(name);

    const btn = document.createElement('button');
    btn.textContent = 'ПРИНЯТЬ';
    btn.className = 'save-nick-btn';
    btn.onclick = () => acceptFriendRequest(idx);
    el.appendChild(left); el.appendChild(btn);
    list.appendChild(el);
  });
}
function updateNotifBadge() {
  const badge = $('notif-badge');
  if (!badge) return;
  const count=appState.incomingRequests.length+(appState.missedCalls||[]).filter(x=>!x.read).length;
  if (count > 0) {
    badge.textContent = count;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

/* Сетевая панель: показываем реальный адрес интерфейса, не выдумываем статус соединения. */
async function refreshNetworkPanel(){try{renderRadminStatus(await window.api.getRadminStatus());renderNearbyUsers()}catch{renderRadminStatus({connected:false,ready:false,address:''})}}
let groupSelectedMembers = new Set();

function loadBinds() {
  try {
    const saved = localStorage.getItem('bloop_binds');
    if (saved) {
      const p = JSON.parse(saved);
      if (p && typeof p === 'object') userBinds = { ...userBinds, ...p };
    }
  } catch (e) {}
}
function saveBinds() {
  try { localStorage.setItem('bloop_binds', JSON.stringify(userBinds)); } catch (e) {}
}
function normalizeCode(code) {
  if (code === 'ControlLeft' || code === 'ControlRight') return 'Control';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code === 'AltLeft' || code === 'AltRight') return 'Alt';
  if (code === 'MetaLeft' || code === 'MetaRight') return 'Meta';
  return code;
}
function formatCode(code) {
  const map = { 'Control': 'Ctrl', 'Shift': 'Shift', 'Alt': 'Alt', 'Meta': 'Meta', 'Space': 'Space', 'Escape': 'Esc', 'Enter': 'Enter', 'Tab': 'Tab', 'Backspace': 'Backspace', 'Delete': 'Del' };
  if (map[code]) return map[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (/^F\d+$/.test(code)) return code;
  if (code.startsWith('Arrow')) return code.slice(5);
  return code;
}
function formatBindLabel(bind) {
  if (!bind || !bind.codes || bind.codes.length === 0) return 'Не задан';
  return bind.codes.map(formatCode).join(' + ');
}
function renderBindsUI() {
  const lbl = formatBindLabel(userBinds.muteMic);
  if ($('bind-mic-display')) $('bind-mic-display').textContent = lbl;
}
function matchBind(keysSet, bind) {
  if (!bind || !bind.codes || bind.codes.length === 0) return false;
  const bindSet = new Set(bind.codes);
  for (const c of bindSet) if (!keysSet.has(c)) return false;
  const mods = ['Control', 'Shift', 'Alt', 'Meta'];
  for (const k of keysSet) {
    if (bindSet.has(k)) continue;
    if (!mods.includes(k)) return false;
  }
  return true;
}
function startBindCapture(name) {
  isCapturingBind = true;
  capturingBindName = name;
  captureCodes = [];
  updateCaptureUI();
  $('bind-capture-overlay').classList.remove('hidden');
  $('btn-confirm-bind').style.display = 'none';
  $('btn-reset-bind').style.display = 'none';
}
function updateCaptureUI() {
  if (captureCodes.length === 0) {
    $('bind-capture-text').textContent = 'Нажмите комбинацию клавиш...';
    $('btn-confirm-bind').style.display = 'none';
    $('btn-reset-bind').style.display = 'none';
  } else {
    $('bind-capture-text').textContent = captureCodes.map(formatCode).join(' + ');
    $('btn-confirm-bind').style.display = 'inline-block';
    $('btn-reset-bind').style.display = 'inline-block';
  }
}
function cancelBindCapture() {
  isCapturingBind = false;
  capturingBindName = null;
  captureCodes = [];
  $('bind-capture-overlay').classList.add('hidden');
}
function confirmBindCapture() {
  if (captureCodes.length === 0) return;
  if (capturingBindName === 'muteMic') {
    userBinds.muteMic = { codes: captureCodes.slice(), label: captureCodes.map(formatCode).join(' + ') };
    saveBinds();
    renderBindsUI();
  }
  cancelBindCapture();
  showToast('Бинд сохранён');
}
function setupGlobalKeyHandlers() {
  document.addEventListener('keydown', (e) => {
    if (e.shiftKey && e.altKey) { e.preventDefault(); e.stopPropagation(); }
    if (isCapturingBind) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') { cancelBindCapture(); return; }
      const nc = normalizeCode(e.code);
      if (!captureCodes.includes(nc)) {
        captureCodes.push(nc);
        updateCaptureUI();
      }
      return;
    }

    keysDown.add(normalizeCode(e.code));
    if (userBinds.muteMic && matchBind(keysDown, userBinds.muteMic)) {
      e.preventDefault();
      if (isInCall&&!e.repeat) toggleMute();
    }
  });

  document.addEventListener('keyup', (e) => {
    keysDown.delete(normalizeCode(e.code));
  });
  window.addEventListener('blur',()=>keysDown.clear());
}