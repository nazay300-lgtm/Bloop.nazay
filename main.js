const { app, BrowserWindow, ipcMain, session, desktopCapturer, Menu, Tray, nativeImage, Notification, dialog } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { pathToFileURL } = require('url');
const WebSocket = require('ws');
const dgram = require('dgram');
const Radmin=require('./radmin-net');
app.commandLine.appendSwitch('disable-features','WebRtcHideLocalIpsWithMdns');
let autoUpdater = null;
try { ({ autoUpdater } = require('electron-updater')); } catch (error) { console.warn('electron-updater is not installed yet. Run npm install.', error.message); }

let win,tray,quitting=false,keepBackground=true,notifiedTray=false;
const single=app.requestSingleInstanceLock();
if(!single)app.quit();
app.on('second-instance',()=>showBloop());
function showBloop(){if(!win||win.isDestroyed())return;if(win.isMinimized())win.restore();win.show();win.focus()}
function bgPath(){return path.join(app.getPath('userData'),'background.json')}
function makeTray(){
 try{keepBackground=JSON.parse(fs.readFileSync(bgPath(),'utf8')).keep!==false}catch{}
 try{const img=nativeImage.createFromPath(path.join(__dirname,'logo.png')).resize({width:24,height:24});if(img.isEmpty()){keepBackground=false;return}
 tray=new Tray(img);tray.setToolTip('Bloop');tray.setContextMenu(Menu.buildFromTemplate([{label:'Открыть Bloop',click:showBloop},{label:'Выйти полностью',click:()=>{quitting=true;app.quit()}}]));tray.on('click',showBloop)
 }catch(e){keepBackground=false;console.warn(e.message)}
}
app.on('before-quit',()=>{quitting=true});
let wss=null,discoverySocket=null,sendSocket=null,adapter=null,networkTimer=null,transportReady=false;
let discoveryProfile={nickname:'',friendCode:'',knownIPs:[]};
const seenLanPeers=new Map(),outgoingPeers=new Map(),incomingClients=new Map();
const DISCOVERY_PORT=45888, SIGNAL_PORT=8080, MULTICAST='239.255.77.77';
function normalizeIP(ip){return String(ip||'').replace(/^::ffff:/,'')}
function getLocalIPs(){const a=Radmin.findAdapter(os.networkInterfaces());return a?[a]:[]}
function getLocalIP(){return adapter?.address||''}
function toRenderer(channel,payload){if(win&&!win.isDestroyed())win.webContents.send(channel,payload)}
function netStatus(){return {connected:!!adapter,ready:transportReady,address:adapter?.address||'',peers:seenLanPeers.size}}
function emitStatus(){toRenderer('radmin-status',netStatus())}
function attachHeartbeat(ws){ws.isAlive=true;ws.on('pong',()=>ws.isAlive=true);ws.on('error',()=>{})}
function noConnectionsLeft(ip){return !outgoingPeers.has(ip)&&!incomingClients.has(ip)}
function socketMessage(ip,message){
 if(!adapter||!Radmin.isVpnIP(ip))return;
 let d;try{d=JSON.parse(message.toString())}catch{return}
 const clean=Radmin.cleanSignal(d,ip);if(clean)toRenderer('ws-message',{ip,msg:JSON.stringify(clean)});
}
function startServer(){
 const local=adapter.address;
 const server=new WebSocket.Server({host:local,port:SIGNAL_PORT,maxPayload:128*1024,perMessageDeflate:false});wss=server;
 const beat=setInterval(()=>{server.clients.forEach(c=>{if(c.isAlive===false)return c.terminate();c.isAlive=false;try{c.ping()}catch{c.terminate()}})},15000);
 server.once('close',()=>clearInterval(beat));
 server.on('listening',()=>{if(wss!==server)return;transportReady=true;emitStatus()});
 server.on('connection',(ws,req)=>{
  const ip=normalizeIP(req.socket.remoteAddress);
  if(wss!==server||!Radmin.isVpnIP(ip)||ip===local||normalizeIP(req.socket.localAddress)!==local){ws.terminate();return}
  attachHeartbeat(ws);const old=incomingClients.get(ip);incomingClients.set(ip,ws);if(old&&old!==ws)old.terminate();
  toRenderer('ws-connected',{role:'server',ip,local});
  ws.on('message',m=>socketMessage(ip,m));ws.on('close',()=>{if(incomingClients.get(ip)===ws)incomingClients.delete(ip);if(noConnectionsLeft(ip))toRenderer('ws-disconnected',{ip})});
 });
 server.on('error',err=>{if(wss!==server)return;transportReady=false;emitStatus();console.warn('Radmin signaling:',err.message)});
}
function sendPresence(target){
 if(!adapter||!sendSocket||!Radmin.validCode(discoveryProfile.friendCode))return;
 const payload=Buffer.from(JSON.stringify({type:'bloop-radmin',version:2,nickname:discoveryProfile.nickname||'Пользователь',friendCode:discoveryProfile.friendCode}));
 try{sendSocket.send(payload,DISCOVERY_PORT,target,()=>{})}catch{}
}
function announceLanPresence(){
 if(!adapter)return;
 sendPresence('26.255.255.255');sendPresence(MULTICAST);
 for(const ip of new Set([...discoveryProfile.knownIPs,...Array.from(seenLanPeers.values(),p=>p.ip)]))if(Radmin.isVpnIP(ip)&&ip!==adapter.address)sendPresence(ip);
}
function startLanDiscovery(){
 const local=adapter.address;
 const receiver=dgram.createSocket({type:'udp4',reuseAddr:true}),sender=dgram.createSocket('udp4');discoverySocket=receiver;sendSocket=sender;
 receiver.on('error',e=>console.warn('Radmin discovery:',e.message));sender.on('error',e=>console.warn('Radmin announcement:',e.message));
 receiver.on('message',(buffer,remote)=>{
  if(receiver!==discoverySocket||!adapter||!Radmin.validCode(discoveryProfile.friendCode))return;
  const p=Radmin.parsePresence(buffer,normalizeIP(remote.address),{...discoveryProfile,address:local});if(!p)return;
  const old=seenLanPeers.get(p.friendCode);
  if(old&&old.ip!==p.ip&&Date.now()-old.lastSeen<15000)return;
  const other=[...seenLanPeers.values()].find(x=>x.ip===p.ip&&x.friendCode!==p.friendCode&&Date.now()-x.lastSeen<15000);if(other)return;
  if(!old&&seenLanPeers.size>=64)return;
  seenLanPeers.set(p.friendCode,p);toRenderer('lan-peer-found',p);
  if(!old||old.ip!==p.ip)sendPresence(p.ip);
 });
 // Receive broadcast/multicast on the VPN address range; all sends are bound to the Radmin adapter.
 receiver.bind(DISCOVERY_PORT,'0.0.0.0',()=>{if(receiver!==discoverySocket)return;try{receiver.addMembership(MULTICAST,local)}catch{}});
 sender.bind(0,local,()=>{if(sender!==sendSocket)return;try{sender.setBroadcast(true);sender.setMulticastInterface(local);sender.setMulticastTTL(1)}catch{}announceLanPresence()});
}
function stopNetwork(){
 transportReady=false;
 const server=wss;wss=null;if(server){for(const c of server.clients)c.terminate();try{server.close()}catch{}}
 for(const map of [outgoingPeers,incomingClients]){for(const s of map.values())try{s.terminate()}catch{}map.clear()}
 for(const sock of [discoverySocket,sendSocket])if(sock)try{sock.close()}catch{}
 discoverySocket=null;sendSocket=null;
 for(const p of seenLanPeers.values())toRenderer('lan-peer-lost',{friendCode:p.friendCode,ip:p.ip});seenLanPeers.clear();
}
function refreshRadmin(){
 const next=Radmin.findAdapter(os.networkInterfaces());
 if(next?.address!==adapter?.address){stopNetwork();adapter=next;if(adapter){startServer();startLanDiscovery()}emitStatus()}
 if(adapter){
  announceLanPresence();
  for(const [code,p] of seenLanPeers)if(Date.now()-p.lastSeen>18000){seenLanPeers.delete(code);toRenderer('lan-peer-lost',{friendCode:code,ip:p.ip})}
 }
}
function startRadmin(){refreshRadmin();networkTimer=setInterval(refreshRadmin,4000)}
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      backgroundThrottling:false,
      preload: path.join(__dirname, 'preload.js')
    },
    show: !process.argv.includes('--background')||!tray,
    autoHideMenuBar: true,
    backgroundColor: '#04090e'
  });
  win.setMenu(null);
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname,'index.html'));
  win.on('close',e=>{if(quitting||!keepBackground||!tray)return;e.preventDefault();win.hide();if(!notifiedTray&&Notification.isSupported()){notifiedTray=true;new Notification({title:'Bloop остаётся на связи',body:'Полный выход доступен через значок в трее.'}).show()}});
  win.on('hide',()=>toRenderer('window-visible',false));win.on('minimize',()=>toRenderer('window-visible',false));win.on('show',()=>toRenderer('window-visible',true));win.on('restore',()=>toRenderer('window-visible',true));win.webContents.on('did-finish-load',()=>toRenderer('window-visible',win.isVisible()&&!win.isMinimized()));
}

