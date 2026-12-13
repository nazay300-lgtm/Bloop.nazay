/* Preview branch only: offline-rendered material, no remote media. */
(()=>{
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const scenes=[['chat',document.getElementById('arctic-world')],['call',document.getElementById('abyss-call-art')]];
 const layers=new Map();
 async function load(kind,root){
  if(!root)return false;
  const poster=new Image();poster.src='cinematic/media/'+kind+'.png';
  try{await poster.decode()}catch{return false}
  const layer=document.createElement('div');layer.className='cinematic-environment';layer.setAttribute('aria-hidden','true');
  const still=document.createElement('img');still.alt='';still.src=poster.src;layer.append(still);
  const video=document.createElement('video');video.muted=true;video.loop=true;video.playsInline=true;video.preload='none';video.disablePictureInPicture=true;video.tabIndex=-1;layer.append(video);
  const v={kind,root,layer,video,loaded:false,failed:false};layers.set(kind,v);
  root.append(layer);root.classList.add('cinematic-ready');
  video.addEventListener('playing',()=>{if(!video.paused)layer.classList.add('cinematic-playing')});
  video.addEventListener('error',()=>{v.failed=true;layer.classList.remove('cinematic-playing')});
  return true;
 }
 function sync(){
  const current=document.body.dataset.bloopScene==='call'?'call':'chat';
  const visible=!document.hidden&&!document.body.classList.contains('window-hidden');
  const effects=!reduced.matches&&!document.body.classList.contains('effects-off');
  document.body.classList.toggle('cinematic-active',layers.has(current));
  for(const v of layers.values()){
    if(v.kind===current&&visible&&effects&&!v.failed){
      if(!v.loaded){v.video.src='cinematic/media/'+v.kind+'.webm';v.loaded=true;}
      if(v.video.paused)v.video.play().catch(()=>v.layer.classList.remove('cinematic-playing'));
    }else{v.video.pause();v.layer.classList.remove('cinematic-playing')}
  }
 }
 const ready=Promise.all(scenes.map(([kind,root])=>load(kind,root))).then(result=>{sync();return result.every(Boolean)});
 document.addEventListener('visibilitychange',sync);
 reduced.addEventListener?.('change',sync);
 new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class','data-bloop-scene']});
 window.BloopCinematic={ready,sync};
})();