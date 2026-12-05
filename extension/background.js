'use strict';

importScripts('i18n.js', 'routes.js');
const {t} = globalThis.PFFI18n;
const hostURL = chrome.runtime.getURL('host-transfer.html');
function isFlowSender(sender) {
  try {
    const url = new URL(sender.url);
    return sender.id === chrome.runtime.id && sender.frameId === 0 && Number.isInteger(sender.tab?.id) &&
      globalThis.PFF.routes.active(url);
  } catch {return false;}
}

let mediaRule;
function ensureMediaRule() {
  if (!mediaRule) {
    const rule = {
      id:71,priority:1,
      action:{type:'modifyHeaders',requestHeaders:[{header:'Referer',operation:'set',value:'https://www.pixiv.net/'}]},
      condition:{initiatorDomains:[chrome.runtime.id],requestDomains:['i.pximg.net','source.pixiv.net'],
        requestMethods:['get'],resourceTypes:['xmlhttprequest']}
    };
    mediaRule = chrome.declarativeNetRequest.updateSessionRules({removeRuleIds:[71],addRules:[rule]})
      .catch(error=>{mediaRule=undefined;throw error;});
  }
  return mediaRule;
}
let setup;
function host() {
  if (setup) return setup;
  setup = (async () => {
    await ensureMediaRule();
    const found = await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'],documentUrls:[hostURL]});
    if (!found.length) await chrome.offscreen.createDocument({url:'host-transfer.html',reasons:['BLOBS'],
      justification:t('offscreenReason')});
  })().finally(()=>{setup=undefined;});
  return setup;
}

// Runtime ports are isolated from page scripts. Only supported top-level Pixiv pages
// can allocate a media job. Each port owns its transfer and its cancellation.
chrome.runtime.onConnect.addListener(client => {
  if (client.name !== 'pff-feed-transport') return;
  if (!isFlowSender(client.sender)) {client.disconnect();return;}
  let cancelled = false, remote;
  client.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;cancelled = true;remote?.disconnect();
  });
  host().then(()=>{
    if (cancelled) return;
    remote = chrome.runtime.connect({name:'pff-host-transport'});
    remote.onDisconnect.addListener(()=>{
      const message=chrome.runtime.lastError?.message;
      if (!cancelled) {
        if(message)client.postMessage({event:'failure',value:message});
        client.disconnect();
      }
    });
    client.onMessage.addListener(msg=>remote.postMessage(msg));
    remote.onMessage.addListener(msg=>{if (!cancelled)client.postMessage(msg);});
    // A zero-byte Blob arrives as {} under the JSON transport before Chrome 148.
    client.postMessage({event:'ready',value:new Blob()});
  }).catch(error=>{
    if (!cancelled) {client.postMessage({event:'failure',value:error.message});client.disconnect();}
  });
});

