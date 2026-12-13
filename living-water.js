/* Bloop: low-resolution animated water optics, clipped ice illumination,
   and element-local input responses. No global cursor light. */
(()=>{
 'use strict';
 const world=document.getElementById('arctic-world');
 if(!world)return;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const ice=world.querySelector('.glacial-ice');
 if(ice){const light=document.createElement('div');light.className='ice-inner-light';light.setAttribute('aria-hidden','true');ice.append(light);}
 const canvas=document.createElement('canvas');canvas.className='living-caustics';canvas.setAttribute('aria-hidden','true');world.append(canvas);
 const blocked=()=>reduced.matches||document.hidden||document.body.classList.contains('effects-off')||document.body.classList.contains('window-hidden');
 let gl=null,program=null,buffer=null,res=null,clock=null,raf=0,last=0,t=0,initialized=false,failed=false,frames=0;
 const vert='attribute vec2 p;void main(){gl_Position=vec4(p,0.0,1.0);}';
 const frag=`
 precision mediump float;
 uniform vec2 resolution;
 uniform float time;
 vec2 hash(vec2 p){return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);}
 float cellular(vec2 p,float t){
   vec2 n=floor(p),f=fract(p);float d1=9.0,d2=9.0;
   for(int y=-1;y<=1;y++){for(int x=-1;x<=1;x++){
     vec2 g=vec2(float(x),float(y));vec2 h=hash(n+g);
     vec2 o=.5+.32*sin(t+6.2831*h);
     vec2 r=g+o-f;float d=dot(r,r);
     if(d<d1){d2=d1;d1=d;}else if(d<d2){d2=d;}
   }}
   float gap=max(0.0,sqrt(d2)-sqrt(d1));
   return exp(-gap*13.0)*.67+exp(-gap*42.0)*.33;
 }
 void main(){
   vec2 uv=gl_FragCoord.xy/resolution;float depth=1.0-uv.y;
   float aspect=resolution.x/resolution.y;
   vec2 q=vec2((uv.x-.5)*aspect*3.8/(1.0+depth*.9),depth*4.6);
   float t=time*.36;
   q+=vec2(sin(q.y*1.6+t)*.32+sin(q.x*.8-t*.7)*.16,cos(q.x*1.4+t*.82)*.29+sin(q.y*2.0-t)*.11);
   float a=cellular(q+vec2(t*.12,0.),t*.72);
   float b=cellular(q*1.42+vec2(2.2,-t*.18),t*.46+2.0);
   float fade=pow(max(0.,1.0-depth),2.6);
   float aperture=.36+.64*exp(-pow((uv.x-.55)*2.1,2.0));
   float light=(a*.65+b*.26+a*b*.30)*fade*aperture;
   gl_FragColor=vec4(.49+.40*a,.84+.13*a,1.,min(.78,light*.88));
 }`;
 function shader(type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const m=gl.getShaderInfoLog(s);gl.deleteShader(s);throw Error(m)}return s}
 function resize(){if(!gl)return;const r=canvas.getBoundingClientRect();const w=Math.max(1,Math.round(Math.min(640,r.width*.46))),h=Math.max(1,Math.round(Math.min(240,r.height*.46)));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h)}}
 function init(){
  if(initialized||failed)return initialized;
  try{
   gl=canvas.getContext('webgl',{alpha:true,antialias:false,depth:false,stencil:false,premultipliedAlpha:false,preserveDrawingBuffer:false,powerPreference:'low-power',failIfMajorPerformanceCaveat:true});
   if(!gl)throw Error('GPU unavailable');
   const vs=shader(gl.VERTEX_SHADER,vert),fs=shader(gl.FRAGMENT_SHADER,frag);
   program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
   gl.deleteShader(vs);gl.deleteShader(fs);
   if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('water shader link');
   gl.useProgram(program);buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
   const pos=gl.getAttribLocation(program,'p');gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
   res=gl.getUniformLocation(program,'resolution');clock=gl.getUniformLocation(program,'time');
   initialized=true;world.classList.add('live-water-ready');resize();return true;
  }catch(e){failed=true;world.classList.remove('live-water-ready');console.info('Bloop water: CSS fallback');return false}
 }
 function stop(){if(raf)cancelAnimationFrame(raf);raf=0;last=0;world.dataset.waterRunning='false'}
 function tick(now){
  raf=0;if(blocked()||!initialized)return stop();
  const pace=document.body.dataset.depthMotion==='eco'?100:document.body.dataset.depthMotion==='rich'?32:50;
  if(!last||now-last>=pace){const dt=last?Math.min(.1,(now-last)/1000):.045;t=(t+dt)%600;last=now;
   gl.uniform2f(res,canvas.width,canvas.height);gl.uniform1f(clock,t);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);frames++;if(frames===1)world.dataset.waterRendered='true';
  }raf=requestAnimationFrame(tick)
 }
 function sync(){
  if(blocked()){stop();return}
  if(!init())return;if(!raf){last=0;world.dataset.waterRunning='true';raf=requestAnimationFrame(tick)}
 }
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();stop();initialized=false;failed=true;world.classList.remove('live-water-ready')});
 canvas.addEventListener('webglcontextrestored',()=>{failed=false;initialized=false;frames=0;sync()});
 window.addEventListener('resize',resize,{passive:true});
 document.addEventListener('visibilitychange',sync);reduced.addEventListener?.('change',sync);
 new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class']});
 sync();

 // Surface reflections only inside the hovered control. No tracking of empty background.
 const reflective='.contact-item,.group-contact-item,.radmin-person,.video-container,.find-direct,.create-direct,.brutal-btn,.call-ctrl-btn,.icon-btn,.send-btn';
 let active=null,frame=0,coords=null;
 function clear(){active?.classList.remove('local-reflect');active=null;coords=null;if(frame)cancelAnimationFrame(frame);frame=0}
 document.addEventListener('pointermove',e=>{
  if(blocked()||e.pointerType==='touch'){clear();return}
  const el=e.target.closest(reflective);
  if(!el||el.matches(':disabled')){if(active)clear();return}
  if(el!==active){clear();active=el;el.classList.add('local-reflect')}
  coords={x:e.clientX,y:e.clientY};
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(!active||!active.isConnected||!coords)return clear();const r=active.getBoundingClientRect();active.style.setProperty('--local-x',Math.max(0,Math.min(100,(coords.x-r.left)/Math.max(1,r.width)*100))+'%');active.style.setProperty('--local-y',Math.max(0,Math.min(100,(coords.y-r.top)/Math.max(1,r.height)*100))+'%')});
 },{passive:true});
 document.documentElement.addEventListener('pointerleave',clear);window.addEventListener('blur',clear);
 document.addEventListener('pointerdown',e=>{
  if(blocked()||e.button!==0)return;
  const el=e.target.closest('button,.contact-item,.group-contact-item');
  if(!el||el.disabled||!el.matches(reflective))return;
  const old=el.querySelector(':scope > .local-water-ring');old?.remove();
  const ring=document.createElement('span');ring.className='local-water-ring';ring.setAttribute('aria-hidden','true');
  const r=el.getBoundingClientRect();ring.style.left=(e.clientX-r.left)+'px';ring.style.top=(e.clientY-r.top)+'px';el.append(ring);ring.addEventListener('animationend',()=>ring.remove(),{once:true});setTimeout(()=>ring.remove(),650);
 },{passive:true});
})();