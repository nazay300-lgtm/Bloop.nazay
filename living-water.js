/* Bloop: low-resolution animated water optics, clipped ice illumination,
   and element-local input responses. No global cursor light. */
(()=>{
 'use strict';
 const world=document.getElementById('arctic-world');
 if(!world)return;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const ice=world.querySelector('.glacial-ice');
 if(ice){const light=document.createElement('div');light.className='ice-inner-light';light.setAttribute('aria-hidden','true');ice.append(light);const edge=document.createElement('div');edge.className='ice-edge-reflection';edge.setAttribute('aria-hidden','true');ice.append(edge);}
 // Two independently drifting light layers. No cellular shader, no GPU dependency.
 const surface=world.querySelector('.glacial-surface');
 if(surface){const current=document.createElement('div');current.className='water-current';surface.append(current);const shimmer=document.createElement('div');shimmer.className='water-shimmer';surface.append(shimmer);}
 const blocked=()=>reduced.matches||document.hidden||document.body.classList.contains('effects-off')||document.body.classList.contains('window-hidden')||document.body.classList.contains('motion-calm')||document.body.classList.contains('scene-transitioning');
 // Surface reflections only inside the hovered control. No tracking of empty background.
 const reflective='.contact-item,.group-contact-item,.radmin-person,.video-container,.find-direct,.create-direct,.brutal-btn,.call-ctrl-btn,.icon-btn,.send-btn';
 let active=null,frame=0,coords=null;
 function clear(){active?.classList.remove('local-reflect');active=null;coords=null;if(frame)cancelAnimationFrame(frame);frame=0}
 document.addEventListener('pointermove',e=>{
  if(blocked()||e.pointerType==='touch'){clear();return}
  const el=e.target.closest(reflective);
  if(!el||el.matches(':disabled,[aria-disabled=true],.focused')){if(active)clear();return}
  if(el!==active){clear();active=el;el.classList.add('local-reflect')}
  coords={x:e.clientX,y:e.clientY};
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(!active||!active.isConnected||!coords)return clear();const r=active.getBoundingClientRect();active.style.setProperty('--local-x',Math.max(0,Math.min(100,(coords.x-r.left)/Math.max(1,r.width)*100))+'%');active.style.setProperty('--local-y',Math.max(0,Math.min(100,(coords.y-r.top)/Math.max(1,r.height)*100))+'%')});
 },{passive:true});
 document.documentElement.addEventListener('pointerleave',clear);window.addEventListener('blur',clear);
 document.addEventListener('visibilitychange',()=>{if(blocked())clear()});
 reduced.addEventListener?.('change',()=>{if(blocked())clear()});
 new MutationObserver(()=>{if(blocked())clear()}).observe(document.body,{attributes:true,attributeFilter:['class']});
 document.addEventListener('pointerdown',e=>{
  if(blocked()||e.button!==0||e.pointerType==='touch')return;
  const el=e.target.closest('button,.contact-item,.group-contact-item');
  if(!el||el.disabled||!el.matches(reflective))return;
  const old=el.querySelector(':scope > .local-water-ring');old?.remove();
  const ring=document.createElement('span');ring.className='local-water-ring';ring.setAttribute('aria-hidden','true');
  const r=el.getBoundingClientRect();ring.style.left=(e.clientX-r.left)+'px';ring.style.top=(e.clientY-r.top)+'px';el.append(ring);ring.addEventListener('animationend',()=>ring.remove(),{once:true});setTimeout(()=>ring.remove(),650);
 },{passive:true});
})();