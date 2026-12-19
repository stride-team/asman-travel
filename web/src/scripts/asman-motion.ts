import { isDestination, type Destination } from './asman-motion-coordinates';
import type { Globe } from './asman-motion-renderer';

type Cleanup = () => void;

function initAtlas(root: HTMLElement): Cleanup {
  const controller = new AbortController();
  const {signal} = controller;
  const buttons = root.querySelectorAll<HTMLButtonElement>('[data-globe-destination]');
  const routes = root.querySelectorAll<SVGGElement>('[data-globe-route]');
  const controls = root.querySelector<HTMLElement>('[data-globe-controls]');
  const fallbackLinks = root.querySelector<HTMLElement>('[data-globe-nojs]');
  const description = root.querySelector<HTMLElement>('[data-globe-description]');
  const link = root.querySelector<HTMLAnchorElement>('[data-globe-link]');
  const stage = root.querySelector<HTMLElement>('[data-globe-stage]');
  const model = root.querySelector<HTMLElement>('[data-globe-model]');
  const drag = root.querySelector<HTMLElement>('[data-globe-drag]');
  const toggle = root.querySelector<HTMLButtonElement>('[data-globe-toggle]');
  if (!buttons.length || !controls || !fallbackLinks || !description || !link || !stage || !model || !drag || !toggle) return () => {};
  controls.hidden = false;
  fallbackLinks.hidden = true;
  const eligible = window.matchMedia('(min-width: 761px) and (prefers-reduced-motion: no-preference)');
  const network = (navigator as Navigator & {connection?: {saveData?:boolean}}).connection;
  let wants3D = true, nearby = false, failed = false, loading = false;
  let attempt = 0;
  let current: Destination = 'turkey';
  let globe: Globe | null = null;

  function show3D(on: boolean) {
    root.dataset.globeMode = on ? '3d' : 'map';
    toggle!.setAttribute('aria-pressed', String(on));
    drag!.hidden = !on;
    globe?.visible(on && nearby);
  }
  function destroy3D() {
    show3D(false);
    globe?.dispose();
    globe = null;
  }
  function markUnavailable() {
    failed = true;
    ++attempt;
    loading = false;
    destroy3D();
    toggle!.hidden = true;
  }
  const available = () => eligible.matches && !network?.saveData && !failed;
  async function consider3D() {
    if (!available() || !wants3D || !nearby || loading || signal.aborted) return;
    if (globe) { show3D(true); return; }
    loading = true;
    const id = ++attempt;
    try {
      // The renderer and land texture are not fetched until the atlas is near a wide, motion-enabled screen.
      const { mountGlobe } = await import('./asman-motion-renderer');
      if (signal.aborted || id !== attempt || !wants3D || !available() || !nearby) return;
      globe = mountGlobe(model!, markUnavailable);
      if (!globe) { markUnavailable(); return; }
      globe.select(current, false);
      show3D(true);
      toggle!.hidden = false;
    } catch {
      if (!signal.aborted && id === attempt) markUnavailable();
    } finally {
      if (id === attempt) loading = false;
    }
  }
  const watcher = typeof IntersectionObserver !== 'undefined'
    ? new IntersectionObserver(entries => {
      nearby = entries[0]?.isIntersecting ?? false;
      globe?.visible(nearby && wants3D);
      if (nearby) void consider3D();
    }, {rootMargin:'120px 0px'})
    : null;
  watcher?.observe(stage);
  if (!watcher) { nearby = true; void consider3D(); }

  eligible.addEventListener('change', () => {
    if (!available()) {
      ++attempt; loading = false;
      destroy3D(); toggle.hidden = true;
    } else {
      void consider3D();
    }
  }, {signal});

  toggle.textContent = toggle.dataset.model ?? toggle.textContent;
  toggle.setAttribute('aria-pressed', 'false');
  toggle.addEventListener('click', () => {
    wants3D = !wants3D;
    if (wants3D) void consider3D();
    else show3D(false);
  }, {signal});

  buttons.forEach(button => button.addEventListener('click', () => {
    const dest = button.dataset.globeDestination;
    if (!isDestination(dest) || !button.dataset.link || !button.dataset.name || !button.dataset.description) return;
    current = dest;
    buttons.forEach(it => it.setAttribute('aria-pressed', String(it === button)));
    routes.forEach(route => route.classList.toggle('is-current', route.dataset.globeRoute === dest));
    description.textContent = `${button.dataset.name} · ${button.dataset.description}`;
    link.href = button.dataset.link;
    globe?.select(dest, wants3D);
  }, {signal}));

  return () => {
    controller.abort();
    watcher?.disconnect();
    destroy3D();
    toggle.hidden = true;
    controls.hidden = true;
    fallbackLinks.hidden = false;
  };
}

