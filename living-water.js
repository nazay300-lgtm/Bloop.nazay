/* Bloop: low-resolution animated water optics, clipped ice illumination,
   and element-local input responses. No global cursor light. */
(()=>{
 'use strict';
 const world=document.getElementById('arctic-world'),cave=document.getElementById('abyss-call-art');
 if(!world)return;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 for(const scene of [world,cave].filter(Boolean)){const ice=scene.querySelector('.glacial-ice');if(ice){const light=document.createElement('div');light.className='ice-inner-light';light.setAttribute('aria-hidden','true');ice.append(light)}}
 const canvas=document.createElement('canvas');canvas.className='living-caustics';canvas.setAttribute('aria-hidden','true');world.append(canvas);
 const blocked=()=>reduced.matches||document.hidden||document.body.classList.contains('effects-off')||document.body.classList.contains('window-hidden');
 let gl=null,program=null,buffer=null,res=null,clock=null,texture=null,raf=0,last=0,t=0,initialized=false,failed=false,frames=0,loading=false;
 const source=new Image();source.src='art/surface.webp';
 const vert='attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
 const frag=`
 precision mediump float;
 uniform vec2 resolution;
 uniform float time;
 uniform sampler2D water;
 void main(){
  vec2 uv=gl_FragCoord.xy/resolution;
  float y=uv.y;
  // Interference of travelling capillary waves deforms a real optical material.
  float a=sin(uv.x*24.0+y*13.0+time*.75);
  float b=cos(uv.x*11.0-y*18.0-time*.53);
  float c=sin(uv.x*41.0+y*6.0-time*.42);
  vec2 p=vec2(uv.x,.12+.76*(1.-y));
  vec2 displacement=vec2(.013*a+.008*b+.004*c,.065*b+.032*a+.014*c);
  vec3 r=texture2D(water,clamp(p+displacement+vec2(.0017,0.),.002,.998)).rgb;
  vec3 g=texture2D(water,clamp(p+displacement,.002,.998)).rgb;
  vec3 bl=texture2D(water,clamp(p+displacement-vec2(.0017,0.),.002,.998)).rgb;
  vec3 col=vec3(r.r,g.g,bl.b);
  float energy=.92+.08*sin(uv.x*9.+y*5.+time*.65);
  float depth=pow(max(0.,y),1.9);
  gl_FragColor=vec4(col*energy,depth*.96);
 }`;
 function shader(type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const m=gl.getShaderInfoLog(s);gl.deleteShader(s);throw Error(m)}return s}
 function resize(){if(!gl)return;const r=canvas.getBoundingClientRect();const mode=document.body.dataset.depthMotion;const cap=mode==='eco'?400:mode==='rich'?960:720;const w=Math.max(1,Math.round(Math.min(cap,r.width*.68))),h=Math.max(1,Math.round(Math.min(260,r.height*.60)));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h)}}
 function init(){
  if(initialized||failed||loading)return initialized;
  if(!source.complete||!source.naturalWidth)return false;
  try{
   gl=canvas.getContext('webgl',{alpha:true,antialias:false,depth:false,stencil:false,premultipliedAlpha:false,preserveDrawingBuffer:false,powerPreference:'low-power',failIfMajorPerformanceCaveat:true});if(!gl)throw Error('GPU unavailable');
   const vs=shader(gl.VERTEX_SHADER,vert),fs=shader(gl.FRAGMENT_SHADER,frag);program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('water shader link');
   gl.useProgram(program);buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);const pos=gl.getAttribLocation(program,'p');gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
   res=gl.getUniformLocation(program,'resolution');clock=gl.getUniformLocation(program,'time');texture=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);gl.uniform1i(gl.getUniformLocation(program,'water'),0);
   initialized=true;resize();return true;
  }catch(e){failed=true;console.info('Bloop water: photographic CSS fallback');return false}
 }
 function stop(){if(raf)cancelAnimationFrame(raf);raf=0;last=0;world.dataset.waterRunning='false'}
 function place(){
  const scene=document.body.dataset.bloopScene==='call'&&cave?cave:world;
  if(canvas.parentElement!==scene){canvas.parentElement?.classList.remove('live-water-ready');scene.append(canvas);resize()}
  return scene;
 }
 const gpuBlocked=()=>blocked()||(document.body.classList.contains('wallpaper-main-ready')&&document.body.dataset.bloopScene!=='call');
 function tick(now){
  raf=0;if(gpuBlocked()||!initialized)return stop();
  const pace=document.body.dataset.depthMotion==='eco'?110:document.body.dataset.depthMotion==='rich'?30:45;
  if(!last||now-last>=pace){const dt=last?Math.min(.15,(now-last)/1000):.045;t+=dt;last=now;gl.uniform2f(res,canvas.width,canvas.height);gl.uniform1f(clock,t);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);frames++;canvas.parentElement?.classList.add('live-water-ready');if(frames===1)world.dataset.waterRendered='true'}
  raf=requestAnimationFrame(tick)
 }
 function sync(){place();if(gpuBlocked()){stop();canvas.parentElement?.classList.remove('live-water-ready');return}if(!init())return;resize();if(!raf){last=0;world.dataset.waterRunning='true';raf=requestAnimationFrame(tick)}}
 source.addEventListener('load',sync);source.addEventListener('error',()=>{failed=true;stop()});
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();stop();initialized=false;failed=true;canvas.parentElement?.classList.remove('live-water-ready')});
 canvas.addEventListener('webglcontextrestored',()=>{failed=false;initialized=false;frames=0;sync()});
 window.addEventListener('resize',resize,{passive:true});document.addEventListener('visibilitychange',sync);reduced.addEventListener?.('change',sync);
 new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class','data-bloop-scene','data-depth-motion']});sync();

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