const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'..'),file=path.join(root,'.live-test.html');
async function run(){
 fs.writeFileSync(file,'<!doctype html><html><head><link rel="stylesheet" href="live/live.css"><link rel="stylesheet" href="live/ambient.css"><style>html,body{margin:0;height:100%}#root{position:fixed;inset:0}</style></head><body><div id="root"></div><script src="live/assets.js"></script><script src="live/ambient.js"></script><script src="live/live-engine.js"></script><script>window.live=BloopLive.create(document.getElementById("root"),BloopLiveArt.main)</script></body></html>');
 const w=new BrowserWindow({show:false,width:1280,height:720,webPreferences:{contextIsolation:true,backgroundThrottling:false}});
 await w.loadFile(file);w.showInactive();
 const result=await w.webContents.executeJavaScript(`(async()=>{
  const wait=ms=>new Promise(r=>setTimeout(r,ms)),until=async fn=>{for(let i=0;i<100;i++){if(fn())return true;await wait(50)}return false};
  const loaded=await until(()=>live.layer.dataset.loaded==='true');const state=live.stats();
  const [mask,flow]=BloopLive.maps('main'),ctx=mask.getContext('2d');
  const px=(x,y)=>[...ctx.getImageData(x,y,1,1).data];
  const masks=px(8,72)[1]>240&&px(190,72)[1]<10&&px(190,1)[0]>240&&px(190,120)[0]<10;
  let gpu=null;
  if(state.ready){const draws=await until(()=>live.stats().frames>3);live.setMode('eco');await wait(100);const paused=live.stats();await wait(100);const eco=!paused.running&&live.stats().frames===paused.frames;
   live.setMode('rich');const resume=await until(()=>live.stats().frames>paused.frames);
   live.setVisible(false);await wait(100);const hidden=!live.stats().running;
   live.setVisible(true);live.setOff(true);const off=!live.stats().running;
   live.setOff(false);gpu={draws,eco,resume,hidden,off};
  }
  return {loaded,masks,flow:flow.width===256,gpu,state,poster:live.layer.querySelector('img').naturalWidth>1200};
 })()`);
 console.log(JSON.stringify(result));assert(result.loaded&&result.masks&&result.flow&&result.poster,'art or masks failed');if(result.gpu)for(const [k,v] of Object.entries(result.gpu))assert(v,k);else console.warn('Hardware WebGL unavailable in CI; separate motion test covers optical fallback');
 fs.mkdirSync(path.join(root,'build','ui-preview'),{recursive:true});const shot=await w.webContents.capturePage();if(!shot.isEmpty())fs.writeFileSync(path.join(root,'build','ui-preview','live-art.png'),shot.toPNG());w.destroy();
}
app.whenReady().then(run).then(()=>{fs.rmSync(file,{force:true});app.exit(0)}).catch(e=>{console.error(e);fs.rmSync(file,{force:true});app.exit(1)});
