/* Arctic scene: independent of the messaging engine. */
(() => {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const world = document.createElement('div');
  world.id = 'arctic-world';
  world.setAttribute('aria-hidden','true');
  world.innerHTML = '<div class="ocean-light"></div><div class="ocean-rays"></div><div class="ocean-drift"></div><div class="ocean-edge"></div>';
  document.body.prepend(world);
  const intro = document.createElement('div');
  intro.id = 'arctic-intro';
  intro.innerHTML = '<div class="dive-track"><div class="dive-sky"><div class="dive-far"></div><div class="dive-tip"></div></div><div class="dive-sea"><div class="dive-ice"></div></div><div class="dive-surface"></div></div><div class="dive-brand"><img src="logo.png" alt=""><span>Bloop</span></div><button class="dive-skip" type="button">Пропустить</button>';
  document.body.append(intro);
  let done = false, started = false, timer;
  function finish(opts) {
    if (done) return;
    done = true; clearTimeout(timer);
    document.body.classList.add('arctic-arrived');
    intro.classList.add('finished');
    intro.inert = true;
    setTimeout(() => intro.remove(), reduced.matches ? 0 : 420);
    if (typeof opts?.onArrived === 'function') opts.onArrived();
  }
  function play(opts = {}) {
    if (started) return;
    started = true;
    intro.querySelector('button').onclick = () => finish(opts);
    if (reduced.matches) return finish(opts);
    requestAnimationFrame(() => requestAnimationFrame(() => intro.classList.add('diving')));
    timer = setTimeout(() => finish(opts), 3100);
  }
  function dive() {
    if (reduced.matches) return;
    world.classList.remove('depth-change');
    requestAnimationFrame(() => requestAnimationFrame(() => world.classList.add('depth-change')));
  }
  let frame = 0, x = 0, y = 0;
  addEventListener('pointermove', e => {
    if (reduced.matches || document.hidden) return;
    x = e.clientX; y = e.clientY;
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      world.style.setProperty('--px', x + 'px');
      world.style.setProperty('--py', y + 'px');
    });
  }, { passive: true });
  addEventListener('pointerdown', e => {
    if (reduced.matches || !e.target.closest('button,.contact-item,.group-contact-item')) return;
    const ripple = document.createElement('i');
    ripple.className = 'ice-ripple'; ripple.style.left = e.clientX + 'px'; ripple.style.top = e.clientY + 'px';
    document.body.append(ripple); setTimeout(() => ripple.remove(), 480);
  }, {passive:true});
  window.BloopIntro = { play, dive };
})();