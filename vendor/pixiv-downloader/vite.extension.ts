import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import svg from '@poppanator/sveltekit-svg';
import ts from 'typescript';
import { version } from './package.json';

const require = createRequire(import.meta.url);
const root = import.meta.dirname;

function gifNotices(directory: string) {
  const read = (file: string) => fs.readFileSync(path.join(directory, file), 'utf8');
  const license = read('README.md').split(/^## License\s*$/m)[1]?.trim();
  const neuquant = read('src/TypedNeuQuant.js').match(/^\/\*[\s\S]*?\*\//)?.[0];
  const lzw = read('src/LZWEncoder.js').match(/^\/\*[\s\S]*?\*\//)?.[0];
  if (!license || !neuquant || !lzw) throw Error('Missing gif.js license or worker notices');
  return {license, worker: [neuquant, lzw].join('\n\n')};
}

// Use local, pinned npm/wasm sources for the resources the userscript gets from CDNs.
function workerSource(): Plugin {
  return {
    name: 'pff-worker-sources',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source.endsWith('?rawjs') && importer) {
        return path.resolve(path.dirname(importer), source.slice(0, -6) + '.ts') + '?rawjs';
      }
    },
    load(id) {
      if (/[/\\]gif\.js[/\\]dist[/\\]gif\.worker\.js\?raw$/.test(id)) {
        const file = id.slice(0, -4);
        const notices = gifNotices(path.dirname(path.dirname(file)));
        return 'export default ' + JSON.stringify(notices.worker + '\n' + fs.readFileSync(file, 'utf8'));
      }
      if (/[/\\]upng-js[/\\]UPNG\.js\?raw$/.test(id)) {
        const source = fs.readFileSync(id.slice(0, -4), 'utf8');
        // UPNG 2.1.0 seeds its palette PCA with the same vector for every
        // cluster. Equal channel sums can place that vector in the null space
        // even when distinct colors remain. Restart only those degenerate
        // clusters along their highest-variance channel.
        const seed = 'var b = [0.5,0.5,0.5,0.5], mi = 0, tmi = 0;';
        if (!source.includes(seed)) throw Error('Review APNG quantizer compatibility with this UPNG version');
        const corrected = source.replace(seed, seed + [
          'var axis=0; for(var ch=1; ch<4; ch++) if(A[ch*5]>A[axis*5]) axis=ch;',
          'var probe=M.multVec(A,b), floor=A[axis*5]*1e-8;',
          'if(A[axis*5]>0 && M.dot(probe,probe)<floor*floor) { b=[0,0,0,0]; b[axis]=1; }'
        ].join('\n'));
        return 'export default ' + JSON.stringify(corrected);
      }
      if (!id.endsWith('?rawjs')) return;
      const js = ts.transpileModule(fs.readFileSync(id.slice(0,-6), 'utf8'), {
        compilerOptions: {target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext}
      }).outputText.replace(/^export \{\};?\s*$/gm, '');
      return 'export default ' + JSON.stringify(js);
    }
  };
}

function extensionAssets(): Plugin {
  return {
    name: 'pff-packaged-assets',
    enforce: 'post',
    generateBundle(_, bundle) {
      const script = bundle['upstream.js'];
      if (!script || script.type !== 'chunk') throw Error('Missing Pixiv content bundle');
      const styles = Object.values(bundle).filter(asset => asset.type === 'asset' && asset.fileName.endsWith('.css'));
      if (!styles.length) throw Error('Missing settings stylesheet');
      const css = styles.map(asset => String(asset.source)).join('\n');
      for (const asset of styles) delete bundle[asset.fileName];
      const setup = 'const sheet=new CSSStyleSheet();sheet.replaceSync(' +
        JSON.stringify(css) + ');globalThis._pdlShadowStyle=sheet;\n' + script.code;
      script.code = '(()=>{const app=globalThis.PFF??={};function load(){delete app.upstream;try{\n' +
        setup + '\nreturn app.upstream;}catch(error){install();throw error;}}' +
        'function install(){Object.defineProperty(app,"upstream",{get:load,configurable:true});}install();})();';

      const packages = new Set<string>();
      for (const id of [...Object.keys(script.modules), require.resolve('gif.js'), require.resolve('pako'), require.resolve('upng-js')]) {
        const name = id.replaceAll('\\','/').match(/\/node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1];
        if (name && !name.startsWith('.')) packages.add(name);
      }
      const notices = ['Pixiv-Downloader ' + version + '\nhttps://github.com/drunkg00se/Pixiv-Downloader\n' +
        fs.readFileSync(path.join(root, 'LICENSE'), 'utf8'),
        'libwebp (bundled WebAssembly encoder)\n' + fs.readFileSync(path.join(root, 'src/lib/converter/wasm/libwebp-LICENSE.txt'), 'utf8')];
      for (const name of Array.from(packages).sort()) {
        const dir = path.join(root, 'node_modules', name);
        if (!fs.existsSync(path.join(dir,'package.json'))) continue;
        const pkg = JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'));
        const files = fs.readdirSync(dir).filter(f => /^(licen[cs]e|copyright|notice|copying)([.-].*)?$/i.test(f) && fs.statSync(path.join(dir,f)).isFile());
        const body = files.map(f => fs.readFileSync(path.join(dir, f), 'utf8'));
        if (name === 'gif.js') {
          const {license, worker} = gifNotices(dir);
          body.push(license, worker);
        }
        if (!body.some(text => text.trim())) throw Error('Missing license text for bundled package ' + name);
        notices.push(name + ' ' + pkg.version + '\n' + (pkg.license || '') + '\n' + body.join('\n\n'));
      }
      this.emitFile({type:'asset',fileName:'THIRD-PARTY-NOTICES.txt',source:notices.join('\n\n--------------------\n\n')});
    }
  };
}

export default defineConfig({
  esbuild:{charset:'ascii'},
  define: {__VERSION__: JSON.stringify(version), 'process.env.NODE_ENV': JSON.stringify('production')},
  resolve: {alias: [
    {find: /^\$$/, replacement: path.join(root,'src/extension-gm.ts')},
    {find: /^@\//, replacement: path.join(root,'src') + '/'}
  ]},
  plugins: [svelte(), svg({svgoOptions:false}), workerSource(), extensionAssets()],
  build: {
    target:'chrome116', outDir:path.resolve(root,'../../extension'), emptyOutDir:false,
    cssCodeSplit:false, reportCompressedSize:false,
    lib:{entry:path.join(root,'src/extension-build.ts'), formats:['iife'], name:'PixivFollowDownloader',fileName:()=> 'upstream.js'},
    rollupOptions:{output:{inlineDynamicImports:true}}
  }
});
