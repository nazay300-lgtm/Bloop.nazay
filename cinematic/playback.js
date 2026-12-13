/* Offline cinematic background. At most one decoder plays; the poster is always available. */
(()=>{
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const scenes=[['chat',document.getElementById('arctic-world')],['call',document.getElementById('abyss-call-art')]];
 const layers=new Map();
 let scheduled=false;
 const activeKind=()=>document.body.dataset.bloopScene==='call'?'call':'chat';
 const eligible=v=>v.kind===activeKind()&&!document.hidden&&!reduced.matches&&!document.body.classList.contains('window-hidden')&&!document.body.classList.contains('effects-off')&&document.body.dataset.depthMotion!=='eco'&&!v.failed;
 function showPoster(v){v.layer.classList.remove('cinematic-playing')}
 async function load(kind,root){
  if(!root)return false;
  const poster=new Image();poster.src='cinematic/media/'+kind+'.png';
  try{await poster.decode()}catch{return false}
  const layer=document.createElement('div');layer.className='cinematic-environment';layer.setAttribute('aria-hidden','true');
  poster.alt='';poster.draggable=false;layer.append(poster);
  const video=document.createElement('video');video.muted=true;video.defaultMuted=true;video.loop=true;video.playsInline=true;video.preload='none';video.disablePictureInPicture=true;video.tabIndex=-1;layer.append(video);
  const v={kind,root,layer,video,loaded:false,failed:false,pending:false,wanted:false};layers.set(kind,v);
  root.append(layer);root.classList.add('cinematic-ready');
  video.addEventListener('playing',()=>{if(eligible(v)&&!video.paused)layer.classList.add('cinematic-playing');else video.pause()});
  video.addEventListener('error',()=>{v.failed=true;v.pending=false;showPoster(v)});
  return true;
 }
 function sync(){
  const current=activeKind();
  const ready=layers.has(current);
  if(document.body.classList.contains('cinematic-active')!==ready)document.body.classList.toggle('cinematic-active',ready);
  for(const v of layers.values()){
   const wanted=eligible(v);v.wanted=wanted;
   if(!wanted){v.video.pause();showPoster(v);continue}
   if(!v.loaded){v.video.src='cinematic/media/'+v.kind+'.webm';v.loaded=true;}
   if(v.video.paused&&!v.pending){v.pending=true;v.video.play().catch(()=>showPoster(v)).finally(()=>{v.pending=false;if(!v.wanted)v.video.pause()})}
  }
 }
 function schedule(){if(scheduled)return;scheduled=true;queueMicrotask(()=>{scheduled=false;sync()})}
 const ready=Promise.all(scenes.map(([kind,root])=>load(kind,root))).then(result=>{sync();return result.every(Boolean)});
 document.addEventListener('visibilitychange',schedule);reduced.addEventListener?.('change',schedule);
 new MutationObserver(schedule).observe(document.body,{attributes:true,attributeFilter:['class','data-bloop-scene','data-depth-motion']});
 window.BloopCinematic={ready,sync};
})();