import { t } from '@/lib/i18n.svelte';
import '../../../extension/host-wire.js';

interface Wire {
  call(op:string,value:unknown):Promise<any>;
}
interface Receiver { receive(op:string,value:unknown):boolean; take():Blob }
declare const PFFMediaWire: {
  receiver():Receiver;
  connect(port:unknown,request:(op:string,value:unknown)=>void,event:(name:string,value:any)=>void):Wire;
  sendBlob(wire:Wire,blob:Blob,structured:boolean):Promise<void>;
};
declare const chrome: {
  runtime:{connect(details:{name:string}):{disconnect():void};getManifest():{version:string}};
};
declare const PFFContext: {
  check():void;
  normalizeError(error:unknown):unknown;
};
export const unsafeWindow = window;
function runtimeVersion() {
  PFFContext.check();
  try {return chrome.runtime.getManifest().version;}
  catch (error) {throw PFFContext.normalizeError(error);}
}
export const GM_info = {scriptHandler:'Chrome extension',version:runtimeVersion(),downloadMode:'browser'};
// The extension toolbar and the feed's settings button invoke the same upstream modal.
export function GM_registerMenuCommand(_name:string,_handler:()=>void,_shortcut?:string) {}

type Callbacks = {
  onload?:(response:any)=>void;
  onerror?:(error:{status:number,error:string,name:string})=>void;
  ontimeout?:()=>void;
  onprogress?:(progress:{loaded:number,total:number})=>void;
};
function start(callbacks:Callbacks, timeout:number|undefined,
  work:(io:Wire,structured:boolean,receiver:Receiver)=>Promise<unknown>) {
  let stopped = false;
  const receiver = PFFMediaWire.receiver();
  PFFContext.check();
  let port:ReturnType<typeof chrome.runtime.connect>;
  try {port = chrome.runtime.connect({name:'pff-feed-transport'});}
  catch (error) {throw PFFContext.normalizeError(error);}
  let timer:ReturnType<typeof setTimeout>|undefined;
  function finish(action:()=>void) {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    try {action();} finally {try {port.disconnect();} catch { /* Already disconnected by extension reload. */ }}
  }
  function fail(reason:unknown) {
    reason = PFFContext.normalizeError(reason);
    finish(()=>callbacks.onerror?.({
      status:0,
      error:reason instanceof Error ? reason.message : String(reason),
      name:reason instanceof Error ? reason.name : 'Error'
    }));
  }
  const io = PFFMediaWire.connect(port,(op,value)=>{
    if (!receiver.receive(op,value)) throw Error(t('flow.unknownTransfer'));
  },(name,value)=>{
    if (name==='ready' && !stopped) {
      work(io,value instanceof Blob,receiver).then(result=>finish(()=>callbacks.onload?.(result)),fail);
    } else if(name==='progress') callbacks.onprogress?.(value);
    else if(name==='failure' || name==='disconnect')fail(value || Error(t('flow.downloadConnectionClosed')));
  });
  if (timeout && timeout>0) timer = setTimeout(()=>finish(()=>callbacks.ontimeout?.()),timeout);
  return {abort:()=>fail(new DOMException(t('flow.transferCanceled'),'AbortError'))};
}

export function GM_xmlhttpRequest(options:Callbacks & {
  url:string; method?:string; responseType?:string; headers?:Record<string,string>; timeout?:number
}) {
  return start(options, options.timeout, async (io,structured,receiver)=>{
    if ((options.method || 'GET') !== 'GET' || options.responseType !== 'blob')
      throw Error(t('flow.unsupportedMediaRequest'));
    const meta = await io.call('read',{url:options.url,structured});
    return {...meta,response:meta.status>=200 && meta.status<300 ? receiver.take() : new Blob()};
  });
}

export function GM_download(options:Callbacks & {url:string;name:string;conflictAction?:string;sourceBlob?:Blob}) {
  return start(options,undefined,async(io,structured)=>{
    // All remote sources were already fetched by the downloader. Only a local
    // object URL made by our upstream save adapter can enter this path.
    if (!(options.sourceBlob instanceof Blob) && !options.url.startsWith('blob:'+location.origin+'/'))
      throw Error(t('flow.localFileMissing'));
    const blob = options.sourceBlob || await (await fetch(options.url)).blob();
    await PFFMediaWire.sendBlob(io,blob,structured);
    await io.call('save',{name:options.name,conflictAction:options.conflictAction || 'uniquify'});
  });
}
