(() => {
  'use strict';
  const {t, locale} = globalThis.PFFI18n;
  const app = globalThis.PFF ||= {};
  let replyListId = 0;

  // These are Pixiv's literal comment tokens and static image identifiers.
  const emoji = Object.freeze({
    normal:[101,t('emojiCalm')], surprise:[102,t('emojiSurprised')], serious:[103,t('emojiFocused')], heaven:[104,t('emojiEnchanted')],
    happy:[105,t('emojiHappy')], excited:[106,t('emojiExcited')], sing:[107,t('emojiSinging')], cry:[108,t('emojiCrying')],
    normal2:[201,t('emojiCalm')], shame2:[202,t('emojiShy')], love2:[203,t('emojiLike')], interesting2:[204,t('emojiInterested')],
    blush2:[205,t('emojiBlushing')], fire2:[206,t('emojiFiredUp')], angry2:[207,t('emojiAngry')], shine2:[208,t('emojiSparkle')], panic2:[209,t('emojiFlustered')],
    normal3:[301,t('emojiCalm')], satisfaction3:[302,t('emojiContent')], surprise3:[303,t('emojiSurprised')], smile3:[304,t('emojiSmiling')],
    shock3:[305,t('emojiShocked')], gaze3:[306,t('emojiStaring')], wink3:[307,t('emojiWinking')], happy3:[308,t('emojiHappy')],
    excited3:[309,t('emojiExcited')], love3:[310,t('emojiLike')], normal4:[401,t('emojiCalm')], surprise4:[402,t('emojiSurprised')],
    serious4:[403,t('emojiFocused')], love4:[404,t('emojiLike')], shine4:[405,t('emojiSparkle')], sweat4:[406,t('emojiSweating')],
    shame4:[407,t('emojiShy')], sleep4:[408,t('emojiSleeping')], heart:[501,t('emojiHeart')], teardrop:[502,t('emojiTears')], star:[503,t('emojiStar')]
  });

  function commentImage(className, src, label, fallbackText, alternateSrc) {
    const image = el('img', className);
    image.loading = 'lazy';
    image.decoding = 'async';
    image.referrerPolicy = 'origin';
    image.alt = label;
    image.addEventListener('error', () => {
      if (alternateSrc && image.src !== alternateSrc) image.src = alternateSrc;
      else image.replaceWith(document.createTextNode(fallbackText));
    });
    image.src = src;
    return image;
  }

  function commentText(text) {
    const body = el('p', 'pff-thread-text');
    let start = 0;
    for (const match of text.matchAll(/\(([a-z]+\d*)\)/g)) {
      if (!Object.hasOwn(emoji, match[1])) continue;
      const [id, name] = emoji[match[1]];
      body.append(text.slice(start, match.index), commentImage('pff-thread-emoji',
        'https://s.pximg.net/common/images/emoji/' + id + '.png', name, match[0]));
      start = match.index + match[0].length;
    }
    body.append(text.slice(start));
    return body;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function button(label, action) {
    const control = el('button', 'pff-thread-linkbtn', label);
    control.type = 'button';
    control.addEventListener('click', action);
    return control;
  }

  function status() {
    const text = el('p', 'pff-thread-status');
    text.setAttribute('role', 'status');
    return text;
  }

  function section(key, title) {
    const node = el('section', 'pff-thread-section ' + key);
    node.setAttribute('aria-label', title);
    node.append(el('h3', '', title));
    return node;
  }

  function mount(container, work, signal, {openWork}) {
    const root = el('div', 'pff-thread-content');
    const waiting = new Map();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const start = waiting.get(entry.target);
        waiting.delete(entry.target);
        observer.unobserve(entry.target);
        if (!signal.aborted) start?.();
      }
    }, {rootMargin:'160px 0px'});
    function whenNear(node, start) {
      waiting.set(node, start);
      observer.observe(node);
    }
    function dispose() {
      observer.disconnect();
      waiting.clear();
      root.remove();
    }
    if (signal.aborted) { dispose(); return; }
    signal.addEventListener('abort', dispose, {once:true});

    function workLink(target, text, className) {
      const id = typeof target === 'object' ? target.id : target;
      const link = el('a', className, text);
      link.href = '/artworks/' + encodeURIComponent(id);
      link.addEventListener('click', event => {
        if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openWork(target, link);
      });
      return link;
    }

    function gallery(block, fetchPage, {artists = false, fallback = []} = {}) {
      const tiles = el('div', 'pff-thread-gallery');
      const seen = new Set([String(work.id)]);
      const notice = status();
      const more = button(t('showMore'), load);
      more.hidden = true;
      block.append(tiles, notice, more);
      let next, busy = false, showingFallback = false;
      function append(works) {
        const cards = document.createDocumentFragment();
        for (const item of works) {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
          const title = item.title || t('viewArtwork');
          const tile = workLink(item, '', 'pff-thread-tile');
          tile.title = title;
          const cover = el('span', 'pff-thread-cover');
          const img = el('img');
          img.alt = '';
          img.loading = 'lazy';
          img.decoding = 'async';
          img.src = item.preview;
          cover.append(img);
          if (item.count > 1 || item.type === 2) {
            cover.append(el('span', 'pff-thread-badge', item.type === 2 ? t('animation') : t('pageCount', item.count)));
          }
          tile.append(cover, el('span', 'pff-thread-tile-title', title));
          if (artists && item.artist) tile.append(el('span', 'pff-thread-tile-artist', item.artist));
          cards.append(tile);
        }
        tiles.append(cards);
      }
      async function load() {
        if (busy || signal.aborted) return;
        busy = true;
        more.disabled = true;
        block.setAttribute('aria-busy', 'true');
        notice.textContent = t('loadingWorks');
        try {
          const page = await fetchPage(next, signal);
          if (signal.aborted) return;
          if (showingFallback) {
            tiles.replaceChildren();
            seen.clear();
            seen.add(String(work.id));
            showingFallback = false;
          }
          append(page.works);
          next = page.next;
          more.hidden = !next.length;
          more.textContent = t('showMore');
          notice.textContent = next.length && !tiles.childElementCount ? t('noWorksInBatch') : '';
          if (!next.length && !tiles.childElementCount) block.remove();
        } catch (error) {
          if (signal.aborted) return;
          if (!tiles.childElementCount && fallback.length) {
            append(fallback.slice(0, 18));
            showingFallback = true;
          }
          notice.textContent = error?.message || t('galleryFailed');
          more.textContent = t('retry');
          more.hidden = false;
        } finally {
          busy = false;
          more.disabled = false;
          block.removeAttribute('aria-busy');
        }
      }
      whenNear(block, load);
    }

    function commentRow(item, nested) {
      const row = el('li', 'pff-thread-comment');
      const artistHref = item.userId && app.routes.artistFlowHref('/users/' + encodeURIComponent(item.userId));
      if (item.avatar) {
        const avatar = el('img', 'pff-thread-avatar');
        avatar.loading = 'lazy';
        avatar.alt = '';
        avatar.src = item.avatar;
        if (artistHref) {
          const profile = el('a', 'pff-thread-avatar-link');
          profile.href = artistHref;
          profile.setAttribute('aria-label', t('profileHomeOf', item.name || t('pixivUser')));
          profile.append(avatar);
          row.append(profile);
        } else row.append(avatar);
      }
      const message = el('div', 'pff-thread-message');
      const byline = el('div', 'pff-thread-byline');
      const name = el(item.userId ? 'a' : 'span', 'pff-thread-who', item.name || t('pixivUser'));
      if (artistHref) name.href = artistHref;
      byline.append(name);
      if (item.date) {
        const date = el('time', 'pff-thread-date');
        const parsed = new Date(item.date);
        if (Number.isFinite(parsed.getTime())) {
          date.dateTime = parsed.toISOString();
          date.textContent = parsed.toLocaleDateString(locale);
          date.title = parsed.toLocaleString(locale);
        } else date.textContent = item.date;
        byline.append(date);
      }
      message.append(byline);
      if (item.text) message.append(commentText(item.text));
      if (item.stamp) {
        message.append(commentImage('pff-thread-stamp', item.stamp, t('pixivSticker'), t('stickerPlaceholder'), item.stampFallback));
      }
      if (!nested && item.hasReplies) {
        const replies = el('div', 'pff-thread-replies');
        replies.hidden = true;
        replies.id = 'pff-thread-replies-' + ++replyListId;
        let loadReplies;
        const toggle = button(t('showReplies'), () => {
          replies.hidden = !replies.hidden;
          toggle.setAttribute('aria-expanded', String(!replies.hidden));
          toggle.textContent = replies.hidden ? t('showReplies') : t('hideReplies');
          if (!replies.hidden && !loadReplies) {
            loadReplies = commentList(replies, item.id);
            loadReplies();
          }
        });
        toggle.setAttribute('aria-controls', replies.id);
        toggle.setAttribute('aria-expanded', 'false');
        message.append(toggle, replies);
      }
      row.append(message);
      return row;
    }

    function commentList(block, parentId) {
      const nested = parentId != null;
      const list = el('ul', 'pff-thread-list');
      const notice = status();
      const moreLabel = nested ? t('moreReplies') : t('moreComments');
      const more = button(moreLabel, load);
      more.hidden = true;
      block.append(list, notice, more);
      let offset = 0, busy = false, ended = false;
      const seen = new Set();
      async function load() {
        if (busy || ended || signal.aborted) return;
        busy = true;
        more.disabled = true;
        list.setAttribute('aria-busy', 'true');
        notice.textContent = nested ? t('loadingReplies') : t('loadingComments');
        try {
          const page = await app.api.comments(work.id, {parentId, offset, signal});
          if (signal.aborted) return;
          const rows = document.createDocumentFragment();
          for (const item of page.items) {
            const key = String(item.id);
            if (seen.has(key)) continue;
            seen.add(key);
            rows.append(commentRow(item, nested));
          }
          list.append(rows);
          ended = !page.hasNext || page.nextOffset == null || page.nextOffset === offset;
          offset = page.nextOffset;
          more.textContent = moreLabel;
          more.hidden = ended;
          notice.textContent = !seen.size && ended ? (nested ? t('noReplies') : t('noComments')) : '';
        } catch (error) {
          if (signal.aborted) return;
          notice.textContent = error?.message || (nested ? t('repliesFailed') : t('commentsFailed'));
          more.textContent = nested ? t('retryReplies') : t('retryComments');
          more.hidden = false;
        } finally {
          busy = false;
          more.disabled = false;
          list.removeAttribute('aria-busy');
        }
      }
      return load;
    }

    function loadSection(block, loading, fallback, load) {
      const notice = status();
      const retry = button(t('retry'), run);
      retry.hidden = true;
      block.append(notice, retry);
      async function run() {
        if (signal.aborted) return;
        notice.textContent = loading;
        retry.hidden = true;
        try {
          await load();
          if (signal.aborted) return;
          notice.remove();
          retry.remove();
        } catch (error) {
          if (signal.aborted) return;
          notice.textContent = error?.message || fallback;
          retry.hidden = false;
        }
      }
      return run;
    }

    const extras = el('div', 'pff-thread-extras');
    const related = section('pff-thread-related', t('relatedWorks'));
    root.append(extras, related);
    container.append(root);
    const loadExtras = loadSection(extras, t('loadingArtworkDetails'), t('artworkDetailsFailed'), async () => {
      const data = await app.api.workExtras(work.id, signal);
      if (signal.aborted) return;
      if (data.series) {
        const series = section('pff-thread-series', data.series.title || t('artworkSeries'));
        if (data.series.order > 0) series.append(el('span', 'pff-thread-series-order', t('seriesPart', data.series.order)));
        const nav = el('div', 'pff-thread-series-nav');
        if (data.series.prev) nav.append(workLink(data.series.prev, t('previousWork')));
        if (data.series.next) nav.append(workLink(data.series.next, t('nextWork')));
        if (nav.childElementCount) series.append(nav);
        extras.append(series);
      }
      const comments = section('pff-thread-comments', t('comments'));
      extras.append(comments);
      if (data.commentOff || data.commentCount === 0) {
        comments.append(el('p', 'pff-thread-status', data.commentOff ? t('commentsOff') : t('noComments')));
      } else {
        if (Number.isSafeInteger(data.commentCount) && data.commentCount > 0) {
          comments.firstElementChild.append(' ', el('span', 'pff-thread-count', String(data.commentCount)));
        }
        whenNear(comments, commentList(comments));
      }
      const others = section('pff-thread-author-works', t('moreByArtist'));
      const home = el('a', 'pff-thread-artist-home', t('artistHome'));
      home.href = app.routes.artistFlowHref('/users/' + encodeURIComponent(work.userId));
      others.firstElementChild.append(home);
      extras.append(others);
      gallery(others, data.authorPage, {fallback:data.authorWorks});
    });
    loadExtras();
    gallery(related, (next, signal) => app.api.related(work.id, signal, next), {artists:true});
  }

  app.thread = {mount};
})();
