const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../vendor/pixiv-downloader/node_modules/typescript');

function load(file, dependencies = {}, globals = {}, development = false) {
  const location = path.join(__dirname, '../vendor/pixiv-downloader/src/lib', file);
  const source = fs.readFileSync(location,'utf8').replace('import.meta.env.DEV', String(development));
  const exports = {};
  const javascript = ts.transpileModule(source, {
    compilerOptions: {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText;
  vm.runInNewContext(javascript, {exports, Error, DOMException, Blob, URL, ...globals, require(name) {
    assert.ok(Object.hasOwn(dependencies,name),name);
    return dependencies[name];
  }});
  return exports;
}

test('cancellation is quiet while real errors retain their details', () => {
  const errors = load('error.ts');
  for (const development of [false,true]) {
    const printed = [];
    const console = Object.fromEntries(['error','warn','info'].map(level=>[level,(...args)=>printed.push([level,...args])]));
    const {logger} = load('logger.ts', {'./error':errors}, {console}, development);
    for (const error of [new errors.CancelError(),new DOMException('Canceled','AbortError')]) {
      logger.error(error);
      logger.warn('Download stopped',error);
    }
    assert.equal(printed.length,0);
    const failure = new Error('Disk is full');
    logger.error('Save failed',failure);
    assert.equal(printed.length,1);
    assert.deepEqual(printed[0],['error','[Pixiv Downloader]','Save failed',failure]);
  }
});

test('the save adapter propagates failure once without printing a second error', async () => {
  const errors = load('error.ts');
  const {gmDownload} = load('downloader/fileSaveAdapters/gmDownload.ts', {
    '$': {GM_download(options) {
      queueMicrotask(()=>options.onerror({name:'Error',error:'Disk is full'}));
      return {abort() {}};
    }},
    '@/lib/error':errors,
    '@/lib/i18n.svelte':{t:(_key,{path,error})=>'Could not save '+path+': '+error}
  });
  await assert.rejects(gmDownload(new Blob(['image']),'demo.jpg'), error => {
    assert.match(error.message,/demo.jpg.*Disk is full/);
    assert.equal(error.cause.message,'Disk is full');
    return true;
  });
});
