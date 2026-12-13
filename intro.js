/* Ambient optical effects, no launch animation. */
(()=>{
 'use strict';
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),world=document.createElement('div');
 world.id='arctic-world';world.setAttribute('aria-hidden','true');
 world.innerHTML='<div class="ocean-light"></div><div class="ocean-rays"></div><div class="ocean-caustic"></div><div class="ocean-swell"></div><div class="ocean-surface"></div><div class="ocean-drift"></div><div class="ocean-edge"></div><div class="cursor-refraction"></div>';
 document.body.prepend(world);document.body.classList.add('arctic-arrived');
 let frame=0,x=0,y=0,element=null,last=null;
 const disabled=()=>reduced.matches||document.hidden||document.body.classList.contains('effects-off')||document.body.classList.contains('window-hidden');
 addEventListener('pointermove',e=>{
  if(disabled()||e.pointerType==='touch')return;
  x=e.clientX;y=e.clientY;element=e.target.closest('button,.contact-item,.group-contact-item,.profile-panel,.modal-content,.video-container,.player-panel,.input-pill');
  if(!frame)frame=requestAnimationFrame(()=>{
   frame=0;world.style.setProperty('--px',x+'px');world.style.setProperty('--py',y+'px');world.classList.add('pointer-active');
   if(last!==element){last?.classList.remove('optical-hover');last=element}
   if(element){const r=element.getBoundingClientRect();element.style.setProperty('--lx',(x-r.left)+'px');element.style.setProperty('--ly',(y-r.top)+'px');element.classList.add('optical-hover')}
   const side=document.querySelector('.glacier-sidebar');if(side)side.style.setProperty('--ice-y',y+'px')
  })
 },{passive:true});
 document.documentElement.addEventListener('pointerleave',()=>{world.classList.remove('pointer-active');last?.classList.remove('optical-hover');last=null});
 addEventListener('pointerdown',e=>{
  if(disabled()||!e.target.closest('button,.contact-item,.group-contact-item'))return;
  if(document.querySelectorAll('.ice-ripple').length>=4)return;
  const ripple=document.createElement('i');ripple.className='ice-ripple';ripple.style.left=e.clientX+'px';ripple.style.top=e.clientY+'px';document.body.append(ripple);setTimeout(()=>ripple.remove(),620)
 },{passive:true});
 document.addEventListener('visibilitychange',()=>document.body.classList.toggle('ambient-paused',document.hidden));
 window.BloopIntro={play(opts={}){opts.onArrived?.()},dive(){}};
})();