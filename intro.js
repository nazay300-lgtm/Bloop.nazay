/* Lightweight ambient scene; no launch animation or delay. */
(() => {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const world = document.createElement('div');
  world.id = 'arctic-world';
  world.setAttribute('aria-hidden','true');
  world.innerHTML = '<div class="ocean-light"></div><div class="ocean-rays"></div><div class="ocean-caustic"></div><div class="ocean-swell"></div><div class="ocean-surface"></div><div class="ocean-drift"></div><div class="ocean-edge"></div>';
  document.body.prepend(world);
  document.body.classList.add('arctic-arrived');
  let frame=0,x=0,y=0;
  addEventListener('pointermove', e => {
    if(reduced.matches || document.hidden || document.body.classList.contains('effects-off')) return;
    x=e.clientX;y=e.clientY;
    if(!frame) frame=requestAnimationFrame(()=>{frame=0;world.style.setProperty('--px',x+'px');world.style.setProperty('--py',y+'px');});
  },{passive:true});
  addEventListener('pointerdown',e=>{
    if(reduced.matches || document.body.classList.contains('effects-off') || !e.target.closest('button,.contact-item,.group-contact-item')) return;
    const ripple=document.createElement('i');ripple.className='ice-ripple';
    ripple.style.left=e.clientX+'px';ripple.style.top=e.clientY+'px';document.body.append(ripple);
    setTimeout(()=>ripple.remove(),420);
  },{passive:true});
  document.addEventListener('visibilitychange',()=>document.body.classList.toggle('ambient-paused',document.hidden));
  window.BloopIntro={play(opts={}){opts.onArrived?.()},dive(){}};
})();