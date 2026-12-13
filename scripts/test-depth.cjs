const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),fixture=path.join(root,'.bloop-depth-test.html');
const previews=path.join(root,'build','ui-preview');fs.mkdirSync(previews,{recursive:true});
async function capture(win,name){try{await new Promise(r=>setTimeout(r,250));const shot=await win.webContents.capturePage();if(!shot.isEmpty())fs.writeFileSync(path.join(previews,name+'.png'),shot.toPNG());else console.warn('Preview empty:',name)}catch(e){console.warn('Preview unavailable:',name,e.message)}}
const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'bloop-depth-'));app.setPath('userData',temp);
app.commandLine.appendSwitch('disable-gpu');
async function run(){
 const state={user:{nickname:'Test',friendCode:'BLOOP-AAAA-1111',isRegistered:true},contacts:[{id:'a',type:'peer',name:'Север',friendCode:'BLOOP-BBBB-2222',history:[{id:'m1',sender:'me',msgType:'text',text:'Проверка истории',createdAt:Date.now()}]},{id:'b',type:'peer',name:'Волна',friendCode:'BLOOP-CCCC-3333',history:[]}],incomingRequests:[],activeContactId:'a',activeTab:'contacts'};
 const seed='<script>localStorage.setItem("bloop_state",'+JSON.stringify(JSON.stringify(state))+');localStorage.setItem("bloop_effects","off");window.testErrors=[];window.addEventListener("error",e=>window.testErrors.push(e.message));window.addEventListener("unhandledrejection",e=>window.testErrors.push(String(e.reason)));</script>';
 fs.writeFileSync(fixture,fs.readFileSync(path.join(root,'index.html'),'utf8').replace('<script src="intro.js"></script>',seed+'<script src="intro.js"></script>'));
 const win=new BrowserWindow({show:false,width:1280,height:720,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
 await win.loadFile(fixture);win.showInactive();
 // Capture the actual UI, with a local fixture rather than personal user data.
 win.setContentSize(1600,900);await win.webContents.executeJavaScript("(async()=>{await new Promise(r=>setTimeout(r,150));switchChat('a')})()");await capture(win,'main');
 await win.webContents.executeJavaScript("(async()=>{startDevCall();await new Promise(r=>setTimeout(r,150));toggleDevShare()})()");const painted=await win.webContents.executeJavaScript(`(async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));BloopCallLayout.apply($('call-video-grid'));return [...$('call-video-grid').children].every(t=>{const r=t.getBoundingClientRect(),s=getComputedStyle(t);return r.width>10&&r.height>10&&s.visibility==='visible'&&s.display!=='none'&&Number(s.opacity)>.9})})()`);assert(painted,'Call tiles visible before screenshot');await capture(win,'call');
 await win.webContents.executeJavaScript("(async()=>{endCall();switchChat('a')})()");win.setContentSize(1280,720);
 const result=await win.webContents.executeJavaScript(`(async()=>{
  await new Promise(r=>setTimeout(r,150));
  const input=$('chat-input'),checks={};
  checks.loaded=$('stage-3').classList.contains('active')&&$('chat-with-name').textContent==='Север';
  input.value='Черновик A';input.dispatchEvent(new Event('input'));switchChat('b');checks.empty=input.value==='';input.value='Черновик B';input.dispatchEvent(new Event('input'));switchChat('a');checks.draft=input.value==='Черновик A';
  $('depth-pin').click();checks.pin=appState.contacts[0].depthPinned===true&&$('depth-pin').getAttribute('aria-pressed')==='true';
  $('depth-search').click();$('depth-query').value='истории';$('depth-query').dispatchEvent(new Event('input'));checks.search=$('depth-match-count').textContent==='1 / 1'&&!!document.querySelector('.depth-current-match');$('depth-close-search').click();
  startEditMessage(appState.contacts[0].history[0],appState.contacts[0]);checks.edit=!$('btn-send').disabled;cancelEditMessage();checks.restore=input.value==='Черновик A';
  Depth.received(appState.contacts[1]);checks.unread=appState.contacts[1].depthUnread===1;switchChat('b');checks.read=appState.contacts[1].depthUnread===0;
  $('depth-mood').value='polar';$('depth-mood').dispatchEvent(new Event('change'));checks.mood=document.body.dataset.depthMood==='polar';
  $('depth-share-quality').value='smooth';$('depth-share-quality').dispatchEvent(new Event('change'));checks.capture=Depth.captureConstraints().frameRate.max===60;
  startDevCall();await new Promise(r=>setTimeout(r,70));checks.dev=BloopScenes.current==='call'&&$('call-video-grid').children.length===3&&getComputedStyle($('main-scene')).display==='none';
  openCallSettings();checks.volume=!!$('participant-mute-list').querySelector('.depth-volume input');$('depth-deafen').checked=true;$('depth-deafen').dispatchEvent(new Event('change'));checks.deafen=Depth.deafened;
  minimizeCall();checks.mini=BloopScenes.current==='mini'&&isInCall;expandCall();endCall();checks.end=BloopScenes.current==='main'&&!isInCall&&!Depth.deafened;
  return {checks,errors:window.testErrors};
 })()`);
 for(const [w,h] of [[900,540],[1280,720],[1600,900]]){win.setContentSize(w,h);const fit=await win.webContents.executeJavaScript(`(async()=>{await new Promise(r=>setTimeout(r,80));const s=$('stage-3').getBoundingClientRect(),sidebar=document.querySelector('.glacier-sidebar').getBoundingClientRect(),input=document.querySelector('.input-pill').getBoundingClientRect(),head=document.querySelector('.chat-header-cloud').getBoundingClientRect(),chat=$('chat-messages').getBoundingClientRect(),quit=$('btn-quit-app').getBoundingClientRect();return sidebar.right<=head.left+1&&head.top>=s.top-1&&head.bottom<=chat.top+1&&chat.bottom<=input.top+1&&input.bottom<=s.bottom+1&&input.right<=s.right+1&&quit.bottom<=s.bottom+1&&input.height>30&&chat.height>0})()`);assert(fit,'North main scene overflow '+w+'x'+h)}
 win.destroy();console.log(JSON.stringify(result));assert.deepEqual(result.errors,[]);for(const [k,v] of Object.entries(result.checks))assert(v,'Depth '+k);
 console.log('Depth renderer integration checks OK');
}
app.whenReady().then(run).then(()=>{fs.rmSync(fixture,{force:true});app.exit(0)}).catch(e=>{console.error(e);fs.rmSync(fixture,{force:true});app.exit(1)});
