/* Exclusive presentation states. Media lifetime is independent of visual transitions. */
(()=>{
 const call=document.getElementById('call-screen'),main=document.getElementById('main-scene'),mini=document.getElementById('mini-call');
 if(!call||!main||!mini)return;
 const curtain=document.createElement('div');curtain.id='frost-curtain';curtain.setAttribute('aria-hidden','true');
 curtain.innerHTML='<div class="frost-solid"></div><div class="frost-crystals"></div><div class="frost-shine"></div>';document.body.append(curtain);
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let current='main',desired='main',phase='idle',timer=0,serial=0;
 function apply(mode){
  current=mode;const full=mode==='call';
  main.classList.toggle('scene-excluded',full);main.inert=full;
  main.setAttribute('aria-hidden',String(full));
  call.classList.toggle('hidden',!full);call.inert=!full;
  call.setAttribute('aria-hidden',String(!full));
  mini.classList.toggle('hidden',mode!=='mini');mini.inert=mode!=='mini';
  document.body.dataset.bloopScene=mode;
  if(full&&window.BloopCallLayout)window.BloopCallLayout.apply(document.getElementById('call-video-grid'));
 }
 function immediate(){return reduced.matches||document.hidden||document.body.classList.contains('effects-off')||document.body.classList.contains('window-hidden')}
 function reset(){clearTimeout(timer);timer=0;serial++;phase='idle';curtain.className='';document.body.classList.remove('scene-transitioning');}
 function finishNow(){reset();apply(desired)}
 function show(mode,animate=true){
  if(!['main','mini','call'].includes(mode))return;
  desired=mode;
  if(!animate||immediate())return finishNow();
  if(phase==='freeze')return; // use latest requested destination at opaque midpoint
  if(phase==='thaw'){if(mode===current)return;reset();}
  if(mode===current)return;
  if(mode!=='call'&&current!=='call'){apply(mode);return;}
  const id=++serial;phase='freeze';
  if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
  document.body.classList.add('scene-transitioning');curtain.className='freezing';
  timer=setTimeout(()=>{
    if(id!==serial)return;
    // Opaque cover first, then commit both scenes in one JS task.
    curtain.className='frozen';apply(desired);phase='thaw';
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(id!==serial)return;curtain.className='thawing';
      timer=setTimeout(()=>{if(id===serial)reset()},410);
    }));
  },310);
 }
 document.addEventListener('visibilitychange',()=>{if(immediate()&&phase!=='idle')finishNow()});
 reduced.addEventListener?.('change',()=>{if(immediate()&&phase!=='idle')finishNow()});
 new MutationObserver(()=>{if(immediate()&&phase!=='idle')finishNow()}).observe(document.body,{attributes:true,attributeFilter:['class']});
 apply('main');
 window.BloopScenes={show,get current(){return current},get phase(){return phase}};
})();