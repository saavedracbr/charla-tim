// Genera versiones de un solo archivo .html (presentación y kit) que abren con doble clic,
// sin servidor ni internet: JS, CSS, fuentes e imágenes de la demo quedan incrustados.
// Uso: npm run build:standalone  →  standalone/charla-tim-presentacion.html y standalone/charla-tim-kit.html
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { readFile, writeFile, mkdir, rm, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const tmp = path.join(root, 'node_modules', '.standalone-tmp');
const outDir = path.join(root, 'standalone');

const pages = [
  { name: 'main', input: 'index.html', html: 'index.html', out: 'charla-tim-presentacion.html' },
  { name: 'kit', input: 'kit/index.html', html: 'kit/index.html', out: 'charla-tim-kit.html' },
];

// Capturas de public/demo como data URIs, para reemplazar las rutas 'demo/xxx.jpg' del bundle.
const demoDir = path.join(root, 'public', 'demo');
const demoImages = {};
for (const f of await readdir(demoDir)) {
  const buf = await readFile(path.join(demoDir, f));
  const mime = f.endsWith('.png') ? 'image/png' : 'image/jpeg';
  demoImages[`demo/${f}`] = `data:${mime};base64,${buf.toString('base64')}`;
}

const escapeScript = (s) => s.replace(/<\/script/gi, '<\\/script');

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

for (const p of pages) {
  const dir = path.join(tmp, p.name);
  await build({
    root,
    configFile: false,
    base: './',
    plugins: [react()],
    logLevel: 'warn',
    publicDir: false,
    build: {
      outDir: dir,
      emptyOutDir: true,
      assetsInlineLimit: () => true,
      cssCodeSplit: false,
      modulePreload: false,
      rollupOptions: {
        input: { [p.name]: path.join(root, p.input) },
        output: { codeSplitting: false },
      },
    },
  });

  const htmlPath = path.join(dir, p.html);
  const htmlDir = path.dirname(htmlPath);
  let html = await readFile(htmlPath, 'utf8');

  // CSS en <style>
  const cssTags = [...html.matchAll(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g)];
  for (const [tag, href] of cssTags) {
    const css = await readFile(path.resolve(htmlDir, href), 'utf8');
    html = html.replace(tag, () => `<style>\n${css}\n</style>`);
  }

  // JS en <script type="module"> inline
  const jsTags = [...html.matchAll(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g)];
  for (const [tag, src] of jsTags) {
    let js = await readFile(path.resolve(htmlDir, src), 'utf8');
    for (const [rel, uri] of Object.entries(demoImages)) js = js.split(rel).join(uri);
    html = html.replace(tag, () => `<script type="module">\n${escapeScript(js)}\n</script>`);
  }
  html = html.replace(/<link rel="modulepreload"[^>]*>\s*/g, '');

  const leftover = html.match(/(src|href)="\.{0,2}\/?assets\/[^"]+"/);
  if (leftover) throw new Error(`${p.out}: quedó una referencia externa: ${leftover[0]}`);

  await writeFile(path.join(outDir, p.out), html);
  console.log(`✓ standalone/${p.out} (${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} MB)`);
}

await rm(tmp, { recursive: true, force: true });
