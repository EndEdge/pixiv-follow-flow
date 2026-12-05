const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const extension = path.join(__dirname, '../extension');
const read = file => fs.readFileSync(path.join(extension, file), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const english = JSON.parse(read('_locales/en/messages.json'));
const chinese = JSON.parse(read('_locales/zh_CN/messages.json'));

test('Chrome manifests and content scripts reference existing localized messages', () => {
  assert.equal(manifest.default_locale, 'en');
  assert.equal(manifest.content_scripts[0].js[0], 'i18n.js');
  assert.deepEqual(Object.keys(chinese).sort(), Object.keys(english).sort());
  for (const [key, entry] of Object.entries(english)) {
    assert.ok(entry.message.trim(), key);
    assert.ok(chinese[key].message.trim(), key);
    assert.deepEqual(chinese[key].placeholders, entry.placeholders, key);
    for (const {message, placeholders = {}} of [entry, chinese[key]]) {
      const slots = Array.from(message.matchAll(/\$([a-z_]+)\$/gi), ([, slot]) => slot.toLowerCase());
      assert.deepEqual([...new Set(slots)].sort(), Object.keys(placeholders).sort(), key);
    }
  }
  for (const field of [manifest.name, manifest.description, manifest.action.default_title]) {
    assert.ok(english[/^__MSG_(.+)__$/.exec(field)?.[1]], field);
  }
  for (const name of fs.readdirSync(extension).filter(name => name.endsWith('.js') && name !== 'upstream.js')) {
    for (const [, key] of read(name).matchAll(/\bt\('(\w+)'/g)) assert.ok(english[key], name + ': ' + key);
  }
});

test('the UI uses the Chrome catalog locale and stringifies numeric substitutions', () => {
  for (const catalog of [english, chinese]) {
    let request;
    const context = {
      chrome: {i18n: {getMessage(key, substitutions) {
        request = [key, ...substitutions];
        return catalog[key].message;
      }}}
    };
    vm.runInNewContext(read('i18n.js'), context);
    assert.equal(context.PFFI18n.locale, catalog.formatLocale.message);
    context.PFFI18n.t('feedPosition', 2, 4, 42);
    assert.deepEqual(request, ['feedPosition', '2', '4', '42']);
  }
});

test('localized app names share one install identity and launch URL', () => {
  const files = ['app.webmanifest', 'app.en.webmanifest'];
  const apps = files.map(file => JSON.parse(read(file)));
  for (const file of files) assert.ok(manifest.web_accessible_resources[0].resources.includes(file));
  for (const property of ['id', 'start_url', 'scope', 'display', 'icons']) {
    assert.deepEqual(apps[0][property], apps[1][property]);
  }
  assert.equal(apps[0].name, chinese.appName.message);
  assert.equal(apps[1].name, english.appName.message);
});

test('offscreen messages load without chrome.i18n and retain substitutions', async () => {
  for (const [locale,catalog] of [['en',english],['zh-CN',chinese]]) {
    const requests = [];
    const context = {
      chrome: {runtime: {
        async sendMessage(message) {assert.equal(message.type,'pffUiLocale');return locale;},
        getURL(file) {requests.push(file);return file;}
      }},
      async fetch() {return {ok:true,json:async () => catalog};}
    };
    vm.runInNewContext(read('i18n.js'),context);
    await context.PFFI18n.ready;
    assert.equal(context.PFFI18n.locale,locale);
    assert.deepEqual(requests,['_locales/'+(locale==='en'?'en':'zh_CN')+'/messages.json']);
    assert.equal(context.PFFI18n.t('feedPosition',2,4,42),locale==='en'?'Page 2 · 4 of 42':'第 2 页 · 4 / 42 项');
  }
});
