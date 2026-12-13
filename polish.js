/* Flow: local UI state, no changes to the network protocol. */
const Polish=(()=>{
 let replaying=false,deafened=false,saveTimer=0,below=0,matchIds=[],matchIndex=0,volumes=new Map(),renderedContact=null,draftsDisabled=false;
 const active=()=>appState.contacts.find(c=>c.id===appState.activeContactId);
 const unread=c=>Math.min(999,Math.max(0,Number(c?.polishUnread)||0));
 const visible=()=>!document.hidden&&!document.body.classList.contains('window-hidden')&&document.body.dataset.bloopScene!=='call'&&$('stage-3').classList.contains('active');
 function flushDraft(){clearTimeout(saveTimer);saveTimer=0;if(!draftsDisabled)saveStateToStorage()}
 function rememberDraft(){const c=active();if(draftsDisabled||!c||renderedContact!==c.id||editingMsgId)return;const value=$('chat-input').value.slice(0,16000);if((c.polishDraft||'')===value)return;c.polishDraft=value;clearTimeout(saveTimer);saveTimer=setTimeout(flushDraft,350)}
 function restoreDraft(c){renderedContact=c?.id??null;$('chat-input').value=typeof c?.polishDraft==='string'?c.polishDraft:'';autoResizeInput()}
 function beforeSwitch(){rememberDraft();if(saveTimer)flushDraft();closeSearch();below=0;clearTimeout(typingTimeout);$('typing-indicator').classList.add('hidden')}
 function disableDrafts(){draftsDisabled=true;clearTimeout(saveTimer);saveTimer=0;renderedContact=null}
 function markRead(c){if(c&&unread(c)){c.polishUnread=0;return true}return false}
 function received(c){if(c.id!==appState.activeContactId||!visible()){c.polishUnread=Math.min(999,unread(c)+1);renderActiveTab()}}
 function comparePinned(a,b){return Number(!!b.flowPinned)-Number(!!a.flowPinned)}
 function togglePin(c){if(!c)return;const old=c.flowPinned;c.flowPinned=!old;if(!saveStateToStorage()){c.flowPinned=old;return showToast('Не удалось сохранить закрепление')}renderActiveTab()}
 function decorateContact(el,c){el.dataset.polishContact=c.id;el.tabIndex=0;el.setAttribute('role','button');if(c.id===appState.activeContactId)el.setAttribute('aria-current','true');el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();switchChat(c.id)}else if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();const r=el.getBoundingClientRect();showContactContextMenu(c,r.left+8,r.bottom)}};if(c.flowPinned){const pin=document.createElement('span');pin.className='flow-pin';pin.title='Закреплённый чат';pin.setAttribute('aria-label','Закреплённый чат');pin.innerHTML='<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"><path d="m5 2 9 9-4 1-2 3-2-5-5-2 3-2z"/></svg>';el.querySelector('.contact-copy strong')?.append(pin)}const n=unread(c);if(n){const b=document.createElement('span');b.className='polish-unread';b.textContent=n>99?'99+':String(n);b.setAttribute('aria-label',n+' непрочитанных');el.append(b)}else if(c.polishDraft&&c.id!==appState.activeContactId){const sub=el.querySelector('.contact-copy small');if(sub){sub.textContent='Черновик: '+String(c.polishDraft).replace(/\s+/g,' ').slice(0,30);sub.classList.add('polish-draft')}}}
 function dateKey(ms){if(!Number.isFinite(ms))return '';const d=new Date(ms);if(!Number.isFinite(d.getTime()))return '';return [d.getFullYear(),d.getMonth(),d.getDate()].join('-')}
 function dayLabel(ms){const d=new Date(ms),now=new Date(),y=new Date();y.setDate(y.getDate()-1);return dateKey(ms)===dateKey(now.getTime())?'Сегодня':dateKey(ms)===dateKey(y.getTime())?'Вчера':d.toLocaleDateString('ru-RU',{day:'numeric',month:'long',...(d.getFullYear()===now.getFullYear()?{}:{year:'numeric'})})}
 function divider(ms){const el=document.createElement('div');el.className='flow-day';el.textContent=dayLabel(ms);return el}
 function decorateMessage(row,bubble,msg,contact){
  const chat=$('chat-messages'),key=dateKey(msg.createdAt);
  row.dataset.flowDay=key;if(key){row.dataset.flowTime=String(msg.createdAt);const last=chat.lastElementChild;if(last?.dataset.flowDay!==key)chat.append(divider(msg.createdAt))}
  const btn=document.createElement('button');btn.type='button';btn.className='flow-message-menu';btn.textContent='···';btn.title='Действия с сообщением';btn.setAttribute('aria-label',btn.title);
  btn.onclick=e=>{e.stopPropagation();const r=btn.getBoundingClientRect();showMessageContextMenu(msg,contact,r.left,r.bottom)};row.append(btn)
 }
 function rebuildDays(){const chat=$('chat-messages');for(const d of chat.querySelectorAll('.flow-day'))d.remove();let last='';for(const row of chat.querySelectorAll('.message-row')){const key=row.dataset.flowDay||'';if(key&&key!==last)row.before(divider(Number(row.dataset.flowTime)));last=key}}
 function clampMini(){const m=$('mini-call');if(m.classList.contains('hidden')||!m.style.left)return;const r=m.getBoundingClientRect();m.style.left=Math.max(0,Math.min(innerWidth-r.width,r.left))+'px';m.style.top=Math.max(0,Math.min(innerHeight-r.height,r.top))+'px'}
 function toast(c,message){const old=[...c.children].find(el=>el.dataset.flowToast===message&&!el.classList.contains('flow-toast-out'));const t=old||document.createElement('div');if(!old){t.className='toast flow-toast';t.dataset.flowToast=message;t.textContent=message;c.append(t)}clearTimeout(t.flowTimer);while(c.children.length>3)c.firstElementChild.remove();t.flowTimer=setTimeout(()=>{t.classList.add('flow-toast-out');setTimeout(()=>t.remove(),190)},3000)}
 function tabBadges(){for(const [id,type] of [['tab-contacts','peer'],['tab-groups','group']]){const n=appState.contacts.filter(c=>c.type===type&&!c.hiddenFromList).reduce((a,c)=>a+unread(c),0);const tab=$(id);tab.dataset.unread=n?(n>99?'99+':String(n)):''}}
 function nearBottom(){const c=$('chat-messages');return c.scrollHeight-c.clientHeight-c.scrollTop<90}
 function updateJump(){const b=$('polish-jump');if(nearBottom())below=0;b.classList.toggle('hidden',nearBottom());b.querySelector('span').textContent=below?below+' новых':'Вниз'}
 function jump(now=false){const c=$('chat-messages');below=0;c.scrollTo({top:c.scrollHeight,behavior:now||document.body.classList.contains('effects-off')||matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});updateJump()}
 function newBelow(){below++;updateJump()}
 const bar=()=>$('polish-search-bar');
 function closeSearch(){bar().classList.add('hidden');$('polish-search').setAttribute('aria-expanded','false');$('polish-query').value='';matchIds=[];matchIndex=0;for(const b of $('chat-messages').querySelectorAll('.polish-match,.polish-current-match'))b.classList.remove('polish-match','polish-current-match')}
 function highlight(scroll){const rows=[...$('chat-messages').querySelectorAll('[data-msg-id]')];const chosen=matchIds[matchIndex];for(const b of rows){b.classList.toggle('polish-match',matchIds.includes(b.dataset.msgId));b.classList.toggle('polish-current-match',b.dataset.msgId===chosen)}$('polish-match-count').textContent=matchIds.length?(matchIndex+1)+' / '+matchIds.length:$('polish-query').value?'Нет совпадений':'';$('polish-prev').disabled=$('polish-next').disabled=!matchIds.length;if(scroll&&chosen)rows.find(b=>b.dataset.msgId===chosen)?.scrollIntoView({block:'center',behavior:'auto'})}
 function refreshSearch(scroll=false){if(bar().classList.contains('hidden'))return;const q=$('polish-query').value.trim().toLocaleLowerCase();const old=matchIds[matchIndex];matchIds=q?(active()?.history||[]).filter(m=>m.msgType==='text'&&String(m.text).toLocaleLowerCase().includes(q)).map(m=>String(m.id)):[];matchIndex=Math.max(0,matchIds.indexOf(old));highlight(scroll)}
 function openSearch(){if(!active())return;bar().classList.remove('hidden');$('polish-search').setAttribute('aria-expanded','true');$('polish-query').focus();refreshSearch()}
 function moveSearch(d){if(!matchIds.length)return;matchIndex=(matchIndex+d+matchIds.length)%matchIds.length;highlight(true)}
 const getVolume=k=>volumes.get(k)??1;
 function volumeControl(k,onChange){const row=document.createElement('div');row.className='polish-volume';const range=document.createElement('input');range.type='range';range.min='0';range.max='100';range.step='5';range.value=String(Math.round(getVolume(k)*100));range.setAttribute('aria-label','Громкость участника');const value=document.createElement('span');value.textContent=range.value+'%';range.oninput=()=>{volumes.set(k,Number(range.value)/100);value.textContent=range.value+'%';onChange()};row.append(range,value);return row}
 function setDeafen(value){deafened=!!value;$('polish-deafen').checked=deafened;for(const id of ['flow-deafen','flow-mini-deafen']){const b=$(id);b.setAttribute('aria-pressed',String(deafened));b.title=deafened?'Включить входящий звук':'Отключить входящий звук';b.setAttribute('aria-label',b.title)}applyAudioSettings()}
 function resetAudio(){volumes.clear();setDeafen(false)}
 function setup(){
  $('polish-search').onclick=()=>bar().classList.contains('hidden')?openSearch():closeSearch();
  $('polish-close-search').onclick=()=>{closeSearch();$('chat-input').focus()};
  $('polish-query').oninput=()=>{matchIndex=0;matchIds=[];refreshSearch(true)};
  $('polish-query').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();moveSearch(e.shiftKey?-1:1)}};
  $('polish-prev').onclick=()=>moveSearch(-1);$('polish-next').onclick=()=>moveSearch(1);
  $('polish-jump').onclick=()=>jump();$('chat-messages').addEventListener('scroll',updateJump,{passive:true});
  $('polish-copy-message').onclick=async e=>{e.stopPropagation();const msg=messageMenuTarget?.msg;hideContextMenus();if(msg?.msgType!=='text')return;try{if(window.api?.writeClipboard){const ok=await window.api.writeClipboard(msg.text);if(ok===false)throw Error('clipboard')}else await navigator.clipboard.writeText(msg.text);showToast('Текст скопирован')}catch{showToast('Не удалось скопировать текст')}};
  $('polish-deafen').onchange=()=>setDeafen($('polish-deafen').checked);
  for(const id of ['flow-deafen','flow-mini-deafen'])$(id).onclick=()=>{if(isInCall)setDeafen(!deafened)};
  $('flow-pin-contact').onclick=e=>{e.stopPropagation();const c=contextMenuTarget;hideContextMenus();togglePin(c)};
  new MutationObserver(()=>{if(BloopScenes.current==='mini')clampMini()}).observe(document.body,{attributes:true,attributeFilter:['data-bloop-scene']});
  document.addEventListener('keydown',e=>{if(isCapturingBind||e.isComposing||e.defaultPrevented)return;const modal=document.querySelector('.modal-overlay.active');if(e.key==='Escape'&&!modal){if(!bar().classList.contains('hidden')){closeSearch();$('chat-input').focus();e.preventDefault()}else if(editingMsgId){cancelEditMessage();e.preventDefault()}else if(isInCall){$('call-chat-panel').classList.add('hidden');$('call-settings-panel').classList.add('hidden')}}if(modal||document.body.dataset.bloopScene==='call')return;if(e.ctrlKey&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='k'){e.preventDefault();$('contact-filter').focus();$('contact-filter').select()}if(e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='f'&&active()){e.preventDefault();openSearch()}});
  const readVisible=()=>{if(visible()&&markRead(active())){saveStateToStorage();renderActiveTab()}};
  document.addEventListener('visibilitychange',readVisible);new MutationObserver(readVisible).observe(document.body,{attributes:true,attributeFilter:['class','data-bloop-scene']});
  window.addEventListener('beforeunload',()=>{rememberDraft();if(saveTimer)flushDraft()});
  $('toast-container').setAttribute('role','status');$('toast-container').setAttribute('aria-live','polite');
  autoResizeInput();
 }
 return {setup,active,comparePinned,togglePin,decorateMessage,rebuildDays,clampMini,toast,disableDrafts,rememberDraft,restoreDraft,beforeSwitch,markRead,received,decorateContact,tabBadges,nearBottom,jump,newBelow,closeSearch,refreshSearch,getVolume,volumeControl,resetAudio,get deafened(){return deafened},get replaying(){return replaying},set replaying(v){replaying=v}};
})();
