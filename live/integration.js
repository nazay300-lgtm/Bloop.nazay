/* Wallpaper prototype: only the main art changes. The existing call stays intact. */
(()=>{
 const root=document.getElementById('arctic-world');if(!root||!window.BloopLiveArt?.main)return;
 const live=BloopLive.create(root,BloopLiveArt.main,'main');
 function sync(){
  const active=document.body.dataset.bloopScene!=='call';
  const loaded=live.layer.dataset.loaded==='true';
  const ready=loaded&&!live.layer.dataset.error?.includes('Artwork missing');
  document.body.classList.toggle('wallpaper-main-ready',ready);
  root.classList.toggle('wallpaper-ready',ready);
  live.setMode(document.body.dataset.depthMotion||'balanced');
  live.setOff(document.body.classList.contains('effects-off'));
  live.setVisible(active&&!document.body.classList.contains('window-hidden'));
 }
 let scheduled=false;
 function schedule(){if(scheduled)return;scheduled=true;queueMicrotask(()=>{scheduled=false;sync()})}
 new MutationObserver(schedule).observe(document.body,{attributes:true,attributeFilter:['class','data-depth-motion','data-bloop-scene']});
 new MutationObserver(schedule).observe(live.layer,{attributes:true,attributeFilter:['data-loaded','data-error']});
 document.addEventListener('pointermove',e=>{if(document.body.dataset.bloopScene!=='call')live.pointer(e.clientX,e.clientY)},{passive:true});
 document.addEventListener('pointerdown',e=>{
  if(e.button!==0||document.body.dataset.bloopScene==='call'||e.target.closest('button,input,textarea,select,.contact-item,.message-bubble,.modal-content,.glacier-sidebar,.chat-header-cloud,.floating-input-area'))return;
  live.pointer(e.clientX,e.clientY,true);
 },{passive:true});
 window.BloopLiveMain=live;sync();
})();