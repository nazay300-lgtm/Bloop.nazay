/* Local visual feedback only. No continuous JavaScript rendering. */
(()=>{
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const selector='.contact-item,.group-contact-item,.radmin-person,.find-direct,.create-direct,.call-ctrl-btn,.icon-btn,.send-btn,.brutal-btn';
 const disabled=()=>reduced.matches||document.hidden||document.body.classList.contains('effects-off')||document.body.classList.contains('window-hidden')||document.body.dataset.depthMotion==='eco';
 let active=null;
 function clear(){active?.classList.remove('north-hover');active=null}
 document.addEventListener('pointerover',e=>{if(disabled()||e.pointerType==='touch')return;const el=e.target.closest(selector);if(el===active)return;clear();if(el&&!el.disabled){active=el;el.classList.add('north-hover')}},{passive:true});
 document.addEventListener('pointerout',e=>{if(active&&!active.contains(e.relatedTarget))clear()},{passive:true});
 window.addEventListener('blur',clear);
 document.addEventListener('pointerdown',e=>{if(disabled()||e.button!==0)return;const el=e.target.closest(selector);if(!el||el.disabled)return;el.classList.remove('north-press');void el.offsetWidth;el.classList.add('north-press');setTimeout(()=>el.classList.remove('north-press'),260)},{passive:true});
 new MutationObserver(()=>{if(disabled())clear()}).observe(document.body,{attributes:true,attributeFilter:['class','data-depth-motion']});
})();