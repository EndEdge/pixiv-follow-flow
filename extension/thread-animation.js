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

  async function decode(src, signal) {
    const image = new Image();
    image.alt = '';
    image.className = 'pff-animation-frame';
    image.decoding = 'async';
    image.referrerPolicy = 'origin';
    const cancel = () => image.removeAttribute('src');
    signal.addEventListener('abort', cancel, {once:true});
    try {
      image.src = src;
      await image.decode();
      return image;
    } finally { signal.removeEventListener('abort', cancel); }
  }

  function bind(card, work, signal) {
    if (signal.aborted || Number(work.type) !== 2) return;
    const media = card.querySelector('.pff-media');
    if (!media) return;
    const screen = document.createElement('div');
    screen.className = 'pff-animation-screen';
    screen.hidden = true;
    screen.setAttribute('aria-hidden', 'true');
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
    const error = document.createElement('span');
    error.className = 'pff-animation-error';
    error.setAttribute('role','status');
    error.hidden = true;
    media.append(screen, toggle, error);

    let frames, current = -1, playing;
    function control(state) {
      const label = {play:t('playAnimation'), pause:t('pauseAnimation'), retry:t('retryAnimation')}[state];
      toggle.title = label;
      toggle.setAttribute('aria-label', label);
      path.setAttribute('d', paths[state]);
      path.setAttribute('fill', state === 'retry' ? 'none' : 'currentColor');
    }
    function pause() {
      if (!playing) return;
      playing.abort();
      playing = null;
      control('play');
    }
    function visible() {
      return card.isConnected && !document.hidden && !card.closest('[hidden]');
    }
    async function play() {
      if (signal.aborted || !visible()) return;
      const run = playing = new AbortController();
      control('pause');
      error.hidden = true;
      error.textContent = '';
      try {
        if (!frames) {
          const result = await app.api.animation(work.id, run.signal);
          run.signal.throwIfAborted();
          frames = result;
        }
        let due = performance.now();
        while (!run.signal.aborted && visible()) {
          const next = (current + 1) % frames.length;
          const image = await decode(frames[next].src, run.signal);
          await wait(due - performance.now(), run.signal);
          if (run.signal.aborted || !visible()) break;
          screen.replaceChildren(image);
          screen.hidden = false;
          current = next;
          if (frames.length === 1) break;
          due = performance.now() + frames[next].delay;
        }
        if (playing === run) pause();
      } catch (reason) {
        if (run.signal.aborted || playing !== run) return;
        pause();
        frames = null;
        current = -1;
        error.textContent = reason?.name === 'EncodingError' ? t('animationFrameFailed') : reason?.message || t('animationFailed');
        error.hidden = false;
        control('retry');
      }
    }
    control('play');
    toggle.addEventListener('click', event => {
      event.stopPropagation();
      if (playing) pause(); else play();
    }, {signal});
    media.addEventListener('click', event => { if (event.target.closest('.pff-zoom')) pause(); }, {signal});
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); }, {signal});
    const observer = new IntersectionObserver(entries => {
      if (!entries.at(-1)?.isIntersecting) pause();
    });
    observer.observe(media);
    signal.addEventListener('abort', () => {
      pause();
      observer.disconnect();
      screen.remove();
      toggle.remove();
      error.remove();
    }, {once:true});
  }
  app.threadAnimation = {bind};
})();
