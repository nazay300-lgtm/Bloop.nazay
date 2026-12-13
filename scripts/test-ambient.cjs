const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'..'),file=path.join(root,'.ambient-test.html');
app.commandLine.appendSwitch('disable-gpu');
async function run(){
 fs.writeFileSync(file,`<!doctype html><html><head><link rel="stylesheet" href="live/live.css"><link rel="stylesheet" href="live/ambient.css"><style>html,body{margin:0;height:100%}#root{position:fixed;inset:0}</style></head><body><div id="root"></div><script src="live/assets.js"></script><script src="live/ambient.js"></script><script>const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,...args){return kind==='webgl'||kind==='webgl2'?null:original.call(this,kind,...args)}</script><script src="live/live-engine.js"></script><script>window.live=BloopLive.create(document.getElementById('root'),BloopLiveArt.main)</script></body></html>`);
 const w=new BrowserWindow({show:false,width:1280,height:720,webPreferences:{contextIsolation:true,backgroundThrottling:false}});
 await w.loadFile(file);w.showInactive();
 const result=await w.webContents.executeJavaScript(`(async()=>{
  const wait=ms=>new Promise(r=>setTimeout(r,ms)),until=async fn=>{for(let i=0;i<100;i++){if(fn())return true;await wait(50)}return false};
  const loaded=await until(()=>live.stats().ambient),fallback=live.stats().failed&&!live.stats().ready;
  const names=['.ambient-surface','.ambient-beam','.ambient-ice-light','.ambient-ice-reflection','.ambient-bubble'];
  const sample=()=>names.map(sel=>{const x=document.querySelector(sel),s=getComputedStyle(x);return [s.transform,s.opacity,s.maskPosition,s.filter].join('|')});
  const first=sample();await wait(850);const second=sample();
  const changes=names.map((name,i)=>({name,changed:first[i]!==second[i]}));
  const count=document.querySelectorAll('.ambient-bubble').length;
  const mode=()=>document.querySelector('.live-ambient').classList.contains('ambient-running');
  live.setMode('eco');const eco=!mode();live.setMode('rich');const resume=mode();
  live.setVisible(false);const hidden=!mode();live.setVisible(true);live.setOff(true);const off=!mode();live.setOff(false);
  const back=mode();return {loaded,fallback,changes,count,eco,resume,hidden,off,back}
 })()`);
 console.log(JSON.stringify(result));for(const k of ['loaded','fallback','eco','resume','hidden','off','back'])assert(result[k],k);assert.equal(result.count,42);for(const x of result.changes)assert(x.changed,x.name+' did not animate without WebGL');
 const a=await w.webContents.capturePage();await new Promise(r=>setTimeout(r,900));const b=await w.webContents.capturePage();assert(!a.isEmpty()&&!b.isEmpty(),'empty screenshot');const p=a.toBitmap(),q=b.toBitmap();assert.equal(p.length,q.length);let different=0;for(let i=0;i<p.length;i+=4){if(Math.abs(p[i]-q[i])+Math.abs(p[i+1]-q[i+1])+Math.abs(p[i+2]-q[i+2])>16)different++}console.log('Visible changed pixels:',different);assert(different>500,'Animation not visible in captured frame');
 const out=path.join(root,'build','ui-preview');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'motion-frame-a.png'),a.toPNG());fs.writeFileSync(path.join(out,'motion-frame-b.png'),b.toPNG());w.destroy();
}
app.whenReady().then(run).then(()=>{fs.rmSync(file,{force:true});app.exit(0)}).catch(e=>{console.error(e);fs.rmSync(file,{force:true});app.exit(1)});