app.whenReady().then(() => {
  // У приложения нет системного меню: Alt и Shift+Alt не должны раскрывать пункты меню.
  if(!single)return;
  Menu.setApplicationMenu(null);makeTray();

  // микрофон и показ экрана разрешаем, остальное — нет
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
    callback(wc.getURL().startsWith('file://') && ['media', 'display-capture'].includes(permission));
  });

  // В Electron getDisplayMedia без этого обработчика не работает вообще.
  // Отдаём основной экран.
  session.defaultSession.setDisplayMediaRequestHandler(async(request,callback)=>{
    try{if(!request.userGesture||!win||win.isDestroyed()){callback({});return}
    const sources=(await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:0,height:0}})).slice(0,18);
    if(!sources.length){callback({});return}
    const r=await dialog.showMessageBox(win,{type:'question',title:'Демонстрация экрана',message:'Что показать?',detail:'Выбери экран или окно. Звук системы не передаётся.',buttons:[...sources.map(s=>s.name.slice(0,90)),'Отмена'],cancelId:sources.length,defaultId:sources.length,noLink:true});
    callback(r.response<sources.length?{video:sources[r.response]}:{});
    }catch{callback({})}
  });

  createWindow();
  startRadmin();

  ipcMain.handle('get-app-version', () => app.getVersion());
  const startupArgs=['--background'];
  const startup=()=>process.platform==='win32'&&app.isPackaged?app.getLoginItemSettings({args:startupArgs}).openAtLogin:false;
  ipcMain.handle('get-background-settings',()=>({keep:keepBackground,available:!!tray,startup:startup(),canStartup:process.platform==='win32'&&app.isPackaged}));
  ipcMain.handle('set-background-settings',(event,s)=>{if(typeof s?.keep==='boolean'){keepBackground=s.keep&&!!tray;fs.writeFileSync(bgPath(),JSON.stringify({keep:keepBackground}))}if(typeof s?.startup==='boolean'&&process.platform==='win32'&&app.isPackaged)app.setLoginItemSettings({openAtLogin:s.startup,args:startupArgs});return {keep:keepBackground,startup:startup()}});
  ipcMain.on('bloop-notification',(event,d)=>{if(!win||win.isDestroyed()||(win.isVisible()&&!win.isMinimized()&&win.isFocused())||!Notification.isSupported())return;const n=new Notification({title:String(d?.title||'Bloop').slice(0,80),body:String(d?.body||'').slice(0,180)});n.on('click',showBloop);n.show()});
  // Auto-updates are available only in the installed/packaged build.
  if (autoUpdater) {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    // Use the stable, public GitHub Releases endpoint rather than the Atom beta feed.
    autoUpdater.setFeedURL({ provider: 'generic', url: 'https://github.com/nazay300-lgtm/Bloop.nazay/releases/latest/download', channel: 'latest' });
    autoUpdater.allowPrerelease = false;
    autoUpdater.allowDowngrade = false;
    let updateReady = false;
    ipcMain.handle('install-update', () => {
      if (!app.isPackaged || !updateReady) return { ok: false };
      quitting=true;
      setImmediate(() => autoUpdater.quitAndInstall(false, true));
      return { ok: true };
    });
    autoUpdater.on('checking-for-update', () => toRenderer('update-status', { status: 'checking' }));
    autoUpdater.on('update-available', (info) => toRenderer('update-status', { status: 'available', version: info.version }));
    autoUpdater.on('update-not-available', (info) => toRenderer('update-status', { status: 'not-available', version: info.version }));
    autoUpdater.on('download-progress', (progress) => toRenderer('update-status', { status: 'downloading', percent: progress.percent }));
    autoUpdater.on('update-downloaded', (info) => { updateReady = true; toRenderer('update-status', { status: 'downloaded', version: info.version }); });
    autoUpdater.on('error', (error) => toRenderer('update-status', { status: 'error', message: error.message }));
    ipcMain.handle('check-for-updates', async () => {
      if (!app.isPackaged) return { status: 'unavailable', message: 'В режиме разработки автообновление отключено. Проверьте его в установленной сборке.' };
      if (!autoUpdater) return { status: 'unavailable', message: 'Не установлен electron-updater. Выполните npm install.' };
      try { await autoUpdater.checkForUpdates(); return { status: 'checking' }; }
      catch (error) { return { status: 'unavailable', message: error.message }; }
    });
    if (app.isPackaged) setTimeout(() => { autoUpdater.checkForUpdates().catch((error) => console.warn('Update check failed:', error.message)); }, 7000);
  } else {
    ipcMain.handle('check-for-updates', () => ({ status: 'unavailable', message: 'Модуль обновлений не установлен. Выполните npm install.' }));
  }

  ipcMain.handle('set-discovery-profile',(event,p)=>{
    discoveryProfile={nickname:String(p?.nickname||'').trim().slice(0,32),friendCode:Radmin.validCode(p?.friendCode)?p.friendCode:'',knownIPs:Array.isArray(p?.knownIPs)?[...new Set(p.knownIPs.filter(Radmin.isVpnIP))].slice(0,64):[]};
    announceLanPresence();return {ok:true};
  });
  ipcMain.handle('get-lan-peers',()=>[...seenLanPeers.values()]);
  ipcMain.handle('get-radmin-status',()=>netStatus());
  ipcMain.handle('refresh-radmin',()=>{refreshRadmin();return netStatus()});
  ipcMain.handle('get-local-ip',()=>getLocalIP());ipcMain.handle('get-local-ips',()=>getLocalIPs());
  ipcMain.handle('connect-to-peer',(event,ip)=>{
    ip=normalizeIP(ip);const local=adapter?.address;
    if(!local||!transportReady)return {error:'Подключись к общей сети Radmin VPN'};
    if(!Radmin.isVpnIP(ip)||ip===local||![...seenLanPeers.values()].some(p=>p.ip===ip))return {error:'Пользователь пока не обнаружен в Radmin'};
    if([outgoingPeers.get(ip),incomingClients.get(ip)].some(w=>w&&(w.readyState===WebSocket.OPEN||w.readyState===WebSocket.CONNECTING)))return {already:true};
    try{
      const ws=new WebSocket('ws://'+ip+':'+SIGNAL_PORT,{localAddress:local,handshakeTimeout:5000,maxPayload:128*1024,perMessageDeflate:false});outgoingPeers.set(ip,ws);attachHeartbeat(ws);
      ws.on('open',()=>{if(adapter?.address!==local){ws.terminate();return}toRenderer('ws-connected',{role:'client',ip,local})});
      ws.on('message',m=>socketMessage(ip,m));
      ws.on('close',()=>{if(outgoingPeers.get(ip)===ws)outgoingPeers.delete(ip);if(noConnectionsLeft(ip))toRenderer('ws-disconnected',{ip})});
      return {ok:true};
    }catch{return {error:'Не удалось установить соединение через Radmin'}}
  });
  ipcMain.on('send-ws-message',(event,{ip,msg})=>{
    if(!adapter||!Radmin.isVpnIP(ip)||typeof msg!=='string'||msg.length>128*1024)return;
    let d;try{d=JSON.parse(msg)}catch{return}
    const clean=Radmin.cleanSignal(d,adapter.address);if(!clean)return;
    const target=[outgoingPeers.get(ip),incomingClients.get(ip)].find(w=>w?.readyState===WebSocket.OPEN);
    if(target)try{target.send(JSON.stringify(clean))}catch{}
  });
  ipcMain.on('disconnect-from-peer',(event,ip)=>{for(const w of [outgoingPeers.get(ip),incomingClients.get(ip)])if(w)try{w.terminate()}catch{}});
  // СОХРАНЕНИЕ МЕДИАФАЙЛОВ НА ДИСК
  ipcMain.handle('save-media', async (event, { buffer, ext }) => {
    const mediaDir = path.join(app.getPath('userData'), 'media');
    if (!fs.existsSync(mediaDir)) fs.mkdirSync(mediaDir, { recursive: true });
    // расширение приходит от собеседника — оставляем только буквы/цифры
    const safeExt = String(ext || '').replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin';
    const filename = Date.now() + '_' + Math.random().toString(36).substring(2, 8) + '.' + safeExt;
    const filePath = path.join(mediaDir, filename);
    fs.writeFileSync(filePath, Buffer.from(buffer));
    return pathToFileURL(filePath).href;
  });

  ipcMain.on('quit-app', () => {
    quitting=true;
    clearInterval(networkTimer);stopNetwork();
    app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();else showBloop();
  });
});

app.on('window-all-closed', () => {
  clearInterval(networkTimer);stopNetwork();
  if (process.platform !== 'darwin') app.quit();
});