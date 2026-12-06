(() => {
  'use strict';
  const {t} = globalThis.PFFI18n;
  const app = globalThis.PFF ||= {};
  const collapsedLines = 12;
  let captionNumber = 0;

  function safeHref(raw) {
    if (!raw || /[\u0000-\u001f\u007f]/u.test(raw)) return null;
    try {
      const url = new URL(raw, 'https://www.pixiv.net/');
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
      if (['www.pixiv.net', 'pixiv.net'].includes(url.hostname) && url.pathname === '/jump.php') {
        const target = url.searchParams.get('url') ?? decodeURIComponent(url.search.slice(1));
        if (!/^https?:\/\//i.test(target) || /[\u0000-\u001f\u007f]/u.test(target)) return null;
        const link = new URL(target);
        if (!['http:', 'https:'].includes(link.protocol) || link.username || link.password ||
            (['www.pixiv.net', 'pixiv.net'].includes(link.hostname) && link.pathname === '/jump.php')) return null;
        return link.href;
      }
      return url.href;
    } catch { return null; }
  }

  function artworkLink(href, text) {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = text;
    return a;
  }
  function externalLink(href, text) {
    const a = artworkLink(href, text);
    a.target = '_blank';
    a.rel = 'noopener noreferrer ugc';
    return a;
  }
  function addPlainText(parent, text) {
    let offset = 0;
    for (const found of text.matchAll(/https?:\/\/[^\s<>"'，。！？、（）《》]+/giu)) {
      let candidate = found[0].replace(/[.,;:!?]+$/u, '');
      while (candidate.endsWith(')') && candidate.split(')').length > candidate.split('(').length) {
        candidate = candidate.slice(0, -1);
      }
      const href = safeHref(candidate);
      if (!href) continue;
      parent.append(text.slice(offset, found.index), externalLink(href, candidate));
      offset = found.index + candidate.length;
    }
    parent.append(text.slice(offset));
  }

  // Parse in an inert template. Rebuild the displayed fragment using text and
  // validated anchors so embeds, handlers and author styles never reach the page.
  function richText(value) {
    const template = document.createElement('template');
    template.innerHTML = value;
    const out = document.createDocumentFragment();
    const omit = new Set(['SCRIPT','STYLE','TEMPLATE','IFRAME','OBJECT','EMBED','SVG','MATH','NOSCRIPT','VIDEO','AUDIO','IMG']);
    function walk(source, target) {
      for (const child of source.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) { addPlainText(target, child.data); continue; }
        if (child.nodeType !== Node.ELEMENT_NODE || omit.has(child.tagName.toUpperCase())) continue;
        if (child.tagName === 'BR') { target.append(document.createElement('br')); continue; }
        if (child.tagName === 'A') {
          const href = safeHref(child.getAttribute('href'));
          if (href) target.append(externalLink(href, child.textContent || href));
          else target.append(child.textContent);
          continue;
        }
        const block = ['P','DIV','LI','PRE','BLOCKQUOTE'].includes(child.tagName);
        if (block && target.lastChild && !target.textContent.endsWith('\n')) target.append('\n');
        walk(child, target);
        if (block) target.append('\n');
      }
    }
    walk(template.content, out);
    if (out.lastChild?.nodeType === Node.TEXT_NODE) out.lastChild.textContent = out.lastChild.textContent.trimEnd();
    return out;
  }
  function button(text, action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.addEventListener('click', action);
    return b;
  }

  // Keep complete links where possible. Measure the remaining text together
  // with the inline toggle so both fit on the final visible line.
  const graphemes = new Intl.Segmenter(undefined, {granularity:'grapheme'});
  function fitPreview(full, preview, fits) {
    const range = document.createRange();
    range.setStart(full, 0);
    function show(node, end) {
      range.setEnd(node, end);
      preview.replaceChildren(range.cloneContents());
    }
    function lastFit(node, length) {
      let low = 0, high = length;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        show(node, mid);
        if (fits()) low = mid;
        else high = mid - 1;
      }
      return low;
    }
    const count = lastFit(full, full.childNodes.length);
    const next = full.childNodes[count];
    // richText builds only text, anchors containing text, and line breaks.
    const leaf = next?.nodeType === Node.TEXT_NODE ? next : next?.firstChild;
    if (leaf?.nodeType === Node.TEXT_NODE) {
      const end = lastFit(leaf, leaf.length);
      const boundary = end === leaf.length ? end : graphemes.segment(leaf.data).containing(end)?.index;
      if (boundary > 0) { show(leaf, boundary); return; }
    }
    show(full, count);
  }

  function mount(work, signal, setStats, readCaption = () => app.api.caption(work.id, signal)) {
    const root = document.createElement('div');
    root.className = 'pff-caption';
    const heading = document.createElement('h3');
    heading.className = 'pff-title';
    const titleLink = artworkLink(work.kind === 'novel' ? app.routes.href('/novels/' + work.id) : '/artworks/' + work.id, work.title || t('viewArtwork'));
    heading.append(titleLink);
    const body = document.createElement('div');
    body.className = 'pff-caption-body';
    const full = document.createElement('span');
    full.className = 'pff-caption-full';
    full.id = 'pff-caption-' + (++captionNumber);
    const preview = document.createElement('span');
    preview.className = 'pff-caption-preview';
    const controls = document.createElement('div');
    controls.className = 'pff-caption-controls';
    const expand = button(t('expandCaption'), () => {
      expanded = !expanded;
      updateToggle();
    });
    expand.setAttribute('aria-controls', full.id);
    expand.className = 'pff-caption-expand';
    body.append(full, preview, expand);
    const automatic = document.createElement('span');
    automatic.className = 'pff-caption-translation-note';
    automatic.textContent = t('automaticTranslation');
    const translation = button(t('translate'), () => {
      translated = !translated;
      render();
    });
    const retry = button(t('retry'), () => { failed = false; load(); });
    retry.setAttribute('aria-label', t('retryCaption'));
    const retryHint = document.createElement('span');
    retryHint.setAttribute('role', 'status');
    retryHint.className = 'pff-caption-error';
    controls.append(retryHint, retry, automatic, translation);
    const tags = document.createElement('div');
    tags.className = 'pff-caption-tags';
    root.append(heading, body, controls, tags);
    let data, loading = false, failed = false, expanded = false, translated = false;
    let measuredWidth, measuredLineHeight, measuredTitleLines;
    retry.hidden = expand.hidden = automatic.hidden = translation.hidden = body.hidden = true;
    function updateToggle() {
      const label = expanded ? t('collapseCaption') : t('expandCaption');
      body.classList.toggle('pff-expanded', expanded);
      expand.setAttribute('aria-expanded', String(expanded));
      expand.setAttribute('aria-label', label);
      expand.textContent = expanded ? label : '… ' + label;
    }
    function measure() {
      if (!data || signal.aborted || body.hidden || !body.clientWidth || !root.closest('.pff-stream')) return;
      const lineHeight = parseFloat(getComputedStyle(body).lineHeight);
      const titleLineHeight = parseFloat(getComputedStyle(heading).lineHeight);
      const titleLines = Math.round(heading.getBoundingClientRect().height / titleLineHeight);
      if (measuredWidth === body.clientWidth && measuredLineHeight === lineHeight && measuredTitleLines === titleLines) return;
      measuredWidth = body.clientWidth;
      measuredLineHeight = lineHeight;
      measuredTitleLines = titleLines;
      const bodyLines = Math.max(0, collapsedLines - titleLines);
      const maxHeight = Math.round(lineHeight * bodyLines);
      const hadFocus = document.activeElement === expand;
      body.classList.remove('pff-foldable', 'pff-expanded');
      expand.hidden = true;
      const overflow = body.scrollHeight > maxHeight;
      body.classList.toggle('pff-foldable', overflow);
      if (!overflow) expanded = false;
      expand.hidden = !overflow;
      if (overflow) {
        body.style.setProperty('--pff-caption-body-lines', Math.max(1, bodyLines));
        expand.textContent = t('expandTruncatedCaption');
        if (bodyLines) fitPreview(full, preview, () => body.scrollHeight <= maxHeight + 1);
        else preview.replaceChildren();
      } else preview.replaceChildren();
      updateToggle();
      if (hadFocus && overflow) expand.focus({preventScroll:true});
    }
    function render() {
      const original = data.original;
      const alt = data.translated || {};
      const hasTitle = typeof alt.title === 'string' && alt.title.trim() && alt.title !== original.title;
      const hasDescription = typeof alt.description === 'string' && alt.description.trim() && alt.description !== original.description;
      const hasTranslation = Boolean(hasTitle || hasDescription);
      translated = translated && hasTranslation;
      titleLink.textContent = (translated && hasTitle ? alt.title : original.title) || work.title || t('viewArtwork');
      const fragment = richText((translated && hasDescription ? alt.description : original.description) || '');
      body.hidden = !fragment.textContent.trim();
      full.replaceChildren(fragment);
      measuredWidth = undefined;
      translation.hidden = !hasTranslation;
      automatic.hidden = !translated;
      translation.textContent = translated ? t('showOriginalText') : t('translate');
      translation.setAttribute('aria-pressed', String(translated));
      expand.hidden = true;
      tags.replaceChildren(...(data.tags || []).filter(t => t?.name).map(tag => {
        const link = artworkLink('/tags/' + encodeURIComponent(tag.name) + (work.kind === 'novel' ? '/novels' : '/artworks'), '#' + tag.name);
        if (tag.translation && tag.translation !== tag.name) {
          const meaning = document.createElement('span');
          meaning.className = 'pff-tag-meaning';
          meaning.textContent = ' ' + tag.translation;
          link.append(meaning);
        }
        return link;
      }));
      measure();
    }
    async function load() {
      if (data || loading || failed || signal.aborted) return;
      loading = true;
      retry.hidden = true;
      retryHint.textContent = '';
      try {
        const content = await readCaption();
        if (signal.aborted) return;
        data = content;
        setStats(content.stats);
        translated = Boolean(content.initialTranslated);
        render();
      } catch (error) {
        if (signal.aborted) return;
        data = null;
        failed = true;
        retryHint.textContent = t('captionFailed');
        retry.title = error?.message || t('retryCaption');
        retry.hidden = false;
      } finally { loading = false; }
    }
    return {element: root, load, measure};
  }
  app.caption = {mount, addPlainText, richText};
})();
