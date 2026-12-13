/* Real reference-derived material layers; no controls are embedded in the art. */
(()=>{
 const layers='<div class="abyss-depth"></div><div class="glacial-surface"></div><div class="glacial-floor"></div><div class="glacial-rays"></div><div class="glacial-dust"></div><div class="glacial-ice"></div><div class="abyss-bubbles"></div>';
 const world=document.createElement('div');world.id='arctic-world';world.className='abyss-art';world.setAttribute('aria-hidden','true');world.innerHTML=layers;document.body.prepend(world);
 const call=document.getElementById('call-screen');const cave=document.createElement('div');cave.id='abyss-call-art';cave.className='abyss-art';cave.setAttribute('aria-hidden','true');cave.innerHTML=layers+'<div class="abyss-cave-right"></div>';call.prepend(cave);
 for(const scene of [world,cave]){
  const target=scene.querySelector('.abyss-bubbles');let seed=scene===world?413:717;
  const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
  for(let i=0;i<24;i++){const b=document.createElement('i'),x=i<16?(scene===world?27+rand()*10:8+rand()*12):36+rand()*60;
   b.style.setProperty('--bx',x+'%');b.style.setProperty('--by',(15+rand()*95)+'%');b.style.setProperty('--bs',(1.5+Math.pow(rand(),2)*7)+'px');b.style.setProperty('--bt',(10+rand()*22)+'s');b.style.setProperty('--bd',(-rand()*25)+'s');b.style.setProperty('--drift',(-15+rand()*30)+'px');target.append(b)}
 }
 document.body.classList.add('arctic-arrived');
 document.addEventListener('visibilitychange',()=>document.body.classList.toggle('ambient-paused',document.hidden));
 window.BloopIntro={play(opts={}){opts.onArrived?.()},dive(){}};
})();