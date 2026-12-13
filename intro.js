/* North: original vector environment, no photos, video or GPU renderer. */
(()=>{
 const layers='<div class="north-haze"></div><div class="north-ice"></div><div class="north-vignette"></div>';
 const world=document.createElement('div');world.id='arctic-world';world.className='north-world';world.setAttribute('aria-hidden','true');world.innerHTML=layers;document.body.prepend(world);
 const cave=document.createElement('div');cave.id='north-call-art';cave.className='north-world';cave.setAttribute('aria-hidden','true');cave.innerHTML=layers+'<div class="north-far-ice"></div>';document.getElementById('call-screen').prepend(cave);
 document.body.classList.add('arctic-arrived');
 document.addEventListener('visibilitychange',()=>document.body.classList.toggle('ambient-paused',document.hidden));
 window.BloopIntro={play(opts={}){opts.onArrived?.()},dive(){}};
})();