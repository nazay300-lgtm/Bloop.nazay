/* Independently animated optical layers. Runs without WebGL or a video decoder. */
(()=>{
'use strict';
function create(layer,url,kind){
 const world=document.createElement('div');world.className='live-ambient';world.setAttribute('aria-hidden','true');
 function part(name,parent=world){const el=document.createElement('div');el.className=name;parent.append(el);return el}
 const surface=part('ambient-surface');surface.style.backgroundImage='url('+JSON.stringify(url)+')';
 const beams=part('ambient-beams');for(let i=0;i<4;i++){const el=part('ambient-beam',beams);el.style.setProperty('--bx',[48,60,73,89][i]+'%');el.style.setProperty('--br',[-16,-9,3,12][i]+'deg');el.style.setProperty('--bt',[8.8,11.4,13.6,9.9][i]+'s');el.style.setProperty('--bd',[-2,-6,-4,-8][i]+'s')}
 const ice=part('ambient-ice');const glint=part('ambient-ice-light',ice);glint.style.backgroundImage='url('+JSON.stringify(url)+')';part('ambient-ice-reflection',ice);
 const particles=part('ambient-particles');let seed=91731;function rnd(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 for(let i=0;i<42;i++){const el=part('ambient-bubble'+(i>=26?' ambient-dust':''),particles);const size=i<7?5+rnd()*7:i<26?2+rnd()*4:1+rnd()*1.7;const duration=7+rnd()*15;el.style.setProperty('--x',(i<22?28+rnd()*15:40+rnd()*57)+'%');el.style.setProperty('--s',size.toFixed(2)+'px');el.style.setProperty('--t',duration.toFixed(2)+'s');el.style.setProperty('--d',(-rnd()*duration).toFixed(2)+'s');el.style.setProperty('--drift',(-42+rnd()*84).toFixed(1)+'px');el.style.setProperty('--o',(i<26?.55+rnd()*.32:.22+rnd()*.28).toFixed(2))}
 layer.append(world);let active=false;
 function setActive(v,mode){v=!!v;if(active!==v){active=v;world.classList.toggle('ambient-running',v)}if(world.dataset.mode!==mode)world.dataset.mode=mode;}
 function ripple(x,y){if(!active||x<.29)return;const el=part('ambient-ripple');el.style.left=x*100+'%';el.style.top=y*100+'%';el.addEventListener('animationend',()=>el.remove(),{once:true});setTimeout(()=>el.remove(),1500)}
 return {setActive,ripple,get active(){return active},world};
}
window.BloopAmbient={create};
})();
