const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),file=path.join(root,'.cinematic-media-test.html');
async function run(){
 fs.writeFileSync(file,'<!doctype html><html><body data-bloop-scene="main" data-depth-motion="balanced"><div id="arctic-world"></div><div id="abyss-call-art"></div><script src="cinematic/playback.js"></script></body></html>');
 const win=new BrowserWindow({show:false,width:900,height:540,webPreferences:{contextIsolation:true,backgroundThrottling:false}});
 await win.loadFile(file);win.showInactive();
 const result=await win.webContents.executeJavaScript(`(async()=>{
  const assertable={};const wait=ms=>new Promise(r=>setTimeout(r,ms));
  async function until(fn){for(let i=0;i<100;i++){if(fn())return true;await wait(50)}return false}
  assertable.posters=await BloopCinematic.ready;
  const c=document.querySelector('#arctic-world video'),v=document.querySelector('#abyss-call-art video');
  assertable.chat=await until(()=>!c.paused&&c.currentTime>0&&v.paused);
  document.body.dataset.bloopScene='call';
  assertable.call=await until(()=>c.paused&&!v.paused&&v.currentTime>0);
  document.body.dataset.depthMotion='eco';
  assertable.eco=await until(()=>c.paused&&v.paused&&!document.querySelector('.cinematic-playing'));
  document.body.dataset.depthMotion='rich';
  assertable.resume=await until(()=>!v.paused&&c.paused);
  document.body.classList.add('window-hidden');
  assertable.hidden=await until(()=>c.paused&&v.paused);
  document.body.classList.remove('window-hidden');document.body.classList.add('effects-off');
  assertable.off=await until(()=>c.paused&&v.paused&&!document.querySelector('.cinematic-playing'));
  document.body.classList.remove('effects-off');document.body.dataset.bloopScene='main';
  assertable.return=await until(()=>!c.paused&&v.paused);
  return assertable;
 })()`);
 win.destroy();console.log(result);for(const [k,v] of Object.entries(result))assert.equal(v,true,k);
}
app.whenReady().then(run).then(()=>{fs.rmSync(file,{force:true});app.exit(0)}).catch(e=>{console.error(e);fs.rmSync(file,{force:true});app.exit(1)});
