(() => {
  'use strict';
  const {t, locale} = globalThis.PFFI18n;

  const PFF = window.PFF;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, className, run) {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', run);
    return node;
  }

  function artworkLink(work) {
    return '/artworks/' + encodeURIComponent(work.id);
  }

  function enablePreviewZoom(dialog, image, page, label) {
    const events = new AbortController();
    const options = {signal: events.signal};
    let drag;
    let dragged = false;
    const atOriginal = () => dialog.classList.contains('pff-original');
    const pixelWidth = () => image.naturalWidth || (image.localName === 'canvas' && image.width) || page.width;
    const pixelHeight = () => image.naturalHeight || (image.localName === 'canvas' && image.height) || page.height;

    function updateControl() {
      if (!dialog.open) return;
      if (atOriginal() && pixelWidth() <= dialog.clientWidth && pixelHeight() <= dialog.clientHeight) {
        dialog.classList.remove('pff-original');
      }
      const rect = image.getBoundingClientRect();
      const canZoom = atOriginal() || pixelWidth() > rect.width + 0.5 || pixelHeight() > rect.height + 0.5;
      image.classList.toggle('pff-can-zoom', canZoom);
      if (canZoom) {
        image.tabIndex = 0;
        image.setAttribute('role', 'button');
        image.setAttribute('aria-pressed', String(atOriginal()));
        image.title = atOriginal() ? t('fitImage') : t('actualImageSize');
        image.setAttribute('aria-label', label + '，' + image.title);
      } else {
        if (document.activeElement === image) dialog.focus({preventScroll:true});
        for (const name of ['tabindex', 'role', 'aria-pressed', 'aria-label', 'title']) image.removeAttribute(name);
        if (image.localName === 'canvas') {
          image.setAttribute('role', 'img');
          image.setAttribute('aria-label', label);
        }
      }
    }

    function toggle(x, y) {
      const fit = image.getBoundingClientRect();
      if (atOriginal()) {
        dialog.classList.remove('pff-original');
        dialog.scrollTo(0, 0);
      } else {
        if (pixelWidth() <= fit.width + 0.5 && pixelHeight() <= fit.height + 0.5) return;
        x ??= fit.left + fit.width / 2;
        y ??= fit.top + fit.height / 2;
        const imageX = (x - fit.left) / fit.width * pixelWidth();
        const imageY = (y - fit.top) / fit.height * pixelHeight();
        dialog.classList.add('pff-original');
        const frame = dialog.getBoundingClientRect();
        // Keep the detail under the pointer when moving from fit to 1:1.
        dialog.scrollTo(imageX - (x - frame.left), imageY - (y - frame.top));
      }
      updateControl();
    }
    image.draggable = false;
    image.addEventListener('click', event => {
      if (!dragged) toggle(event.detail ? event.clientX : undefined, event.detail ? event.clientY : undefined);
      dragged = false;
    }, options);
    image.addEventListener('keydown', event => {
      if (!event.repeat && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        toggle();
      }
    }, options);
    image.addEventListener('pointerdown', event => {
      dragged = false;
      if (!atOriginal() || event.pointerType !== 'mouse' || event.button !== 0) return;
      image.setPointerCapture(event.pointerId);
      drag = {id: event.pointerId, x: event.clientX, y: event.clientY, left: dialog.scrollLeft, top: dialog.scrollTop};
    }, options);
    image.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!dragged && Math.hypot(dx, dy) < 5) return;
      dragged = true;
      dialog.classList.add('pff-panning');
      dialog.scrollTo(drag.left - dx, drag.top - dy);
    }, options);
    image.addEventListener('lostpointercapture', () => {
      drag = undefined;
      dialog.classList.remove('pff-panning');
    }, options);
    const resize = new ResizeObserver(updateControl);
    resize.observe(dialog);
    updateControl();
    function dispose() {
      events.abort();
      resize.disconnect();
      dialog.classList.remove('pff-original', 'pff-panning');
      dialog.scrollTo(0, 0);
    }
    return {refresh: updateControl, dispose};
  }

  function openReader(pages, start, work, anchor, signal) {
    const animated = Number(work.type) === 2;
    const dialog = el('dialog', 'pff-viewer');
    dialog.setAttribute('aria-label', work.title || t('artworkPreview'));
    const retry = button(t(animated ? 'retryAnimation' : 'retryOriginalImage'), 'pff-preview-retry', () => show(index));
    const previous = button('', 'pff-preview-nav pff-preview-previous', () => show(index - 1));
    const next = button('', 'pff-preview-nav pff-preview-next', () => show(index + 1));
    for (const [control, symbol, label] of [[previous, 'previous', t('previousImage')], [next, 'next', t('nextImage')]]) {
      control.append(PFF.actions.icon(symbol));
      control.title = label;
      control.setAttribute('aria-label', label);
    }
    let photo;
    let zoom;
    let playback;
    let index = start;
    async function show(i) {
      if (i < 0 || i >= pages.length) return;
      const focused = document.activeElement;
      zoom?.dispose();
      playback?.abort();
      index = i;
      retry.hidden = true;
      dialog.setAttribute('aria-busy', 'true');
      const page = pages[i];
      const label = t('artworkPageLabel', work.title || t('artwork'), i + 1);
      const frame = el('div', 'pff-preview-frame pff-awaiting-original');
      frame.style.setProperty('--pff-page-width', page.width + 'px');
      frame.style.setProperty('--pff-page-ratio', String(page.width / page.height));
      const progress = el('div', 'pff-preview-progress');
      progress.setAttribute('role', 'progressbar');
      progress.setAttribute('aria-label', t(animated ? 'loadingAnimation' : 'loadingOriginalImage'));
      const image = el(animated ? 'canvas' : 'img', 'pff-zoomphoto');
      if (animated) {
        image.width = page.width;
        image.height = page.height;
        image.textContent = label;
      } else {
        image.referrerPolicy = 'origin';
        image.fetchPriority = 'high';
        image.alt = '';
      }
      previous.hidden = i === 0;
      next.hidden = i === pages.length - 1;
      frame.append(image, progress, previous, next);
      const previousPhoto = photo;
      photo = image;
      previousPhoto?.removeAttribute('src');
      dialog.replaceChildren(frame, retry);
      // A mouse click may have focused the previous image. Keep arrow keys
      // routed to the dialog when that focused element is replaced.
      if (focused === previous && !previous.hidden) previous.focus({preventScroll:true});
      else if (focused === next && !next.hidden) next.focus({preventScroll:true});
      else dialog.focus({preventScroll:true});
      zoom = enablePreviewZoom(dialog, image, page, label);
      function failed() {
        if (image !== photo || !dialog.open) return;
        const hadFocus = document.activeElement === image;
        zoom?.dispose();
        zoom = undefined;
        frame.classList.add('pff-original-failed');
        progress.hidden = true;
        dialog.setAttribute('aria-busy', 'false');
        retry.hidden = false;
        if (hadFocus) retry.focus({preventScroll:true});
      }
      function loaded() {
        if (image !== photo || !dialog.open) return;
        progress.hidden = true;
        frame.classList.remove('pff-awaiting-original');
        if (!animated) image.alt = label;
        else {
          frame.style.setProperty('--pff-page-width', image.width + 'px');
          frame.style.setProperty('--pff-page-ratio', String(image.width / image.height));
        }
        dialog.setAttribute('aria-busy', 'false');
        zoom.refresh();
      }
      if (animated) {
        playback = new AbortController();
        PFF.threadAnimation.preview(image, work, playback.signal, {ready:loaded, failed});
        return;
      }
      image.addEventListener('error', failed, {once:true});
      image.addEventListener('load', loaded, {once:true});
      try {
        const original = page.original || (await PFF.api.pages(work.id, signal))[i]?.original;
        if (image !== photo || !dialog.open) return;
        if (!original) throw Error(t('originalImageMissing'));
        image.src = original;
      } catch { failed(); }
    }
    dialog.addEventListener('keydown', event => {
      if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
          (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        event.preventDefault();
        show(index + (event.key === 'ArrowRight' ? 1 : -1));
      }
    });
    let touchStart;
    dialog.addEventListener('touchstart', event => {
      touchStart = event.touches.length === 1 && photo?.parentElement?.contains(event.target) && !dialog.classList.contains('pff-original')
        ? event.touches[0] : null;
    }, {passive:true});
    dialog.addEventListener('touchcancel', () => { touchStart = null; });
    dialog.addEventListener('touchend', event => {
      if (!touchStart) return;
      const end = event.changedTouches[0];
      const dx = end.clientX - touchStart.clientX;
      const dy = end.clientY - touchStart.clientY;
      touchStart = null;
      if (Math.abs(dx) > 45 && Math.abs(dx) > 1.5 * Math.abs(dy)) show(index + (dx < 0 ? 1 : -1));
    }, {passive:true});
    const close = () => dialog.close();
    dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
    signal.addEventListener('abort', close, {once:true});
    dialog.addEventListener('close', () => {
      signal.removeEventListener('abort', close);
      playback?.abort();
      zoom?.dispose();
      photo?.removeAttribute('src');
      dialog.remove();
      // Chrome restores focus when close() runs. Its later close event can arrive
      // after the user has already moved to a download button or another image.
      if (anchor.isConnected && (!document.activeElement || document.activeElement === document.body)) {
        anchor.focus({preventScroll:true});
      }
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    show(start);
  }

  function makeCard(view, work) {
    const card = el('article', 'pff-card');
    view.workByCard.set(card, work);
    card.dataset.workId = work.id;
    if (work.masked) {
      const link = el('a', 'pff-mask', t('maskedByPixiv'));
      link.href = artworkLink(work);
      link.setAttribute('data-pff-native', '');
      card.append(link);
      return card;
    }
    const header = el('header', 'pff-byline');
    const author = el('a', 'pff-author');
    author.href = PFF.routes.artistFlowHref('/users/' + encodeURIComponent(work.userId));
    const authorName = work.artist || t('viewArtist');
    const avatar = el('span', 'pff-avatar', [...(work.artist || t('artist'))][0]);
    avatar.setAttribute('aria-hidden', 'true');
    if (work.avatar) {
      const image = el('img');
      image.alt = '';
      image.loading = 'lazy';
      image.addEventListener('error', () => image.remove(), {once:true});
      image.src = work.avatar;
      avatar.append(image);
    }
    const followStatus = el('span', 'pff-follow-error');
    followStatus.setAttribute('role', 'status');
    author.append(avatar, el('span', 'pff-author-name', authorName));
    PFF.authorPreview?.bind(author, work, view.signal, followStatus);
    header.append(author);
    if (work.date) {
      const date = new Date(work.date);
      if (Number.isFinite(date.getTime())) {
        const time = el('time', 'pff-date', date.toLocaleDateString(locale, {
          year:date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
          month:'short', day:'numeric'
        }));
        time.dateTime = date.toISOString();
        time.title = date.toLocaleString(locale, {hour12:false});
        time.setAttribute('aria-label', time.title);
        header.append(time);
      }
    }
    const actions = el('div', 'pff-actionbar');
    const controls = PFF.actions.mount(actions, work);
    const caption = PFF.caption.mount(work, view.signal, controls.setStats);
    caption.element.prepend(followStatus);
    card.append(header, caption.element);
    const media = el('div', 'pff-media');
    const rail = el('div', 'pff-rail');
    rail.tabIndex = 0;
    rail.setAttribute('aria-label', t('artworkMedia'));
    const count = Math.max(1, Number(work.count) || 1);
    rail.classList.toggle('pff-single', count === 1);
    const counter = el('span', 'pff-counter', '1 / ' + count);
    const previous = button('', 'pff-prev', () => move(-1));
    const next = button('', 'pff-next', () => move(1));
    previous.append(PFF.actions.icon('previous'));
    next.append(PFF.actions.icon('next'));
    previous.setAttribute('aria-label', t('previousImage'));
    next.setAttribute('aria-label', t('nextImage'));
    previous.hidden = true;
    next.hidden = true;
    counter.hidden = count === 1;
    media.append(rail, counter, previous, next);
    const body = el('div', 'pff-card-body');
    body.append(media, actions);
    card.append(body);

    let pages;
    let items = [];
    let stops;
    let requestedStop;
    let drag;
    let glideFrame = 0;
    let suppressClick = false;
    let busy = false;
    let nearby = false;
    let error;
    let frame = 0;

    function pageStops() {
      if (stops) return stops;
      const end = Math.max(0, rail.scrollWidth - rail.clientWidth);
      stops = [0];
      for (const {slot} of items) {
        const left = Math.min(slot.offsetLeft, end);
        if (left > stops[stops.length - 1] + 1) stops.push(left);
        if (left === end) break;
      }
      return stops;
    }
    function updateArrows() {
      const positions = pageStops();
      const left = positions[requestedStop] ?? rail.scrollLeft;
      const atStart = left <= 1, atEnd = left >= positions.at(-1) - 1;
      if ((atStart && document.activeElement === previous) || (atEnd && document.activeElement === next)) rail.focus({preventScroll:true});
      previous.hidden = atStart;
      next.hidden = atEnd;
    }
    function layout() {
      frame = 0;
      if (!nearby || !pages || rail.clientWidth === 0) return;
      const left = rail.scrollLeft;
      const right = left + rail.clientWidth;
      let first = items.findIndex(item => item.slot.offsetLeft + item.slot.offsetWidth > left + 2);
      if (first === -1) first = 0;
      let last = first;
      while (last + 1 < items.length && items[last + 1].slot.offsetLeft < right - 2) last++;
      for (let i = Math.max(0, first - 1); i <= Math.min(items.length - 1, last + 1); i++) {
        if (!items[i].photo.hasAttribute('src')) items[i].photo.src = pages[i].preview;
      }
      counter.textContent = (first + 1) + (last > first ? '–' + (last + 1) : '') + ' / ' + items.length;
      if (requestedStop != null && Math.abs(left - pageStops()[requestedStop]) < 1) requestedStop = undefined;
      updateArrows();
    }
    function scheduleLayout() {
      if (!frame && nearby) frame = requestAnimationFrame(layout);
    }
    function move(direction, pageControl) {
      if (!items.length) return;
      stopGlide();
      const positions = pageStops();
      let index;
      if (pageControl) {
        const slot = pageControl.closest('.pff-slot');
        const adjacent = direction > 0 ? slot.nextElementSibling : slot.previousElementSibling;
        if (!adjacent) return;
        const selector = pageControl.matches('.pff-page-save') ? '.pff-page-save:enabled' : '.pff-zoom';
        const nextControl = adjacent.querySelector(selector) || rail;
        nextControl.focus({preventScroll:true});
        const left = Math.min(adjacent.offsetLeft, positions.at(-1));
        index = positions.findIndex(p => p >= left - 1);
      } else {
        const left = positions[requestedStop] ?? rail.scrollLeft;
        index = direction > 0 ? positions.findIndex(p => p > left + 1) : positions.findLastIndex(p => p < left - 1);
      }
      if (index < 0) index = direction > 0 ? positions.length - 1 : 0;
      requestedStop = index;
      rail.scrollTo({left: positions[requestedStop], behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
      updateArrows();
    }
    function makeSlot(page, index, pending = false) {
      const slot = el('div', 'pff-slot');
      const aspect = page.width > 0 && page.height > 0 ? page.width / page.height : 0.75;
      slot.style.setProperty('--pff-aspect', String(aspect));
      const zoom = button('', 'pff-zoom', () => {
        if (pages) openReader(pages, index, work, zoom, view.signal);
      });
      zoom.setAttribute('aria-label', t('zoomPage', index + 1));
      const photo = el('img', 'pff-photo');
      photo.alt = t('artworkPageLabel', work.title || t('artwork'), index + 1);
      photo.decoding = 'async';
      zoom.append(photo);
      slot.append(zoom);
      if (!pending) {
        photo.addEventListener('error', () => {
          if (slot.querySelector('.pff-media-retry')) return;
          const retry = button(t('retryImage'), 'pff-media-retry', () => {
            retry.remove();
            photo.src = page.preview;
          });
          slot.append(retry);
        });
      }
      if (!pending && work.type !== 2 && pages.length > 1) {
        slot.append(controls.pageButton(index));
      }
      return { slot, photo };
    }
    const placeholder = makeSlot(work, 0, true);
    placeholder.slot.classList.add('pff-placeholder');
    rail.append(placeholder.slot);
    async function prepare() {
      if (busy || pages || !nearby || error) return;
      busy = true;
      try {
        const pageList = work.type === 2 ? [work] : await PFF.api.pages(work.id, view.signal);
        if (view.signal.aborted) return;
        if (!pageList.length || pageList.some(page => !page.preview)) throw new Error(t('artworkImageDataIncomplete'));
        pages = pageList;
        items = pages.map((page, index) => makeSlot(page, index));
        stops = undefined;
        rail.classList.toggle('pff-single', items.length === 1);
        counter.hidden = items.length === 1;
        rail.replaceChildren(...items.map(item => item.slot));
        scheduleLayout();
      } catch (reason) {
        if (!view.signal.aborted) {
          error = button(t('retryImage'), 'pff-media-retry', () => {
            error.remove();
            error = null;
            prepare();
          });
          error.title = reason.message;
          media.append(error);
        }
      } finally {
        busy = false;
      }
    }
    function stopGlide() {
      cancelAnimationFrame(glideFrame);
      glideFrame = 0;
    }
    function glide(velocity) {
      if (Math.abs(velocity) < 0.16 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      // A constant deceleration starts at the measured release speed.
      const speed = Math.max(-4, Math.min(4, velocity));
      const duration = Math.min(520, Math.abs(speed) / 0.006);
      const distance = speed * duration / 2;
      const start = rail.scrollLeft, end = pageStops().at(-1);
      const released = performance.now();
      function advance(now) {
        const t = Math.max(0, Math.min(1, (now - released) / duration));
        const left = start + distance * t * (2 - t);
        rail.scrollLeft = Math.max(0, Math.min(end, left));
        glideFrame = t < 1 && left > 0 && left < end ? requestAnimationFrame(advance) : 0;
      }
      glideFrame = requestAnimationFrame(advance);
    }
    rail.addEventListener('scroll', scheduleLayout, { passive: true });
    rail.addEventListener('wheel', event => {
      stopGlide();
      if (!event.deltaX && !event.shiftKey) return;
      requestedStop = undefined;
      rail.classList.remove('pff-mouse-scroll');
    }, {passive:true});
    rail.addEventListener('dragstart', event => {
      if (event.target.closest('.pff-zoom')) event.preventDefault();
    });
    rail.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      const zoom = event.target.closest('.pff-zoom');
      const gutter = event.target === rail && event.offsetY >= rail.clientHeight;
      const handle = zoom || (!gutter && !event.target.closest('button, a[href]') && rail);
      suppressClick = Boolean(glideFrame && handle);
      stopGlide();
      if (event.pointerType !== 'mouse') {
        rail.classList.remove('pff-mouse-scroll');
        requestedStop = undefined;
        return;
      }
      if (!handle || pageStops().length <= 1) return;
      if (requestedStop != null) {
        rail.classList.add('pff-mouse-scroll');
        rail.scrollTo({left: rail.scrollLeft, behavior: 'instant'});
        requestedStop = undefined;
        scheduleLayout();
      }
      handle.setPointerCapture(event.pointerId);
      const left = rail.scrollLeft;
      drag = {id:event.pointerId, x:event.clientX, left, moved:false, samples:[{time:event.timeStamp, left}]};
    });
    function followPointer(event) {
      const distance = drag.x - event.clientX;
      if (!drag.moved && Math.abs(distance) < 6) return;
      if (!drag.moved) {
        drag.moved = true;
        rail.classList.add('pff-dragging', 'pff-mouse-scroll');
      }
      drag.x = event.clientX;
      drag.left = Math.max(0, Math.min(pageStops().at(-1), drag.left + distance));
      rail.scrollLeft = drag.left;
      // A pause drops older motion; reversing starts a new velocity estimate.
      const samples = drag.samples;
      while (samples.length && event.timeStamp - samples[0].time > 100) samples.shift();
      const last = samples.at(-1);
      if (last && (drag.left - last.left) * (last.left - samples[0].left) < 0) samples.splice(0, samples.length - 1);
      samples.push({time:event.timeStamp, left:drag.left});
    }
    rail.addEventListener('pointermove', event => {
      if (drag?.id === event.pointerId) followPointer(event);
    });
    function finishDrag(event) {
      if (drag?.id !== event.pointerId) return;
      const released = event.type === 'pointerup';
      if (released) followPointer(event);
      const {moved, samples} = drag;
      drag = undefined;
      if (!moved) return;
      suppressClick = true;
      rail.classList.remove('pff-dragging');
      const first = samples[0], last = samples.at(-1);
      if (released && nearby && last.time > first.time) glide((last.left - first.left) / (last.time - first.time));
    }
    rail.addEventListener('pointerup', finishDrag);
    rail.addEventListener('pointercancel', finishDrag);
    rail.addEventListener('lostpointercapture', finishDrag);
    rail.addEventListener('click', event => {
      if (suppressClick && event.detail > 0) {
        suppressClick = false;
        event.preventDefault();
        event.stopPropagation();
      }
    }, true);
    media.addEventListener('keydown', event => {
      if (!event.altKey && !event.metaKey && !event.ctrlKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault();
        move(event.key === 'ArrowRight' ? 1 : -1, event.target.closest('.pff-zoom, .pff-page-save'));
      }
    });
    view.cards.set(card, visible => {
      nearby = visible;
      controls.observeHistory(visible);
      if (visible) { prepare(); caption.load(); caption.measure(); scheduleLayout(); }
      else stopGlide();
    });
    view.widths.set(rail, () => { stopGlide(); stops = requestedStop = undefined; scheduleLayout(); });
    view.widths.set(caption.element, caption.measure);
    view.near.observe(card);
    view.resize.observe(rail);
    view.resize.observe(caption.element);
    view.disposers.push(() => {
      view.near.unobserve(card);
      view.resize.unobserve(rail);
      view.resize.unobserve(caption.element);
      stopGlide();
      cancelAnimationFrame(frame);
      controls.dispose();
    });
    if (work.type === 2) PFF.threadAnimation.bind(card, work, view.signal);
    return card;
  }

  // All three surfaces use the same artwork component, observers and download controls.
  class TimelineView {
    constructor(pageRoute) {
      this.route = pageRoute;
      this.abort = new AbortController();
      this.signal = this.abort.signal;
      this.shell = el('div', 'pff-shell');
      this.cards = new WeakMap();
      this.workByCard = new WeakMap();
      this.widths = new WeakMap();
      this.artworks = new Map();
      this.disposers = [];
      this.near = new IntersectionObserver(entries => {
        for (const entry of entries) this.cards.get(entry.target)?.(entry.isIntersecting);
      }, {rootMargin:'350px 0px'});
      this.resize = new ResizeObserver(entries => {
        for (const entry of entries) this.widths.get(entry.target)?.();
      });
      this.navigation = PFF.workNavigation.bind(this, (work, signal) => {
        const disposers = [];
        const {cards, widths, near, resize, workByCard} = this;
        const card = makeCard({cards, widths, near, resize, workByCard, disposers, signal}, work);
        signal.addEventListener('abort', () => { for (const dispose of disposers) dispose(); }, {once:true});
        return card;
      });
      this.toolStatus = el('span', 'pff-notice');
      this.toolStatus.setAttribute('role', 'status');
    }

    settingsButton() {
      const settings = button('', 'pff-tool pff-settings', event => {
        if (event.isTrusted) this.openPanel('openSettings');
      });
      settings.title = t('downloadSettings');
      settings.setAttribute('aria-label', t('downloadSettings'));
      settings.setAttribute('aria-haspopup', 'dialog');
      settings.append(PFF.actions.icon('settings'));
      return settings;
    }

    async openPanel(name) {
      this.toolStatus.textContent = '';
      PFF.authorPreview?.dismiss();
      PFF.nativeFollow?.dismiss();
      document.querySelector('.pff-app-dialog[open]')?.close();
      try {
        await PFF.upstream[name]();
        return {ok:true};
      } catch (error) {
        const message = error?.message || t('openWindowFailed');
        if (!this.signal.aborted) this.toolStatus.textContent = message;
        return {ok:false, error:message};
      }
    }

    dispose() {
      this.abort.abort();
      this.near.disconnect();
      this.resize.disconnect();
      for (const dispose of this.disposers) dispose();
      document.querySelector('dialog.pff-viewer[open]')?.close();
      this.shell.remove();
    }
  }

  PFF.timeline = {TimelineView, makeCard};
})();
