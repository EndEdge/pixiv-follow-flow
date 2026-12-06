(() => {
  'use strict';
  const {t} = globalThis.PFFI18n;
  const app = globalThis.PFF ||= {};
  const paths = {
    play:'M8 4.5 19 12 8 19.5Z',
    pause:'M7 5h3v14H7z M14 5h3v14h-3z',
    retry:'M20 12a8 8 0 1 1-2.4-5.7L20 8.7 M20 3.5v5.2h-5.2'
  };

  function wait(ms, signal) {
    if (ms <= 0 || signal.aborted) return;
    return new Promise(resolve => {
      const timer = setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        signal.removeEventListener('abort', done);
        resolve();
      }
      signal.addEventListener('abort', done, {once:true});
    });
  }

  async function decode(blob, signal) {
    const image = new Image();
    image.alt = '';
    image.className = 'pff-animation-frame';
    image.decoding = 'async';
    image.referrerPolicy = 'origin';
    const cancel = () => image.removeAttribute('src');
    const src = URL.createObjectURL(blob);
    signal.addEventListener('abort', cancel, {once:true});
    try {
      image.src = src;
      await image.decode();
      return image;
    } finally {
      signal.removeEventListener('abort', cancel);
      URL.revokeObjectURL(src);
    }
  }

  async function animate(frames, signal, visible, draw, current = -1) {
    let due = performance.now();
    while (!signal.aborted && visible()) {
      const next = (current + 1) % frames.length;
      const image = await decode(frames[next].blob, signal);
      await wait(due - performance.now(), signal);
      if (signal.aborted || !visible()) break;
      draw(image, next);
      current = next;
      if (frames.length === 1) break;
      due = performance.now() + frames[next].delay;
    }
  }

  function createControl() {
    const toggle = document.createElement('button');
    toggle.className = 'pff-animation-toggle';
    toggle.type = 'button';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('width','20');
    svg.setAttribute('height','20');
    svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('stroke','currentColor');
    path.setAttribute('stroke-width','1.6');
    path.setAttribute('stroke-linejoin','round');
    path.setAttribute('stroke-linecap','round');
    svg.append(path);
    toggle.append(svg);
    function control(state) {
      const label = {play:t('playAnimation'), pause:t('pauseAnimation'), retry:t('retryAnimation')}[state];
      toggle.title = label;
      toggle.setAttribute('aria-label', label);
      toggle.setAttribute('aria-pressed', String(state === 'pause'));
      path.setAttribute('d', paths[state]);
      path.setAttribute('fill', state === 'retry' ? 'none' : 'currentColor');
    }
    return {toggle, control};
  }

  function bind(card, work, signal) {
    if (signal.aborted || Number(work.type) !== 2) return;
    const media = card.querySelector('.pff-media');
    if (!media) return;
    const screen = document.createElement('div');
    screen.className = 'pff-animation-screen';
    screen.hidden = true;
    screen.setAttribute('aria-hidden', 'true');
    const {toggle, control} = createControl();
    const error = document.createElement('span');
    error.className = 'pff-animation-error';
    error.setAttribute('role','status');
    error.hidden = true;
    media.append(screen, toggle, error);

    let frames, current = -1, playing, inView = false, userPaused = false, failed = false;
    function pause() {
      playing?.abort();
      playing = null;
      toggle.setAttribute('aria-busy', 'false');
      media.dataset.animationState = failed ? 'error' : 'paused';
      control(failed ? 'retry' : 'play');
    }
    function visible() {
      return inView && card.isConnected && !document.hidden && !card.closest('[hidden]') && !document.querySelector('.pff-viewer[open]');
    }
    function reconcile() {
      if (visible() && !userPaused && !failed && !signal.aborted) {
        if (!playing) play();
      } else pause();
    }
    async function play() {
      if (signal.aborted || !visible()) return;
      const run = playing = new AbortController();
      control('pause');
      media.dataset.animationState = frames ? 'playing' : 'loading';
      toggle.setAttribute('aria-busy', String(!frames));
      error.hidden = true;
      error.textContent = '';
      try {
        if (!frames) {
          const result = await app.api.animation(work.id, run.signal);
          run.signal.throwIfAborted();
          frames = result;
        }
        await animate(frames, run.signal, visible, (image, next) => {
          screen.replaceChildren(image);
          screen.hidden = false;
          image.dataset.frame = String(next);
          media.dataset.animationState = 'playing';
          toggle.setAttribute('aria-busy', 'false');
          current = next;
        }, current);
        if (playing === run) pause();
      } catch (reason) {
        if (run.signal.aborted || playing !== run) return;
        failed = true;
        pause();
        frames = null;
        current = -1;
        error.textContent = reason?.name === 'EncodingError' ? t('animationFrameFailed') : reason?.message || t('animationFailed');
        error.hidden = false;
        control('retry');
      }
    }
    pause();
    toggle.addEventListener('click', event => {
      event.stopPropagation();
      if (playing) { userPaused = true; pause(); }
      else { userPaused = false; failed = false; reconcile(); }
    }, {signal});
    media.addEventListener('click', event => { if (event.target.closest('.pff-zoom')) pause(); }, {signal});
    document.addEventListener('visibilitychange', reconcile, {signal});
    document.addEventListener('close', event => {
      if (event.target?.matches?.('.pff-viewer')) reconcile();
    }, {signal, capture:true});
    const observer = new IntersectionObserver(entries => {
      inView = Boolean(entries.at(-1)?.isIntersecting);
      reconcile();
    });
    observer.observe(media);
    signal.addEventListener('abort', () => {
      pause();
      frames = null;
      observer.disconnect();
      screen.remove();
      toggle.remove();
      error.remove();
    }, {once:true});
  }
  function preview(canvas, work, signal, {ready, failed}) {
    if (signal.aborted) return;
    const {toggle, control} = createControl();
    canvas.after(toggle);
    const dialog = canvas.closest('.pff-viewer');
    const context = canvas.getContext('2d');
    let frames, current = -1, playing, userPaused = false, hasFailed = false, announced = false;
    const visible = () => dialog.open && canvas.isConnected && !document.hidden;
    function pause() {
      playing?.abort();
      playing = null;
      toggle.setAttribute('aria-busy', 'false');
      canvas.dataset.animationState = hasFailed ? 'error' : 'paused';
      control('play');
    }
    async function play() {
      const run = playing = new AbortController();
      control('pause');
      canvas.dataset.animationState = frames ? 'playing' : 'loading';
      toggle.setAttribute('aria-busy', String(!frames));
      try {
        if (!frames) {
          const result = await app.api.animation(work.id, run.signal, {original:true});
          run.signal.throwIfAborted();
          frames = result;
        }
        await animate(frames, run.signal, visible, (image, next) => {
          const resized = canvas.width !== image.naturalWidth || canvas.height !== image.naturalHeight;
          if (resized) {
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
          }
          context.clearRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0);
          canvas.dataset.frame = String(next);
          canvas.dataset.animationState = 'playing';
          toggle.setAttribute('aria-busy', 'false');
          current = next;
          if (!announced || resized) { announced = true; ready(); }
        }, current);
        if (playing === run) pause();
      } catch (reason) {
        if (run.signal.aborted || playing !== run) return;
        pause();
        hasFailed = true;
        canvas.dataset.animationState = 'error';
        frames = null;
        toggle.hidden = true;
        failed(reason);
      }
    }
    function reconcile() {
      if (!signal.aborted && visible() && !userPaused && !hasFailed) {
        if (!playing) play();
      } else pause();
    }
    toggle.addEventListener('click', event => {
      event.stopPropagation();
      if (playing) { userPaused = true; pause(); }
      else { userPaused = false; reconcile(); }
    }, {signal});
    document.addEventListener('visibilitychange', reconcile, {signal});
    signal.addEventListener('abort', () => {
      pause();
      frames = null;
      toggle.remove();
      // Release the backing store as well as decoded frame references.
      canvas.width = canvas.height = 0;
    }, {once:true});
    reconcile();
  }
  app.threadAnimation = {bind, preview};
})();
