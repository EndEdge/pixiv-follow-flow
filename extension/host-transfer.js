'use strict';
const t = (...args) => globalThis.PFFI18n.t(...args);

const effect = 'https://source.pixiv.net/special/seasonal-effect-tag/pixiv-glow-2024/effect.png';
function mediaURL(value) {
  const url = new URL(value);
  if (url.href === effect) return url.href;
  if (url.origin !== 'https://i.pximg.net' || url.username || url.password ||
      !/^\/(?:img-original|img-zip-ugoira)\/img\//.test(url.pathname)) {
    throw Error(t('invalidMediaUrl'));
  }
  return url.href;
}

async function readMedia(request,signal,progress) {
  const url = mediaURL(request.url);
  const response = await fetch(url,{credentials:'omit', redirect:'error', signal});
  const meta = {status:response.status,statusText:response.statusText,finalUrl:response.url};
  if (!response.ok) return {meta};
  if (response.status === 206 || !response.body) throw Error(t('incompleteMediaResponse'));
  const type = (response.headers.get('Content-Type') || '').toLowerCase();
  if (type.includes('json') || type.startsWith('text/')) throw Error(t('mediaResponseMissing'));
  const total = Number(response.headers.get('Content-Length'));
  const reader = response.body.getReader();
  const parts = [];
  let loaded = 0, last = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      parts.push(value);loaded += value.byteLength;
      if (performance.now()-last >= 100) { last=performance.now();progress({loaded,total}); }
    }
  } finally { reader.releaseLock(); }
  if (!loaded || (total > 0 && !response.headers.has('Content-Encoding') && total !== loaded))
    throw Error(t('mediaSizeMismatch'));
  progress({loaded,total:total || loaded});
  return {meta,blob:new Blob(parts,{type})};
}

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'pff-host-transport' || port.sender?.id !== chrome.runtime.id || port.sender.tab) return;
  const token = crypto.randomUUID();
  const controller = new AbortController();
  const receiver = PFFMediaWire.receiver();
  let objectUrl, nativeSave = false;
  const tick = setInterval(() => {
    try {io.event('alive');} catch {clearInterval(tick);}
  },20000);
  function release() {
    clearInterval(tick);
    controller.abort();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
    if (nativeSave) chrome.runtime.sendMessage({type:'pffCancelSave',token}).catch(()=>{});
  }
  const io = PFFMediaWire.connect(port, async (op,value) => {
    await PFFI18n.ready;
    document.documentElement.lang = PFFI18n.locale;
    document.title = t('mediaTransferTitle');
    if (op === 'read') {
      const {meta,blob} = await readMedia(value,controller.signal,p => io.event('progress',p));
      if (blob) await PFFMediaWire.sendBlob(io,blob,value.structured === true);
      return meta;
    }
    if (receiver.receive(op,value)) return;
    if (op !== 'save') throw Error(t('unknownMediaRequest'));
    objectUrl = URL.createObjectURL(receiver.take());
    try {
      nativeSave = true;
      const result = await chrome.runtime.sendMessage({
        type:'pffNativeSave',token,url:objectUrl,filename:value.name,conflictAction:value.conflictAction
      });
      if (!result?.ok) {
        if (result?.errorType === 'AbortError') throw new DOMException(result.error, 'AbortError');
        throw Error(result?.error || t('chromeSaveFailed'));
      }
    } finally {
      nativeSave = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = undefined;
    }
  }, name => {if (name === 'disconnect') release();});
});