function initMotion(): Cleanup {
  const controller = new AbortController();
  const {signal} = controller;
  const any = document.querySelector('[data-asman-hero],[data-asman-reveal],[data-asman-parallax],[data-asman-magnetic]');
  if (!any) return () => {};
  const setting = window.matchMedia('(min-width: 761px) and (prefers-reduced-motion: no-preference)');
  let undo: Cleanup | null = null;
  let version = 0;
  let hasHeroAnimated = false;
  function stop() { ++version; undo?.(); undo = null; }
  async function start() {
    if (!setting.matches || signal.aborted) return;
    const thisVersion = ++version;
    try {
      const [{ gsap }, { ScrollTrigger }] = await Promise.all([import('gsap'), import('gsap/ScrollTrigger')]);
      if (signal.aborted || thisVersion !== version || !setting.matches) return;
      gsap.registerPlugin(ScrollTrigger);
      const dynamic = new AbortController();
      const context = gsap.context(() => {
        if (!hasHeroAnimated) {
          document.querySelectorAll<HTMLElement>('[data-asman-hero]').forEach(hero => {
            const text = hero.querySelectorAll<HTMLElement>('[data-asman-hero-text]');
            const wrap = hero.querySelector<HTMLElement>('[data-asman-hero-image]');
            const media = wrap?.querySelector('img,video') ?? wrap;
            const sequence = gsap.timeline({ defaults: {ease:'power2.out'} });
            if (text.length) sequence.fromTo(text, { y:14, opacity:.82 }, {y:0,opacity:1,duration:.72,stagger:.095,clearProps:'transform,opacity'}, 0);
            if (media) sequence.fromTo(media, {scale:1.035, transformOrigin:'center center'}, {scale:1,duration:1.16,clearProps:'transform,transformOrigin'}, 0);
          });
          hasHeroAnimated = true;
        }
        gsap.utils.toArray<HTMLElement>('[data-asman-reveal]').forEach(el => {
          // Visible even before JS loads. The reveal never hides interactive content.
          if (el.getBoundingClientRect().top < window.innerHeight * .8) return;
          gsap.fromTo(el, {y:16, opacity:.89}, {
            y:0, opacity:1, duration:.69, ease:'power2.out', clearProps:'transform,opacity',
            scrollTrigger: {trigger:el,start:'top 92%',once:true},
          });
        });
        if (window.matchMedia('(min-width: 761px) and (pointer: fine)').matches) {
          gsap.utils.toArray<HTMLElement>('[data-asman-parallax]').forEach(el => {
            const img = el.querySelector<HTMLElement>('img,video');
            if (!img) return;
            gsap.fromTo(img, {yPercent:-2, scale:1.045}, {
              yPercent:2, scale:1.045, ease:'none',
              scrollTrigger: {trigger:el,start:'top bottom',end:'bottom top',scrub:.5},
            });
          });
          gsap.utils.toArray<HTMLElement>('[data-asman-magnetic]').forEach(el => {
            const xTo = gsap.quickTo(el, 'x', {duration:.28,ease:'power2.out'});
            const yTo = gsap.quickTo(el, 'y', {duration:.28,ease:'power2.out'});
            const move = (e: PointerEvent) => {
              const box = el.getBoundingClientRect();
              xTo(Math.max(-6,Math.min(6,(e.clientX - box.x - box.width/2)*.13)));
              yTo(Math.max(-5,Math.min(5,(e.clientY - box.y - box.height/2)*.17)));
            };
            el.addEventListener('pointermove', move, {signal: dynamic.signal});
            el.addEventListener('pointerleave', () => {xTo(0);yTo(0);}, {signal: dynamic.signal});
          });
        }
      });
      undo = () => { dynamic.abort(); context.revert(); };
    } catch {
      // The content stays visible if an optional motion asset is unavailable.
    }
  }
  setting.addEventListener('change', () => { stop(); void start(); }, {signal});
  // Defers parser-time optional effects, without holding first paint for animation.
  const ticket = requestAnimationFrame(() => { void start(); });
  return () => { controller.abort(); cancelAnimationFrame(ticket); stop(); };
}

let installed = false;
export function installAsmanMotion() {
  if (installed) return;
  installed = true;
  let clear: Cleanup[] = [];
  let running = false;
  function begin() {
    if (running) return;
    running = true;
    clear = Array.from(document.querySelectorAll<HTMLElement>('[data-asman-globe]'), initAtlas);
    clear.push(initMotion());
  }
  function end() {
    clear.forEach(cleanup => cleanup());
    clear = [];
    running = false;
  }
  // Supports Astro client-navigation lifecycle and regular document navigation/BFCache.
  document.addEventListener('astro:before-swap', end);
  document.addEventListener('astro:page-load', begin);
  window.addEventListener('pagehide', end);
  window.addEventListener('pageshow', begin);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, {once:true});
  else begin();
}
