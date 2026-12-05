(() => {
  'use strict';
  const app = globalThis.PFF ||= {};
  const feedPath = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?bookmark_new_illust(_r18)?\.php\/?$/i;
  const artistPath = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?users\/(\d+)(?:\/(artworks|illustrations|manga))?\/?$/i;
  function artist(url) {
    const match = artistPath.exec(url.pathname);
    if (!match || [...url.searchParams.keys()].some(key => !['lang', 'pff-flow', 'pff-native'].includes(key))) return null;
    return {kind:'artist', id:match[1], flow:url.searchParams.get('pff-flow') === '1' && !url.searchParams.has('pff-native'),
      tab:match[2] && match[2] !== 'artworks' ? match[2] : 'all'};
  }
  function artistFlowHref(path) {
    const url = new URL(path, 'https://www.pixiv.net');
    url.searchParams.set('pff-flow', '1');
    return url.pathname + url.search + url.hash;
  }
  function feed(url) {
    return url.origin === 'https://www.pixiv.net' && feedPath.test(url.pathname) && !url.searchParams.has('pff-native');
  }
  function active(url) {
    return feed(url) || (url.origin === 'https://www.pixiv.net' && artist(url)?.flow === true);
  }
  app.routes = {feedPath, feed, artist, artistFlowHref, active};
})();
