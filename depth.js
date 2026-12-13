/* Depth: local chat conveniences, audio controls, preferences. No new network protocol. */
const Depth=(()=>{
const defaults={motion:'balanced',mood:'ocean',quality:'720',volumes:{}};
function read(k,fallback){try{const x=JSON.parse(localStorage.getItem(k));return x&&typeof x==='object'&&!Array.isArray(x)?x:fallback}catch{return fallback}}
let prefs={...defaults,...read('bloop_depth_preferences',{})},drafts=read('bloop_depth_drafts',{}),draftTimer=0,visibleChat=null,matchIndex=0,unreadCall=0;
if(!prefs.volumes||typeof prefs.volumes!=='object')prefs.volumes={};
const api={rebuilding:false,deafened:false};
const active=()=>appState.contacts.find(c=>c.id===appState.activeContactId);
const put=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}};
function savePrefs(){put('bloop_depth_preferences',prefs)}
function applyPrefs(){
 document.body.dataset.depthMotion=['eco','balanced','rich'].includes(prefs.motion)?prefs.motion:'balanced';
 document.body.dataset.depthMood=['ocean','polar','night'].includes(prefs.mood)?prefs.mood:'ocean';
}
function nearBottom(el){return el.scrollHeight-el.clientHeight-el.scrollTop<90}
function viewable(){return BloopScenes.current!=='call'&&!document.hidden&&!document.body.classList.contains('window-hidden')}
function rememberDraft(){
 if(!visibleChat||editingMsgId)return;
 const text=$('chat-input').value.slice(0,16000);
 if(text)drafts[visibleChat]=text;else delete drafts[visibleChat];
 clearTimeout(draftTimer);draftTimer=setTimeout(()=>put('bloop_depth_drafts',drafts),350);
}
function restoreDraft(){const c=active();$('chat-input').value=c&&typeof drafts[c.id]==='string'?drafts[c.id].slice(0,16000):'';updateComposer()}
function clearDraft(c){delete drafts[c.id];put('bloop_depth_drafts',drafts);updateComposer()}
function updateComposer(){const input=$('chat-input'),n=input.value.length;$('depth-characters').textContent=n>1200?n+' / 16000':'';$('depth-draft-note').textContent=n&&!editingMsgId?'Черновик':'';$('btn-send').disabled=!input.value.trim();$('btn-send').classList.toggle('ready-send',!!input.value.trim());}
function inputChanged(){rememberDraft();updateComposer()}
function beforeSwitch(){rememberDraft();closeSearch();visibleChat=null}
function afterSwitch(c){visibleChat=c.id;if(viewable()){c.depthUnread=0;saveStateToStorage();renderActiveTab()}restoreDraft();autoResizeInput();$('chat-messages').scrollTop=$('chat-messages').scrollHeight;chatChanged()}
function compare(a,b,status){const score=c=>c.depthPinned?1:0;const online=c=>status&&status(c).state!=='offline'?1:0;return score(b)-score(a)||Number(b.depthUnread>0)-Number(a.depthUnread>0)||online(b)-online(a)||String(a.name).localeCompare(String(b.name),'ru')}
function header(c){const b=$('depth-pin');if(!b)return;b.setAttribute('aria-pressed',String(!!c?.depthPinned));b.title=c?.depthPinned?'Открепить чат':'Закрепить чат';b.disabled=!c}
function decorateContact(el,c){el.tabIndex=0;el.setAttribute('role','button');el.setAttribute('aria-label',String(c.name));el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();el.click()}};if(c.depthPinned){const tag=document.createElement('span');tag.className='depth-pin-mark';tag.textContent='★';tag.title='Закреплён';el.append(tag)}if(c.depthUnread>0){const tag=document.createElement('span');tag.className='depth-unread';tag.textContent=c.depthUnread>99?'99+':String(c.depthUnread);el.append(tag)}}
function received(c){if(c.id!==appState.activeContactId||!viewable()||!nearBottom($('chat-messages'))){c.depthUnread=Math.min(999,(Number(c.depthUnread)||0)+1);renderActiveTab()}}
function clearRead(){const c=active();if(c?.depthUnread&&viewable()&&nearBottom($('chat-messages'))){c.depthUnread=0;saveStateToStorage();renderActiveTab()}}
function dayKey(n){if(!Number.isFinite(n))return '';const d=new Date(n);if(!Number.isFinite(d.getTime()))return '';return d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate()}
function daySeparator(chat,msg){const key=dayKey(msg.createdAt);if(!key)return;const last=chat.lastElementChild;if(last?.dataset.day===key)return;const d=new Date(msg.createdAt),today=new Date(),yesterday=new Date();yesterday.setDate(today.getDate()-1);const el=document.createElement('div');el.className='depth-day';el.dataset.day=key;el.textContent=key===dayKey(today.getTime())?'Сегодня':key===dayKey(yesterday.getTime())?'Вчера':d.toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'});chat.append(el)}
function decorateMessage(row,msg,c){row.dataset.day=dayKey(msg.createdAt);if(!api.rebuilding)row.classList.add('depth-arrival');if(msg.msgType!=='text')return;const actions=document.createElement('div');actions.className='depth-message-actions';
 const btn=(title,label,fn)=>{const b=document.createElement('button');b.type='button';b.title=title;b.setAttribute('aria-label',title);b.textContent=label;b.onclick=e=>{e.stopPropagation();fn()};actions.append(b)};
 btn('Копировать текст','⧉',()=>{if(window.api?.writeClipboard){window.api.writeClipboard(String(msg.text));showToast('Текст скопирован')}else showToast('Буфер обмена недоступен')});if(msg.sender==='me')btn('Редактировать','✎',()=>startEditMessage(msg,c));row.append(actions)}
function closeSearch(){const panel=$('depth-search-panel');if(!panel)return;panel.classList.add('hidden');$('depth-query').value='';$('chat-messages').querySelectorAll('.depth-match,.depth-current-match').forEach(el=>el.classList.remove('depth-match','depth-current-match'));matchIndex=0}
function openSearch(){if(!active())return;$('depth-search-panel').classList.remove('hidden');$('depth-query').focus();$('depth-query').select();search(false)}
function search(jump=true,step=0){const q=$('depth-query').value.trim().toLocaleLowerCase(),c=active();const ids=new Set(q?(c?.history||[]).filter(m=>m.msgType==='text'&&String(m.text).toLocaleLowerCase().includes(q)).map(m=>m.id):[]);const matches=[];$('chat-messages').querySelectorAll('.message-bubble').forEach(el=>{const hit=ids.has(el.dataset.msgId);el.classList.toggle('depth-match',hit);el.classList.remove('depth-current-match');if(hit)matches.push(el)});matchIndex=matches.length?(matchIndex+step+matches.length)%matches.length:0;$('depth-match-count').textContent=q?(matches.length?(matchIndex+1)+' / '+matches.length:'Нет совпадений'):'';$('depth-prev').disabled=$('depth-next').disabled=!matches.length;if(matches.length){matches[matchIndex].classList.add('depth-current-match');if(jump)matches[matchIndex].scrollIntoView({block:'center',behavior:'auto'})}}
function chatChanged(){const chat=$('chat-messages');$('depth-chat-empty').classList.toggle('hidden',!!chat.querySelector('.message-row'));$('depth-latest').classList.toggle('hidden',nearBottom(chat));if(!$('depth-search-panel').classList.contains('hidden'))search(false)}
function volume(key){const n=Number(prefs.volumes[key]);return Number.isFinite(n)?Math.max(0,Math.min(1,n)):1}
function addVolume(row,key,onChange){const box=document.createElement('div');box.className='depth-volume';const slider=document.createElement('input');slider.type='range';slider.min='0';slider.max='100';slider.step='5';slider.value=String(Math.round(volume(key)*100));slider.setAttribute('aria-label','Громкость участника');const n=document.createElement('small');n.textContent=slider.value+'%';slider.oninput=()=>{prefs.volumes[key]=Number(slider.value)/100;n.textContent=slider.value+'%';onChange()};slider.onchange=savePrefs;box.append(slider,n);row.append(box)}
function captureConstraints(){const q=prefs.quality;const w=q==='1080'?1920:1280,h=q==='1080'?1080:720,f=q==='smooth'?60:q==='1080'?30:24;return {width:{ideal:w,max:w},height:{ideal:h,max:h},frameRate:{ideal:f,max:f}}}
function callUnread(){unreadCall=Math.min(99,unreadCall+1);for(const id of ['btn-dock-chat','btn-call-messages'])$(id).dataset.unread=String(unreadCall)}
function clearCallUnread(){unreadCall=0;for(const id of ['btn-dock-chat','btn-call-messages'])delete $(id).dataset.unread}
function resetCall(){api.deafened=false;$('depth-deafen').checked=false;clearCallUnread()}
function setup(){
 applyPrefs();for(const [id,key,values] of [['depth-motion','motion',['eco','balanced','rich']],['depth-mood','mood',['ocean','polar','night']],['depth-share-quality','quality',['720','1080','smooth']]]){const el=$(id);el.value=values.includes(prefs[key])?prefs[key]:defaults[key];el.onchange=()=>{prefs[key]=el.value;applyPrefs();savePrefs()}}
 $('depth-deafen').onchange=()=>{api.deafened=$('depth-deafen').checked;applyAudioSettings()};
 $('depth-pin').onclick=()=>{const c=active();if(!c)return;c.depthPinned=!c.depthPinned;saveStateToStorage();renderActiveTab();showToast(c.depthPinned?'Чат закреплён':'Чат откреплён')};
 $('depth-search').onclick=()=>{$('depth-search-panel').classList.contains('hidden')?openSearch():closeSearch()};$('depth-close-search').onclick=closeSearch;
 $('depth-query').oninput=()=>{matchIndex=0;search()};$('depth-next').onclick=()=>search(true,1);$('depth-prev').onclick=()=>search(true,-1);
 $('depth-query').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();search(true,e.shiftKey?-1:1)}};
 $('depth-latest').onclick=()=>{$('chat-messages').scrollTop=$('chat-messages').scrollHeight;clearRead();chatChanged()};
 $('chat-messages').addEventListener('scroll',()=>{$('depth-latest').classList.toggle('hidden',nearBottom($('chat-messages')));clearRead()},{passive:true});
 window.addEventListener('beforeunload',()=>{rememberDraft();put('bloop_depth_drafts',drafts)});
 window.addEventListener('focus',clearRead);
 new MutationObserver(clearRead).observe(document.body,{attributes:true,attributeFilter:['data-bloop-scene','class']});
 new MutationObserver(()=>{const n=$('call-video-grid').querySelectorAll(':scope > .video-container:not(#my-screen-container):not(#dev-share-tile)').length;$('depth-call-count').textContent=n?n+' в звонке':''}).observe($('call-video-grid'),{childList:true});
 document.addEventListener('keydown',e=>{if(e.isComposing||isCapturingBind||document.querySelector('.modal-overlay.active')||BloopScenes.phase!=='idle')return;
 if(BloopScenes.current==='call'){if(e.key==='Escape'){if(!$('call-settings-panel').classList.contains('hidden'))closeCallSettings();else if(isCallChatOpen())$('call-chat-panel').classList.add('hidden');}return}
 if(e.ctrlKey&&!e.altKey&&e.code==='KeyK'){e.preventDefault();$('contact-filter').focus();$('contact-filter').select()}
 if(e.ctrlKey&&!e.altKey&&e.code==='KeyF'&&active()){e.preventDefault();openSearch()}
 if(e.key==='Escape'&&!$('depth-search-panel').classList.contains('hidden'))closeSearch();
 if(e.key==='ArrowUp'&&e.target===$('chat-input')&&!e.target.value&&!editingMsgId){const c=active(),m=(c?.history||[]).slice().reverse().find(x=>x.sender==='me'&&x.msgType==='text');if(m){e.preventDefault();startEditMessage(m,c)}}
 });
 updateComposer()
}
Object.assign(api,{setup,compare,header,decorateContact,received,nearBottom,daySeparator,decorateMessage,chatChanged,beforeSwitch,afterSwitch,rememberDraft,restoreDraft,inputChanged,clearDraft,volume,addVolume,captureConstraints,callUnread,clearCallUnread,resetCall});return api
})();