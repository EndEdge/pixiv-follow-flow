// One port represents one media operation. On Chrome 148+ the manifest opts in
// to structured-clone messaging; older Chrome transports bounded chunks.
(() => {
  const t = (...args) => globalThis.PFFI18n.t(...args);
  function connect(port, onRequest, onEvent = () => {}) {
    let sequence = 0;
    const pending = new Map();
    let closed = false;
    function send(packet) {
      if (closed) throw Error(t('downloadConnectionClosed'));
      port.postMessage(packet);
    }
    port.onDisconnect.addListener(() => {
      closed = true;
      let error;
      try {error = Error(chrome.runtime.lastError?.message || t('downloadConnectionClosed'));}
      catch (failure) {error = failure;}
      if (globalThis.PFFContext) error = PFFContext.normalizeError(error);
      for (const item of pending.values()) item.reject(error);
      pending.clear();
      onEvent('disconnect', error);
    });
    port.onMessage.addListener(async msg => {
      if (msg.event) { onEvent(msg.event, msg.value); return; }
      if (msg.reply) {
        const item = pending.get(msg.reply);
        if (!item) return;
        pending.delete(msg.reply);
        if (msg.error) item.reject(Object.assign(Error(msg.error), {name: msg.errorType || 'Error'}));
        else item.resolve(msg.value);
        return;
      }
      if (!msg.id) return;
      let answer;
      try { answer = {reply:msg.id, value:await onRequest(msg.op,msg.value)}; }
      catch (e) { answer = {reply:msg.id, error:e.message || String(e), errorType:e.name}; }
      if (!closed) { try {send(answer);} catch { /* Other end closed first. */ } }
    });
    return {
      event(event,value) {send({event,value});},
      call(op,value) {
        return new Promise((resolve,reject) => {
          const id = ++sequence;
          pending.set(id,{resolve,reject});
          try {send({id,op,value});} catch (e) {pending.delete(id);reject(e);}
        });
      }
    };
  }
  function receiver() {
    let parts = [], bytes = 0, blob;
    return {
      take() {
        if (!blob) throw Error(t('fileMissing'));
        const out = blob; blob = undefined;
        return out;
      },
      receive(op,value) {
        if (op === 'payload') {
          if (!(value instanceof Blob) || !value.size) throw Error(t('invalidMediaFile'));
          blob = value;
        } else if (op === 'chunk') {
          if (typeof value !== 'string' || value.length > 512 * 1024) throw Error(t('invalidMediaChunk'));
          const raw = atob(value);
          const chunk = new Uint8Array(raw.length);
          for (let i=0;i<raw.length;i++) chunk[i] = raw.charCodeAt(i);
          parts.push(chunk); bytes += chunk.byteLength;
        } else if (op === 'end') {
          if (!bytes || bytes !== value.size) throw Error(t('fileTransferIncomplete'));
          blob = new Blob(parts,{type:value.type});parts = [];bytes = 0;
        } else return false;
        return true;
      }
    };
  }
  async function sendBlob(io,blob,structured) {
    if (structured) {await io.call('payload',blob);return;}
    const step = 384 * 1024;
    for (let offset=0;offset<blob.size;offset+=step) {
      const slice = blob.slice(offset,offset+step);
      const bytes = new Uint8Array(await slice.arrayBuffer());
      let chars = '';
      for (let i=0;i<bytes.length;i+=8192)
        chars+=String.fromCharCode(...bytes.subarray(i,i+8192));
      await io.call('chunk',btoa(chars));
    }
    await io.call('end',{type:blob.type,size:blob.size});
  }
  globalThis.PFFMediaWire = {connect,receiver,sendBlob};
})();
