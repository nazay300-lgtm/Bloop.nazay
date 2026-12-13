/* Authenticated directory and mailbox. No cloud secrets in config.js. */
const Cloud=(()=>{
 const endpoint=String(window.BloopCloudEndpoint||'').replace(/\/$/,'');
 const configured=/^https:\/\/[a-z0-9.-]+\.workers\.dev$/i.test(endpoint);
 let auth=null,ready=false,loading=false,syncing=false,incoming=[],friends=new Map(),chain=Promise.resolve();
 const status=(id,s)=>{const el=$(id);if(el)el.textContent=s};
 const key=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
 async function call(path,data={},token=auth?.token){
  if(!configured)throw Error('Общий сервер ещё не подключён');
  const res=await fetch(endpoint+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data),signal:AbortSignal.timeout(12000)});
  const body=await res.json();if(!res.ok)throw Error(body.error||'Ошибка сервера');return body
 }
 function refreshUI(){
  $('cloud-query').disabled=!ready;$('cloud-search').disabled=!ready;$('cloud-open-account').classList.toggle('hidden',ready);
  status('cloud-find-status',!configured?'Глобальный каталог подготовлен, но сервер ещё не развёрнут.':ready?'Поиск по точному @юзернейму, даже если друг офлайн.':'Войди или создай сетевой аккаунт.');
  $('cloud-register').disabled=!configured||loading;$('cloud-login').disabled=!configured||loading;
  status('cloud-account-status',configured?'':'Сначала необходимо подключить общий сервер Bloop.');
  if(ready){$('internet-dot').dataset.state='ready';$('internet-label').textContent='Каталог доступен'}
 }
 function openAccount(){closeModal('find-user-modal');closeModal('user-profile-modal');$('cloud-username').value=appState.user.cloudUsername||String(appState.user.nickname||'').toLowerCase().replace(/[^a-z0-9_]/g,'').slice(0,24);openModal('cloud-account-modal');refreshUI()}
 async function adopt(user,credential){
  await window.api.cloudVaultWrite(credential);
  if(appState.user.friendCode!==user.code){appState.user.legacyFriendCode=appState.user.friendCode;for(const p of [...peers.keys()])closePeer(p);appState.user.friendCode=user.code}
  appState.user.cloudUsername=user.username;appState.user.nickname=appState.user.nickname||user.display;appState.user.isRegistered=true;auth=credential;ready=true;
  if(!saveStateToStorage())throw Error('Не удалось сохранить профиль');
  Internet.setEnabled(false);publishDiscoveryProfile();updateProfileUI();refreshUI();await sync();
 }
 async function register(login=false){
  if(loading||!configured)return;
  if(isInCall||incomingOfferData)return status('cloud-account-status','Сначала заверши звонок');
  if(appState.user.cloudUsername&&auth)return status('cloud-account-status','Аккаунт уже подключён');
  const username=$('cloud-username').value.trim().toLowerCase().replace(/^@/,'');
  if(!/^[a-z0-9_]{3,24}$/.test(username))return status('cloud-account-status','3–24 латинских символа, цифры или подчёркивание');
  if(!appState.user.cloudUsername&&appState.contacts.length&&!await showCustomConfirm('Сетевой аккаунт получит новый идентификатор. Старые чаты сохранятся, но друзей и группы может понадобиться добавить заново. Продолжить?','Сетевой аккаунт'))return;
  loading=true;refreshUI();
  try{
   let token=login?$('cloud-login-token').value.trim():key();
   if(!/^[a-f0-9]{64}$/.test(token))throw Error('Введите ключ из 64 шестнадцатеричных символов');
   if(!login){const old=await window.api.cloudVaultRead();if(old?.username===username)token=old.token;await window.api.cloudVaultWrite({username,token})}
   const result=login?await call('/me',{},token):await call('/register',{username,display:appState.user.nickname||username,token},null);
   if(result.user.username!==username)throw Error('Ключ принадлежит другому юзернейму');
   await adopt(result.user,{username,token});$('cloud-login-token').value='';closeModal('cloud-account-modal');showToast('Сетевой аккаунт подключён: @'+username);
  }catch(e){status('cloud-account-status',e.message)}finally{loading=false;$('cloud-register').disabled=!configured;$('cloud-login').disabled=!configured}
 }
 function renderRequests(){
  const el=$('cloud-requests');if(!el)return;el.textContent='';
  for(const u of incoming){const row=document.createElement('div');row.className='friend-request-item';const info=document.createElement('span');info.textContent=u.display+' · @'+u.username;row.append(info);
  for(const [action,label] of [['accept','Принять'],['decline','Отклонить']]){const b=document.createElement('button');b.className='network-copy';b.textContent=label;b.onclick=async()=>{b.disabled=true;try{await call('/friend/respond',{code:u.code,action});await sync()}catch(e){showToast(e.message)}finally{b.disabled=false}};row.append(b)}el.append(row)}
 }
 function merge(users){
  friends=new Map(users.map(u=>[u.code,u]));
  for(const u of users){let c=appState.contacts.find(c=>c.type==='peer'&&c.friendCode===u.code);if(!c){c={id:'peer_'+u.code,type:'peer',friendCode:u.code,history:[],avatar:defaultAvatar};appState.contacts.push(c)}
   Object.assign(c,{cloud:true,cloudUsername:u.username,cloudOnline:u.online,name:u.display,ip:Internet.routeFor(u.code),cloudRemoved:false})}
  for(const c of appState.contacts.filter(c=>c.cloud&&!friends.has(c.friendCode))){c.cloudOnline=false;c.cloudRemoved=true;const p=peers.get(c.ip);if(p&&!p.inCall)closePeer(c.ip)}
 }
 async function sync(){
  if(!auth||syncing)return;syncing=true;
  try{
   const data=await call('/sync');ready=true;merge(data.friends);
   const old=new Set(incoming.map(x=>x.code));incoming=data.incoming;if(incoming.some(x=>!old.has(x.code)))window.api?.notify?.('Bloop','Новый запрос в друзья');
   const acks=[];
   for(const x of data.inbox){
    if(!friends.has(x.sender)){acks.push(x.id);continue}
    if(x.kind==='signal'){await receiveSignal({ip:Internet.routeFor(x.sender),msg:JSON.stringify(x.body),cloud:true});acks.push(x.id)}
    if(x.kind==='callback'){
     if(!appState.callbackSeen)appState.callbackSeen=[];
     if(!appState.callbackSeen.includes(x.id)){appState.missedCalls.push({id:x.id,from:x.sender,at:x.body.at,read:false});appState.callbackSeen.push(x.id);appState.callbackSeen=appState.callbackSeen.slice(-500);appState.missedCalls=appState.missedCalls.slice(-100);window.api?.notify?.('Bloop',friends.get(x.sender).display+' просит перезвонить')}
     acks.push(x.id)
    }
   }
   if(saveStateToStorage()&&acks.length)await call('/ack',{ids:acks});
   refreshUI();renderRequests();renderMissedCalls();updateNotifBadge();renderActiveTab();reconnectKnownFriends();
  }catch(e){ready=false;status('cloud-find-status','Сетевой сервер временно недоступен');$('internet-dot').dataset.state='offline';$('internet-label').textContent='Сервер недоступен'}finally{syncing=false}
 }
 function signal(to,data){
  if(!ready||!friends.has(to)||!data)return false;
  chain=chain.catch(()=>{}).then(()=>call('/send',{to,kind:'signal',data})).catch(e=>{console.warn('Cloud signal:',e.message)});
  return true
 }
 async function search(){
  const result=$('cloud-search-result');result.textContent='';if(!ready)return;
  const query=$('cloud-query').value.trim();if(!query)return;
  $('cloud-search').disabled=true;status('cloud-find-status','Поиск…');
  try{const r=await call('/search',{username:query});if(!r.user){status('cloud-find-status','Такого юзернейма нет');return}
   const u=r.user,row=document.createElement('div');row.className='cloud-user-row';const avatar=document.createElement('div');avatar.className='cloud-user-avatar';avatar.textContent=(u.display||u.username)[0].toUpperCase();const info=document.createElement('div'),n=document.createElement('strong'),small=document.createElement('small');n.textContent=u.display;small.textContent='@'+u.username+' · '+(u.online?'в сети':'не в сети');info.append(n,small);row.append(avatar,info);
   const btn=document.createElement('button');btn.className='brutal-btn';btn.textContent={self:'Это ты',friend:'Открыть',sent:'Отправлено',incoming:'Принять',none:'Добавить'}[r.relationship]||'Добавить';btn.disabled=['self','sent'].includes(r.relationship);
   btn.onclick=async()=>{btn.disabled=true;try{if(r.relationship==='friend'){await sync();const c=appState.contacts.find(c=>c.friendCode===u.code);if(c){closeModal('find-user-modal');appState.activeTab='contacts';switchChat(c.id)}return}
   if(r.relationship==='incoming')await call('/friend/respond',{code:u.code,action:'accept'});else await call('/friend/request',{code:u.code});await sync();await search()}catch(e){status('cloud-find-status',e.message);btn.disabled=false}};
   row.append(btn);result.append(row);status('cloud-find-status','');
  }catch(e){status('cloud-find-status',e.message)}finally{$('cloud-search').disabled=!ready}
 }
 function setupUI(){
  $('cloud-search').onclick=search;$('cloud-query').onkeydown=e=>{if(e.key==='Enter')search()};$('cloud-open-account').onclick=openAccount;$('cloud-profile-account').onclick=openAccount;$('cloud-register').onclick=()=>register();$('cloud-login').onclick=()=>register(true);
  $('cloud-recovery-copy').onclick=async()=>{if(!auth)return;if(await showCustomConfirm('Этот ключ даёт полный доступ к аккаунту. Сохрани его в безопасном месте и никому не отправляй. Скопировать?','Ключ восстановления')){window.api.writeClipboard(auth.token);showToast('Ключ скопирован')}};
  refreshUI()
 }
 async function init(){
  if(!configured)return;
  try{const v=await window.api.cloudVaultRead();if(v&&appState.user.cloudUsername===v.username){const r=await call('/me',{},v.token);if(r.user.code!==appState.user.friendCode)throw Error('Идентификатор профиля не совпадает');auth=v;await sync()}}
  catch(e){console.warn('Cloud init:',e.message)}
  let lastPoll=0;setInterval(()=>{const period=isInCall||startCall.connecting||incomingOfferData?6000:12000;if(auth&&Date.now()-lastPoll>=period){lastPoll=Date.now();sync()}},3000)
 }
 return {init,setupUI,refreshUI,renderRequests,call,signal,isFriend:code=>friends.has(code)||appState.contacts.some(c=>c.cloud&&c.friendCode===code&&!c.cloudRemoved),get ready(){return ready},get incomingCount(){return incoming.length}};
})();