const transfers = new Map();
const suggestedPaths = new Map();
// Chrome's initial DownloadItem.filename can be derived from the Blob URL.
// Supply the same template at the point where Chrome selects the actual path.
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  const planned = suggestedPaths.get(item.url);
  if (planned && (!item.byExtensionId || item.byExtensionId === chrome.runtime.id)) suggest(planned);
  else suggest();
});
function safeName(name) {
  return typeof name === 'string' && name.length < 4096 &&
    !name.includes('\\') && !/[\u0000-\u001f<>:"|?*]/.test(name) &&
    !name.split('/').some(part=>!part || part==='.' || part==='..' || /[ .]$/.test(part)) &&
    /\.(?:jpe?g|png|gif|apng|bmp|webp|avif|webm|mp4|zip)$/i.test(name);
}
function interruption(reason) {
  if (reason === 'USER_CANCELED') return new DOMException(t('saveCanceled'), 'AbortError');
  const messages = {
    FILE_ACCESS_DENIED:t('downloadDirectoryDenied'),
    FILE_NO_SPACE:t('downloadDirectoryFull'),
    FILE_NAME_TOO_LONG:t('downloadPathTooLong'),
    FILE_BLOCKED:t('downloadBlocked'),
    FILE_FAILED:t('cannotWriteFile')
  };
  return new Error(reason ? (messages[reason] || t('chromeInterrupted')) + '（' + reason + '）' : t('chromeInterruptedSentence'));
}
function finished(id) {
  return new Promise((resolve,reject)=>{
    function stop(state,error) {
      if (state!=='complete' && state!=='interrupted') return;
      chrome.downloads.onChanged.removeListener(changed);
      if(state==='complete')resolve();else reject(interruption(error));
    }
    function inspect() {
      chrome.downloads.search({id}).then(([item])=>item ? stop(item.state,item.error) : stop('interrupted',t('chromeDownloadMissing')),
        error=>stop('interrupted',error.message));
    }
    function changed(delta) {
      if (delta.id!==id) return;
      if (delta.state?.current==='interrupted' && !delta.error?.current) inspect();
      else stop(delta.state?.current,delta.error?.current);
    }
    chrome.downloads.onChanged.addListener(changed);
    inspect();
  });
}
async function nativeSave(msg) {
  if (!safeName(msg.filename)) throw Error(t('invalidDownloadPath'));
  if (typeof msg.url!=='string' || !msg.url.startsWith('blob:'+chrome.runtime.getURL('')) ||
      !['uniquify','prompt','overwrite'].includes(msg.conflictAction || 'uniquify') || transfers.has(msg.token))
    throw Error(t('invalidSaveRequest'));
  const state={cancelled:false,id:null};transfers.set(msg.token,state);
  const path={filename:msg.filename,conflictAction:msg.conflictAction || 'uniquify'};
  suggestedPaths.set(msg.url,path);
  try {
    state.id=await chrome.downloads.download({url:msg.url,...path});
    if(state.cancelled)await chrome.downloads.cancel(state.id);
    await finished(state.id);
    return {ok:true};
  } finally {
    suggestedPaths.delete(msg.url);
    transfers.delete(msg.token);
  }
}

let legacyDb;
function oldHistory() {
  if (!legacyDb) legacyDb = (async()=>{
    const databases = await indexedDB.databases();
    if (!databases.some(d=>d.name==='pff-saved-media')) return null;
    return await new Promise((resolve,reject)=>{
      const req=indexedDB.open('pff-saved-media');
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
  })().catch(e=>{legacyDb=undefined;throw e;});
  return legacyDb;
}
async function legacyHistory(id) {
  if ((await chrome.storage.local.get('pffIgnoreLegacyHistory')).pffIgnoreLegacyHistory === true)
    return {zip:false,pages:[]};
  const db=await oldHistory();
  if(!db || !db.objectStoreNames.contains('completed'))return {zip:false,pages:[]};
  const prefix=id+':';
  return await new Promise((resolve,reject)=>{
    const store=db.transaction('completed').objectStore('completed');
    const req=store.getAllKeys(IDBKeyRange.bound(prefix,prefix+'\uffff'));
    req.onsuccess=()=>resolve({zip:req.result.includes(prefix+'zip'),
      pages:req.result.filter(k=>typeof k==='string' && /^p\d+$/.test(k.slice(prefix.length)))
        .map(k=>Number(k.slice(prefix.length+1))).sort((a,b)=>a-b)});
    req.onerror=()=>reject(req.error);
  });
}
async function openNativePage(rawUrl, sourceTab) {
  const url = new URL(rawUrl);
  if (url.origin !== 'https://www.pixiv.net' || url.username || url.password) throw Error(t('onlyOpenPixiv'));
  const browsers = (await chrome.windows.getAll({windowTypes:['normal']}))
    .filter(window => window.incognito === sourceTab.incognito);
  const browser = browsers.find(window => window.focused) || browsers.find(window => window.id === sourceTab.windowId) || browsers[0];
  if (browser) {
    await chrome.tabs.create({windowId:browser.id, url:url.href, active:true});
    await chrome.windows.update(browser.id, {focused:true}).catch(() => {});
  } else {
    await chrome.windows.create({url:url.href, type:'normal', incognito:sourceTab.incognito, focused:true});
  }
}

chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
  if(sender.id!==chrome.runtime.id || !msg) return;
  if(msg.type==='pffLegacyHistory' && isFlowSender(sender) && /^\d+$/.test(String(msg.id))) {
    legacyHistory(String(msg.id)).then(respond,()=>respond({zip:false,pages:[]}));return true;
  }
  if (msg.type==='pffForgetLegacyHistory' && isFlowSender(sender)) {
    chrome.storage.local.set({pffIgnoreLegacyHistory:true}).then(()=>respond({ok:true}),error=>respond({ok:false,error:error.message}));
    return true;
  }
  if (msg.type==='pffOpenNative' && isFlowSender(sender)) {
    openNativePage(msg.url, sender.tab).then(() => respond({ok:true}), error => respond({ok:false,error:error.message}));
    return true;
  }
  if(sender.url!==hostURL || sender.tab)return;
  if(msg.type==='pffUiLocale') {respond(t('formatLocale'));return;}
  if(msg.type==='pffNativeSave') {
    nativeSave(msg).then(respond,e=>respond({ok:false,error:e.message,errorType:e.name}));return true;
  }
  if(msg.type==='pffCancelSave') {
    const task=transfers.get(msg.token);
    if (task) {task.cancelled=true;if(task.id!==null)chrome.downloads.cancel(task.id).catch(()=>{});}
  }
});
chrome.action.onClicked.addListener(tab=>{
  if(tab.id!=null)chrome.tabs.sendMessage(tab.id,{type:'pffOpenSettings'}).catch(()=>{});
});
