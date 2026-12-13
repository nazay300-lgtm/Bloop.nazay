/* Arctic optics: bounded 2D simulation, independent of the voice transport. */
(()=>{
'use strict';
const world=document.getElementById('arctic-world');
if(!world)return;
const canvas=document.createElement('canvas');
canvas.className='ocean-optics';canvas.setAttribute('aria-hidden','true');
world.querySelector('.glacial-surface').append(canvas);
const ctx=canvas.getContext('2d',{alpha:true});
if(!ctx){canvas.remove();return}
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let raf=0,last=0,time=0,w=0,h=0;
const blocked=()=>document.hidden||reduced.matches||['effects-off','window-hidden','ambient-paused'].some(c=>document.body.classList.contains(c))||document.body.dataset.bloopScene==='call';
const calm=()=>document.body.classList.contains('motion-calm');
function resize(){const r=canvas.getBoundingClientRect();const scale=Math.min(.75,900/Math.max(1,r.width));w=canvas.width=Math.max(1,Math.round(r.width*scale));h=canvas.height=Math.max(1,Math.round(r.height*scale));}
function draw(t){
 ctx.clearRect(0,0,w,h);
 const rows=18,cols=11;
 for(let r=0;r<rows;r++){
  const z=(r+1)/rows,y=h*Math.pow(z,1.65)*.94,amp=1+z*5;
  const spacing=w/cols*(.65+z*.8);
  for(let i=-2;i<cols+3;i++){
   const phase=i*2.71+r*1.93;
   const x=i*spacing+Math.sin(phase)*spacing*.42+Math.sin(t*.43+r*.71)*spacing*.24;
   const length=spacing*(.38+.43*(.5+.5*Math.sin(phase*2.4)));
   const wave=(u)=>y+amp*(Math.sin(u*.028+t*1.12+r*.8)+.37*Math.sin(u*.071-t*.8+phase));
   const strength=(1-z)*(.12+.23*(.5+.5*Math.sin(phase+t*.7)));
   const g=ctx.createLinearGradient(x,0,x+length,0);
   g.addColorStop(0,'rgba(141,224,242,0)');g.addColorStop(.42,'rgba(190,243,255,'+strength+')');g.addColorStop(1,'rgba(141,224,242,0)');
   ctx.beginPath();for(let k=0;k<=8;k++){const u=x+length*k/8;const v=wave(u);if(k===0)ctx.moveTo(u,v);else ctx.lineTo(u,v);}
   ctx.strokeStyle=g;ctx.lineWidth=.65+z*1.3;ctx.stroke();
  }
 }
}
function tick(now){raf=0;if(blocked())return;const interval=calm()?100:1000/30;if(!last||now-last>=interval){time+=last?Math.min(.12,(now-last)/1000):0;last=now;draw(time)}raf=requestAnimationFrame(tick)}
function sync(){if(blocked()){if(raf)cancelAnimationFrame(raf);raf=0;last=0;return}if(!raf){resize();last=0;raf=requestAnimationFrame(tick)}}
new ResizeObserver(()=>{if(!blocked())resize()}).observe(canvas);
new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class','data-bloop-scene']});
document.addEventListener('visibilitychange',sync);reduced.addEventListener?.('change',sync);sync();
})();