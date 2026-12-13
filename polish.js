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
 function decorateContact(el,c){el.dataset.polishContact=c.id;el.tabIndex=0;el.setAttribute('role','button');if(c.id===appState.activeContactId)el.setAttribute('aria-current','true');el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();switchChat(c.id)}};const n=unread(c);if(n){const b=document.createElement('span');b.className='polish-unread';b.textContent=n>99?'99+':String(n);b.setAttribute('aria-label',n+' непрочитанных');el.append(b)}else if(c.polishDraft&&c.id!==appState.activeContactId){const sub=el.querySelector('.contact-copy small');if(sub){sub.textContent='Черновик: '+String(c.polishDraft).replace(/\s+/g,' ').slice(0,30);sub.classList.add('polish-draft')}}}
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
 function resetAudio(){deafened=false;volumes.clear();$('polish-deafen').checked=false}
 function setup(){
  $('polish-search').onclick=()=>bar().classList.contains('hidden')?openSearch():closeSearch();
  $('polish-close-search').onclick=()=>{closeSearch();$('chat-input').focus()};
  $('polish-query').oninput=()=>{matchIndex=0;matchIds=[];refreshSearch(true)};
  $('polish-query').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();moveSearch(e.shiftKey?-1:1)}};
  $('polish-prev').onclick=()=>moveSearch(-1);$('polish-next').onclick=()=>moveSearch(1);
  $('polish-jump').onclick=()=>jump();$('chat-messages').addEventListener('scroll',updateJump,{passive:true});
  $('polish-copy-message').onclick=async e=>{e.stopPropagation();const msg=messageMenuTarget?.msg;hideContextMenus();if(msg?.msgType!=='text')return;try{if(window.api?.writeClipboard){const ok=await window.api.writeClipboard(msg.text);if(ok===false)throw Error('clipboard')}else await navigator.clipboard.writeText(msg.text);showToast('Текст скопирован')}catch{showToast('Не удалось скопировать текст')}};
  $('polish-deafen').onchange=()=>{deafened=$('polish-deafen').checked;applyAudioSettings()};
  document.addEventListener('keydown',e=>{if(isCapturingBind||e.isComposing||e.defaultPrevented)return;const modal=document.querySelector('.modal-overlay.active');if(e.key==='Escape'&&!modal){if(!bar().classList.contains('hidden')){closeSearch();$('chat-input').focus();e.preventDefault()}else if(editingMsgId){cancelEditMessage();e.preventDefault()}else if(isInCall){$('call-chat-panel').classList.add('hidden');$('call-settings-panel').classList.add('hidden')}}if(modal||document.body.dataset.bloopScene==='call')return;if(e.ctrlKey&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='k'){e.preventDefault();$('contact-filter').focus();$('contact-filter').select()}if(e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='f'&&active()){e.preventDefault();openSearch()}});
  const readVisible=()=>{if(visible()&&markRead(active())){saveStateToStorage();renderActiveTab()}};
  document.addEventListener('visibilitychange',readVisible);new MutationObserver(readVisible).observe(document.body,{attributes:true,attributeFilter:['class','data-bloop-scene']});
  window.addEventListener('beforeunload',()=>{rememberDraft();if(saveTimer)flushDraft()});
  $('toast-container').setAttribute('role','status');$('toast-container').setAttribute('aria-live','polite');
  autoResizeInput();
 }
 return {setup,active,disableDrafts,rememberDraft,restoreDraft,beforeSwitch,markRead,received,decorateContact,tabBadges,nearBottom,jump,newBelow,closeSearch,refreshSearch,getVolume,volumeControl,resetAudio,get deafened(){return deafened},get replaying(){return replaying},set replaying(v){replaying=v}};
})();
