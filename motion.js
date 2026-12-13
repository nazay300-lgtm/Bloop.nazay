/* Bloop Motion: finite UI animations, no perpetual JS render loop. */
const BloopMotion=(()=>{
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),animations=new Map();
 let chatId=null,mode='expressive',ready=false,indicator=null,tooltip=null,tipTarget=null,tipTitle='',tipTimer=0,tabFrame=0;
 const blocked=()=>reduced.matches||document.hidden||document.body.classList.contains('effects-off')||document.body.classList.contains('window-hidden')||document.body.classList.contains('scene-transitioning');
 const calm=()=>mode==='calm';
 function stop(el){const a=animations.get(el);if(a){animations.delete(el);a.cancel()}}
 function animate(el,frames,ms=220){if(!el)return;stop(el);if(blocked())return;const a=el.animate(frames,{duration:calm()?Math.min(ms,130):ms,easing:'cubic-bezier(.2,.75,.25,1)',fill:'none'});animations.set(el,a);const finish=()=>{if(animations.get(el)===a)animations.delete(el)};a.onfinish=finish;a.oncancel=finish;return a}
 function chatChanged(id,changed){chatId=id;if(!changed)return;animate(document.querySelector('.conversation-identity'),[{opacity:.60,transform:'translateX(5px)'},{opacity:1,transform:'none'}],190);animate(document.getElementById('chat-messages'),[{opacity:.60,transform:calm()?'none':'translateY(5px)'},{opacity:1,transform:'none'}],230)}
 function settingsChanged(id){animate(document.getElementById('settings-tab-'+id),[{opacity:.65,transform:calm()?'none':'translateX(5px)'},{opacity:1,transform:'none'}],200)}
 function typing(el){animate(el,[{opacity:.3},{opacity:1}],180)}
 function syncTabs(){if(!indicator)return;cancelAnimationFrame(tabFrame);tabFrame=requestAnimationFrame(()=>{const parent=indicator.parentElement,target=parent.querySelector('.tab-btn.active');if(!target)return;const a=parent.getBoundingClientRect(),b=target.getBoundingClientRect();if(!a.width||!b.width)return;indicator.style.setProperty('--tab-x',(b.left-a.left)+'px');indicator.style.setProperty('--tab-w',b.width+'px');indicator.classList.add('motion-tab-ready');parent.classList.add('motion-tabs-ready')})}
 function updateMode(value){mode=value==='calm'?'calm':'expressive';document.body.classList.toggle('motion-calm',calm());for(const v of ['expressive','calm'])document.getElementById('motion-'+v).setAttribute('aria-pressed',String(v===mode));document.getElementById('motion-mode-note').textContent=calm()?'Меньше декоративных переливов, короткие переходы. Вода и заледенение остаются.':'Плавные переходы, световые акценты и реакции элементов.';try{localStorage.setItem('bloop_motion_style',mode)}catch{}}
 function hideTip(){clearTimeout(tipTimer);tipTimer=0;if(tipTarget&&tipTitle&&!tipTarget.hasAttribute('title'))tipTarget.setAttribute('title',tipTitle);tipTarget=null;tipTitle='';if(tooltip)tooltip.hidden=true}
 function showTip(el){if(!el.isConnected||blocked()||!el.getClientRects().length)return hideTip();const title=el.getAttribute('title');if(!title)return hideTip();tipTitle=title;el.removeAttribute('title');tooltip.textContent=title;tooltip.hidden=false;const r=el.getBoundingClientRect(),w=tooltip.offsetWidth,h=tooltip.offsetHeight;tooltip.style.left=Math.max(8,Math.min(innerWidth-w-8,r.left+(r.width-w)/2))+'px';tooltip.style.top=Math.max(8,r.top-h-8>=8?r.top-h-8:Math.min(innerHeight-h-8,r.bottom+8))+'px'}
 function scheduleTip(el){if(!el||el===tipTarget)return;hideTip();if(blocked()||!el.getAttribute('title'))return;tipTarget=el;tipTimer=setTimeout(()=>showTip(el),380)}
 function setup(){if(ready)return;ready=true;
  const tabs=document.querySelector('.sidebar-tabs');indicator=document.createElement('i');indicator.className='motion-tab-line';indicator.setAttribute('aria-hidden','true');tabs.append(indicator);
  tooltip=document.createElement('div');tooltip.className='motion-tooltip';tooltip.hidden=true;tooltip.setAttribute('aria-hidden','true');document.body.append(tooltip);
  let saved='expressive';try{saved=localStorage.getItem('bloop_motion_style')||saved}catch{}updateMode(saved);
  for(const v of ['expressive','calm'])document.getElementById('motion-'+v).onclick=()=>updateMode(v);
  const target=e=>e.target instanceof Element?e.target.closest('button[title],button'):null;
  document.addEventListener('pointerover',e=>{if(e.pointerType!=='touch')scheduleTip(target(e))},{passive:true});
  document.addEventListener('pointerout',e=>{if(tipTarget&&!tipTarget.contains(e.relatedTarget))hideTip()},{passive:true});
  document.addEventListener('focusin',e=>{if(e.target.matches?.('button:focus-visible'))scheduleTip(e.target)});
  document.addEventListener('focusout',hideTip);document.addEventListener('pointerdown',hideTip,{passive:true});document.addEventListener('scroll',hideTip,true);
  const settle=()=>{if(blocked()){hideTip();for(const el of [...animations.keys()])stop(el)}};
  document.addEventListener('visibilitychange',settle);window.addEventListener('blur',hideTip);reduced.addEventListener?.('change',settle);
  new MutationObserver(settle).observe(document.body,{attributes:true,attributeFilter:['class','data-bloop-scene']});
  new ResizeObserver(syncTabs).observe(tabs);window.addEventListener('resize',()=>{syncTabs();hideTip()},{passive:true});syncTabs()
 }
 return {setup,syncTabs,chatChanged,settingsChanged,typing,get chatId(){return chatId},get mode(){return mode},get activeAnimations(){return animations.size}}
})();
