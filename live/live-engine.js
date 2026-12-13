/* Bloop Live: single artwork, separately masked optics. No external libraries. */
(()=>{
'use strict';
const VERT=`attribute vec2 p; varying vec2 uv; void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}`;
const FRAG=`precision mediump float; varying vec2 uv;
uniform sampler2D art, masks, flow; uniform float time,aspect,energy; uniform vec2 cursor; uniform vec3 ripple;
void main(){
 vec2 p=uv; vec4 m=texture2D(masks,p); vec2 f=texture2D(flow,p).rg*2.-1.;
 float surf=m.r,ice=m.g,water=1.-ice,depth=m.b;
 float w1=sin(uv.x*35.+uv.y*21.-time*.95),w2=sin(uv.x*18.-uv.y*28.+time*.68);
 vec2 move=(f*.003+vec2(w1*.008+w2*.0035,w2*.017+w1*.006))*surf;
 move+=vec2(sin(uv.y*17.+time*.31),cos(uv.x*13.-time*.25))*.0008*water*(1.-surf);
 // Very slight depth-dependent optical parallax. Ice silhouette is pinned.
 move+=(cursor-vec2(.5))*.0024*water*depth;
 vec2 dr=(uv-ripple.xy)*vec2(aspect,1.); float d=length(dr); float age=ripple.z;
 float ring=sin((d-age*.19)*100.)*exp(-pow((d-age*.19)*19.,2.))*exp(-age*2.0)*step(0.,age)*step(age,2.7);
 move+=normalize(dr+vec2(.0001))*.0035*ring*water/vec2(aspect,1.);
 vec3 col=texture2D(art,clamp(p+move*energy,.001,.999)).rgb;
 float l=dot(col,vec3(.2126,.7152,.0722));
 float shimmer=sin(uv.y*21.+uv.x*8.+time*.67)*sin(uv.y*7.-uv.x*15.-time*.4);
 col*=1.+surf*.16*shimmer*energy;
 // Light is animated on the ice; not the rock geometry.
 float glint=pow(max(0.,sin(uv.y*10.-uv.x*19.+time*.36)),5.);
 col+=vec3(.06,.17,.22)*ice*glint*smoothstep(.15,.7,l)*energy;
 float beam=pow(max(0.,sin((uv.x-.56+uv.y*.13)*22.+time*.25)),7.);
 col+=vec3(.018,.065,.084)*water*beam*exp(-uv.y*3.)*energy;
 gl_FragColor=vec4(col,1.);
}`;
const profiles={eco:{fps:0,scale:0,energy:0},balanced:{fps:24,scale:.75,energy:.75},rich:{fps:40,scale:1,energy:1}};
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)};
// Hand-authored boundary of the full-frame main art; no rectangular crop.
const edge=[[0,.291],[.09,.293],[.16,.281],[.22,.284],[.28,.25],[.35,.245],[.41,.269],[.48,.266],[.55,.25],[.63,.253],[.70,.267],[.77,.26],[.84,.255],[.90,.253],[1,.261]];
function iceEdge(y){for(let i=1;i<edge.length;i++)if(y<=edge[i][0]){const a=edge[i-1],b=edge[i];return a[1]+(b[1]-a[1])*(y-a[0])/(b[0]-a[0]);}return edge.at(-1)[1]}
function maps(kind){const w=256,h=144,mask=document.createElement('canvas'),flow=document.createElement('canvas');for(const c of [mask,flow]){c.width=w;c.height=h}const mc=mask.getContext('2d'),fc=flow.getContext('2d'),m=mc.createImageData(w,h),f=fc.createImageData(w,h);for(let j=0;j<h;j++)for(let i=0;i<w;i++){const x=(i+.5)/w,y=(j+.5)/h,k=(j*w+i)*4;const ice=kind==='call'?Math.max(1-smooth(.10,.20,x),smooth(.85,.96,x)):1-smooth(iceEdge(y)-.018,iceEdge(y)+.008,x);const surface=(1-smooth(.035,.27,y))*(1-ice);m.data.set([surface*255,ice*255,smooth(.12,1,y)*255,255],k);f.data.set([128+90*Math.sin(x*13+y*19),128+90*Math.cos(x*16-y*11),0,255],k)}mc.putImageData(m,0,0);fc.putImageData(f,0,0);return [mask,flow]}
function create(root,url,kind='main'){
 const canvas=document.createElement('canvas'),poster=document.createElement('img');poster.alt='';poster.draggable=false;poster.src=url;const layer=document.createElement('div');layer.className='bloop-live-layer';layer.setAttribute('aria-hidden','true');layer.append(poster,canvas);root.append(layer);const ambient=window.BloopAmbient?.create(layer,url,kind);
 let gl,program,buffer,textures=[],locations={},raf=0,last=0,t=0,ready=false,failed=false,mode='balanced',visible=true,off=false,mouse=[.5,.5],target=[.5,.5],hit=[.5,.5,-100],frames=0,destroyed=false;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const allowed=()=>!destroyed&&visible&&!off&&!document.hidden&&!reduced.matches&&mode!=='eco'&&ready&&!failed;
 function shader(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s}
 function texture(src,i){const tex=gl.createTexture();textures.push(tex);gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,tex);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src)}
 function setup(){if(destroyed||ready||failed||!poster.naturalWidth){sync();return;}try{gl=canvas.getContext('webgl',{alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'low-power',failIfMajorPerformanceCaveat:true});if(!gl)throw Error('WebGL unavailable');const vs=shader(gl.VERTEX_SHADER,VERT),fs=shader(gl.FRAGMENT_SHADER,FRAG);program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);const p=gl.getAttribLocation(program,'p');gl.enableVertexAttribArray(p);gl.vertexAttribPointer(p,2,gl.FLOAT,false,0,0);const [m,f]=maps(kind);texture(poster,0);texture(m,1);texture(f,2);for(const [i,n] of ['art','masks','flow'].entries())gl.uniform1i(gl.getUniformLocation(program,n),i);for(const n of ['time','aspect','energy','cursor','ripple'])locations[n]=gl.getUniformLocation(program,n);ready=true;resize();sync()}catch(e){failed=true;layer.dataset.error=String(e.message);sync()}}
 function resize(){if(!ready)return;const r=root.getBoundingClientRect();if(r.width<1||r.height<1)return;const scale=profiles[mode].scale||.75;const w=Math.max(1,Math.round(Math.min(1920,r.width*scale))),h=Math.max(1,Math.round(Math.min(1080,r.height*scale)));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h)}}
 function stop(){if(raf)cancelAnimationFrame(raf);raf=0;last=0;layer.classList.remove('live-rendering');layer.dataset.running='false'}
 function tick(now){raf=0;if(!allowed())return stop();const q=profiles[mode];if(!last||now-last>=1000/q.fps-1){const dt=last?Math.min(.12,(now-last)/1000):.04;t+=dt;last=now;mouse=mouse.map((v,i)=>v+(target[i]-v)*.12);gl.uniform1f(locations.time,t);gl.uniform1f(locations.aspect,canvas.width/canvas.height);gl.uniform1f(locations.energy,q.energy);gl.uniform2f(locations.cursor,...mouse);gl.uniform3f(locations.ripple,hit[0],hit[1],t-hit[2]);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);frames++;layer.classList.add('live-rendering');layer.dataset.running='true'}raf=requestAnimationFrame(tick)}
 function sync(){ambient?.setActive(!destroyed&&visible&&!off&&!document.hidden&&!reduced.matches&&mode!=='eco'&&layer.dataset.loaded==='true',mode);if(!allowed())return stop();resize();if(!raf)raf=requestAnimationFrame(tick)}
 function pointer(x,y,click=false){const r=root.getBoundingClientRect();if(!r.width||!r.height)return;target=[Math.max(0,Math.min(1,(x-r.left)/r.width)),Math.max(0,Math.min(1,(y-r.top)/r.height))];if(click){if(allowed())hit=[...target,t];else ambient?.ripple(...target)}}
 const ro=new ResizeObserver(resize);ro.observe(root);document.addEventListener('visibilitychange',sync);reduced.addEventListener('change',sync);
 poster.addEventListener('load',()=>{if(destroyed)return;layer.dataset.loaded='true';setup()});poster.addEventListener('error',()=>{layer.dataset.error='Artwork missing';failed=true;sync()});if(poster.complete&&poster.naturalWidth){layer.dataset.loaded='true';setup()}
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();stop();ready=false;failed=true});canvas.addEventListener('webglcontextrestored',()=>{if(destroyed)return;ready=false;failed=false;textures=[];setup()});
 return {layer,pointer,setMode(v){if(v in profiles&&mode!==v){mode=v;sync()}},setVisible(v){visible=!!v;sync()},setOff(v){off=!!v;sync()},stats(){return {ready,failed,frames,mode,running:!!raf,ambient:!!ambient?.active,error:layer.dataset.error||''}},destroy(){destroyed=true;stop();ro.disconnect();document.removeEventListener('visibilitychange',sync);reduced.removeEventListener('change',sync);if(gl){for(const x of textures)gl.deleteTexture(x);if(buffer)gl.deleteBuffer(buffer);if(program)gl.deleteProgram(program)}layer.remove()}};
}
window.BloopLive={create,maps,iceEdge};
})();
