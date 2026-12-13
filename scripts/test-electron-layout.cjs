const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),fixture=path.join(root,'.bloop-layout-test.html');
app.commandLine.appendSwitch('disable-gpu');
async function run(){
 const original=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const html=original.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace('</body>','<script src="intro.js"></script><script src="living-water.js"></script><script src="call-layout.js"></script><script src="frost-scenes.js"></script></body>');
 fs.writeFileSync(fixture,html);
 const win=new BrowserWindow({show:false,width:1280,height:800,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
 await win.loadFile(fixture);win.showInactive();
 const motion=await win.webContents.executeJavaScript(`(async()=>{const world=document.getElementById('arctic-world'),water=world.querySelector('.water-current'),surface=world.querySelector('.glacial-surface');const img=new Image();img.src='glacial-water.svg';await img.decode();const shimmer=world.querySelector('.water-shimmer'),edge=world.querySelector('.ice-edge-reflection');const first=getComputedStyle(water).transform;const before=getComputedStyle(shimmer).transform,edgeBefore=getComputedStyle(edge,':before').transform;await new Promise(r=>setTimeout(r,900));const second=getComputedStyle(water).transform;const movingOptics=before!==getComputedStyle(shimmer).transform&&edgeBefore!==getComputedStyle(edge,':before').transform;document.body.classList.add('window-hidden');const paused=getComputedStyle(water).animationPlayState==='paused'&&getComputedStyle(shimmer).animationPlayState==='paused'&&getComputedStyle(edge,':before').animationPlayState==='paused';document.body.classList.remove('window-hidden');document.body.classList.add('effects-off');return {decoded:img.naturalWidth>0,water:!!water,ice:!!world.querySelector('.ice-inner-light'),noGPU:!world.querySelector('canvas'),moving:first!==second,movingOptics,paused,hidden:getComputedStyle(surface).display==='none'}})()`);for(const [k,v] of Object.entries(motion))assert(v,'Classic water '+k);
 for(const [width,height] of [[900,540],[1280,720],[1600,900]]){
  win.setContentSize(width,height);
  for(const n of [2,3,4,6])for(const share of [false,true]){
   const result=await win.webContents.executeJavaScript(`(async()=>{
    const screen=document.getElementById('call-screen'),grid=document.getElementById('call-video-grid');
    BloopScenes.show('call',false);document.body.classList.add('effects-off');document.getElementById('dev-call-bar').classList.remove('hidden');
    grid.replaceChildren();for(let i=0;i<${n}+( ${share}?1:0);i++){const el=document.createElement('div');el.className='video-container'+(${share}&&i===0?' screen-share':'');el.innerHTML='<div class="call-avatar-large dev-avatar">A</div><div class="participant-name">Участник</div>';grid.append(el)}
    BloopCallLayout.apply(grid);await new Promise(r=>setTimeout(r,45));
    const g=grid.getBoundingClientRect(),s=screen.getBoundingClientRect(),dock=document.querySelector('.controls-center').getBoundingClientRect(),tiles=[...grid.children].map(t=>{const r=t.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom,r.width,r.height]});
    return {g:[g.left,g.top,g.right,g.bottom],s:[s.left,s.top,s.right,s.bottom],dock:[dock.left,dock.top,dock.right,dock.bottom],tiles,scroll:[grid.scrollWidth,grid.clientWidth,grid.scrollHeight,grid.clientHeight],chatHidden:getComputedStyle(document.getElementById('main-scene')).display==='none'&&document.getElementById('main-scene').inert}
   })()`);
   const {g,s,dock,tiles,scroll,chatHidden}=result,tag=width+'x'+height+' n='+n+' share='+share;
   assert(chatHidden,tag+' chat visible behind call');assert(g[3]<=dock[1]+1,tag+' dock overlap');assert(dock[0]>=s[0]-1&&dock[2]<=s[2]+1&&dock[3]<=s[3]+1,tag+' dock overflow');
   assert(scroll[0]<=scroll[1]+1&&scroll[2]<=scroll[3]+1,tag+' grid scroll');
   for(const t of tiles)assert(t[0]>=g[0]-1&&t[1]>=g[1]-1&&t[2]<=g[2]+1&&t[3]<=g[3]+1&&t[4]>0&&t[5]>0,tag+' tile overflow');
  }
 }
 const scenes=await win.webContents.executeJavaScript(`(async()=>{const m=document.getElementById('main-scene'),c=document.getElementById('call-screen'),mini=document.getElementById('mini-call');const hidden=e=>getComputedStyle(e).display==='none';BloopScenes.show('main',false);const a=!hidden(m)&&hidden(c)&&hidden(mini);BloopScenes.show('call',false);const b=hidden(m)&&!hidden(c)&&hidden(mini)&&m.inert;BloopScenes.show('mini',false);const d=!hidden(m)&&hidden(c)&&!hidden(mini)&&!m.inert;BloopScenes.show('main',false);return a&&b&&d&&hidden(mini)})()`);assert(scenes,'Exclusive scene and mini-call states');
 win.destroy();console.log('Electron layout: 24 gallery/share cases fit the window');
}
app.whenReady().then(run).then(()=>{fs.rmSync(fixture,{force:true});app.exit(0)}).catch(e=>{console.error(e);fs.rmSync(fixture,{force:true});app.exit(1)});
