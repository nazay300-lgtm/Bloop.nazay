const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),fixture=path.join(root,'.polish-test.html'),out=path.join(root,'build','ui-preview');app.setPath('userData',fs.mkdtempSync(path.join(require('node:os').tmpdir(),'bloop-polish-')));app.commandLine.appendSwitch('disable-gpu');
async function run(){
 const state={user:{nickname:'Тест',friendCode:'BLOOP-AAAA-1111',isRegistered:true},contacts:[{id:'a',type:'peer',polishDraft:'Сохранённый черновик',name:'Север',friendCode:'BLOOP-BBBB-2222',history:[{id:'m1',sender:'me',msgType:'text',text:'Привет, Север',createdAt:Date.now()}]},{id:'b',type:'peer',name:'Волна',friendCode:'BLOOP-CCCC-3333',history:[]}],incomingRequests:[],activeContactId:'a',activeTab:'contacts'};
 const seed='<script>localStorage.setItem("bloop_state",'+JSON.stringify(JSON.stringify(state))+');localStorage.setItem("bloop_effects","off");window.testErrors=[];window.addEventListener("error",e=>window.testErrors.push(e.message));window.addEventListener("unhandledrejection",e=>window.testErrors.push(String(e.reason)));</script>';
 fs.writeFileSync(fixture,fs.readFileSync(path.join(root,'index.html'),'utf8').replace('<script src="intro.js"></script>',seed+'<script src="intro.js"></script>'));
 const w=new BrowserWindow({show:false,width:1600,height:900,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
 await w.loadFile(fixture);w.showInactive();
 const results=await w.webContents.executeJavaScript(`(async()=>{
  await new Promise(r=>setTimeout(r,150));const checks={},i=$('chat-input'),a=appState.contacts.find(c=>c.id==='a'),b=appState.contacts.find(c=>c.id==='b');
  const type=v=>{i.value=v;i.dispatchEvent(new Event('input'))};
  checks.initial=$('chat-with-name').textContent==='Север'&&i.value==='Сохранённый черновик';checks.day=$('chat-messages').querySelector('.flow-day')?.textContent==='Сегодня';checks.actions=!!$('chat-messages').querySelector('.flow-message-menu');Polish.togglePin(b);checks.pin=$('contact-list').firstElementChild.dataset.polishContact==='b'&&!!$('contact-list').querySelector('.flow-pin');checks.pinSaved=JSON.parse(localStorage.getItem('bloop_state')).contacts.find(c=>c.id==='b').flowPinned===true;Polish.togglePin(b);type('Черновик');switchChat('b');checks.blank=!i.value;type('Другой');switchChat('a');checks.draft=i.value==='Черновик';
  startEditMessage(a.history[0],a);checks.edit=i.value==='Привет, Север'&&!$('btn-send').disabled;cancelEditMessage();checks.restore=i.value==='Черновик';
  $('polish-search').click();$('polish-query').value='север';$('polish-query').dispatchEvent(new Event('input'));checks.search=$('polish-match-count').textContent==='1 / 1'&&!!document.querySelector('.polish-current-match');$('polish-close-search').click();
  Polish.received(b);checks.unread=b.polishUnread===1&&!!document.querySelector('.polish-unread');switchChat('b');checks.read=b.polishUnread===0;
  switchChat('a');for(let n=0;n<35;n++){const m={id:'long-'+n,text:'Строка '+n,sender:'them',msgType:'text'};a.history.push(m);appendMessageToDOM(m,a)}$('chat-messages').scrollTop=0;const last={id:'last',sender:'them',text:'Новое',msgType:'text'};a.history.push(last);appendMessageToDOM(last,a);checks.scroll=$('chat-messages').scrollTop===0&&!$('polish-jump').classList.contains('hidden');Polish.jump(true);
  startDevCall();await new Promise(r=>setTimeout(r,80));openCallSettings();const slider=$('participant-mute-list').querySelector('.polish-volume input');slider.value='45';slider.dispatchEvent(new Event('input'));checks.volume=Polish.getVolume('dev-0')===.45;
  $('flow-deafen').click();checks.deafen=Polish.deafened&&$('polish-deafen').checked&&$('flow-mini-deafen').getAttribute('aria-pressed')==='true';minimizeCall();checks.mini=BloopScenes.current==='mini'&&$('call-settings-panel').classList.contains('hidden');$('flow-mini-deafen').click();checks.quickAudio=!Polish.deafened&&!$('polish-deafen').checked;expandCall();endCall();checks.reset=!Polish.deafened&&Polish.getVolume('dev-0')===1;
  $('toast-container').replaceChildren();showToast('Один');showToast('Один');checks.toastDedup=$('toast-container').children.length===1;for(let n=0;n<5;n++)showToast('Тест '+n);checks.toastCap=$('toast-container').children.length===3;
  return {checks,errors:window.testErrors};
 })()`);
 console.log(JSON.stringify(results));assert.deepEqual(results.errors,[]);for(const [key,ok] of Object.entries(results.checks))assert(ok,key);
 fs.mkdirSync(out,{recursive:true});await w.webContents.executeJavaScript("switchChat('a');$('polish-search').click()");const shot=await w.webContents.capturePage();if(!shot.isEmpty())fs.writeFileSync(path.join(out,'flow-main.png'),shot.toPNG());w.destroy();
}
app.whenReady().then(run).then(()=>{fs.rmSync(fixture,{force:true});app.exit(0)}).catch(e=>{console.error(e);fs.rmSync(fixture,{force:true});app.exit(1)});
