const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../vendor/pixiv-downloader/node_modules/typescript');

function downloader(outcomes) {
  const warnings = [], errors = [], saves = [];
  let requests = 0;
  class TimoutError extends Error {}
  const dependencies = {
    '$': {GM_xmlhttpRequest(options) {
      const result = outcomes[requests++];
      queueMicrotask(() => {
        if (result === 'timeout') options.ontimeout();
        else if (typeof result === 'object') options.onerror(result);
        else options.onload({status:200,response:new Blob(['image'])});
      });
      return {abort() {}};
    }},
    '@/lib/logger': {logger: {
      info() {}, warn(...args) {warnings.push(args);}, error(...args) {errors.push(args);}
    }},
    '@/lib/error': {TimoutError, RequestError:Error, isDownloadCanceled:() => false},
    './fileSaveAdapters': {fileSaveAdapters: {getAdapter:() => async (_blob, file) => saves.push(file)}},
    './fileSaveAdapters/fileSystemAccess': {},
    'p-queue': {default: class {add(task, options) {return task(options);}}}
  };
  const file = path.join(__dirname, '../vendor/pixiv-downloader/src/lib/downloader/index.ts');
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, {exports, Blob, require(name) {
    assert.ok(Object.hasOwn(dependencies,name),name);
    return dependencies[name];
  }});
  return {instance:exports.downloader,warnings,errors,saves,requests:() => requests,TimoutError};
}

test('a timed-out download retries and saves without emitting an error log', async () => {
  const run = downloader(['timeout','success']);
  await run.instance.download({src:'https://example.invalid/image.jpg',taskId:'demo',path:'demo.jpg'});
  assert.equal(run.requests(),2);
  assert.equal(run.warnings.length,1);
  assert.equal(run.errors.length,0);
  assert.deepEqual(run.saves,['demo.jpg']);
});

test('transport failures retain the original connection error for the caller', async () => {
  const run = downloader([{status:0,name:'Error',error:'Could not establish connection.'}]);
  await assert.rejects(run.instance.download({
    src:'https://example.invalid/image.jpg',taskId:'demo',path:'demo.jpg'
  }),error=>error.message==='Could not establish connection.');
  assert.equal(run.requests(),1);
});

test('exhausted timeout retries still reject and notify the caller', async () => {
  const run = downloader(Array(4).fill('timeout'));
  const failures = [];
  await assert.rejects(run.instance.download({
    src:'https://example.invalid/image.jpg',taskId:'demo',path:'demo.jpg',
    onError(error) {failures.push(error);}
  }),run.TimoutError);
  assert.equal(run.requests(),4);
  assert.equal(run.warnings.length,3);
  assert.equal(failures.length,1);
  assert.equal(run.saves.length,0);
});
