import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const exec = promisify(execFile);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

// ---- load resource inventory captured from the live page ----
let raw = fs.readFileSync(path.join(ROOT, '_resources.json'), 'utf8');
let data = JSON.parse(raw);
if (typeof data === 'string') data = JSON.parse(data);
const all = data.all;

const TRACKER_HOSTS = ['googletagmanager.com', 'connect.facebook.net', 'gtm.advleads.com.br',
  'www.facebook.com', 's.w.org', 'a.run.app', 'google-analytics.com'];

const advUrls = all.filter(u => { try { return new URL(u).host === 'advleads.com.br'; } catch { return false; } });
const fontCssUrls = all.filter(u => u.includes('fonts.googleapis.com'));

async function curl(url, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    await exec('curl', ['-sL', '--fail', '-A', UA, '-o', dest, url], { maxBuffer: 1024 * 1024 * 200 });
    return fs.existsSync(dest) && fs.statSync(dest).size > 0;
  } catch { return false; }
}

// local path for an advleads asset = pathname without leading slash, query dropped
function localFor(url) {
  const u = new URL(url);
  let p = decodeURIComponent(u.pathname).replace(/^\/+/, '');
  if (!p || p.endsWith('/')) p += 'index.html';
  return p;
}

async function batch(items, n, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += n) {
    out.push(...await Promise.all(items.slice(i, i + n).map(fn)));
  }
  return out;
}

console.log(`Downloading ${advUrls.length} same-origin assets...`);
let ok = 0, fail = [];
await batch([...new Set(advUrls)], 6, async (url) => {
  const dest = path.join(ROOT, localFor(url));
  const good = await curl(url, dest);
  if (good) ok++; else fail.push(url);
});
console.log(`  assets ok: ${ok}, failed: ${fail.length}`);
if (fail.length) console.log('  failed:', fail.map(u => u.replace('https://advleads.com.br', '')).join('\n   '));

// ---- Google Fonts: download css + referenced font files, rewrite to local ----
fs.mkdirSync(path.join(ROOT, 'assets/fonts'), { recursive: true });
let fontCssCombined = '';
for (const cssUrl of [...new Set(fontCssUrls)]) {
  const tmp = path.join(ROOT, 'assets/_gf.css');
  // request woff2 by sending a modern UA (default curl UA gets ttf); Chrome UA -> woff2
  if (await curl(cssUrl, tmp)) {
    let css = fs.readFileSync(tmp, 'utf8');
    const fontUrls = [...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com[^)]+)\)/g)].map(m => m[1]);
    for (const fu of [...new Set(fontUrls)]) {
      const name = fu.split('/').slice(-2).join('-').split('?')[0];
      if (await curl(fu, path.join(ROOT, 'assets/fonts', name))) {
        css = css.split(fu).join('fonts/' + name);
      }
    }
    fontCssCombined += '\n/* ' + cssUrl + ' */\n' + css;
  }
}
fs.writeFileSync(path.join(ROOT, 'assets/google-fonts.css'), fontCssCombined);
fs.rmSync(path.join(ROOT, 'assets/_gf.css'), { force: true });
console.log('Google Fonts localized ->', [...new Set(fontCssUrls)].length, 'css files');

// ---- rewrite the HTML ----
let html = fs.readFileSync(path.join(ROOT, 'index.raw.html'), 'utf8');

// 1) strip tracker external scripts
html = html.replace(/<script\b[^>]*\bsrc=["'][^"']*(?:googletagmanager\.com|connect\.facebook\.net|gtm\.advleads\.com\.br|s\.w\.org|a\.run\.app|google-analytics\.com)[^"']*["'][^>]*><\/script>/gi, '');
// 2) strip inline tracker init scripts (gtag / fbq / dataLayer / GTM)
html = html.replace(/<script\b[^>]*>(?:(?!<\/script>)[\s\S])*?(?:gtag\(|fbq\(|dataLayer|GTM-[A-Z0-9]+|gtm\.start)[\s\S]*?<\/script>/gi, '');
// 3) strip GTM/FB noscript pixels
html = html.replace(/<noscript>\s*<iframe[^>]*googletagmanager[\s\S]*?<\/noscript>/gi, '');
html = html.replace(/<noscript>\s*<img[^>]*facebook\.com[\s\S]*?<\/noscript>/gi, '');
// 4) emoji / s.w.org
html = html.replace(/<link[^>]*s\.w\.org[^>]*>/gi, '');

// 5) localize Google Fonts <link>s -> single local css (first one), drop the rest
let gfDone = false;
html = html.replace(/<link\b[^>]*fonts\.googleapis\.com[^>]*>/gi, () => {
  if (gfDone) return '';
  gfDone = true;
  return '<link rel="stylesheet" href="assets/google-fonts.css">';
});
// preconnect to gstatic/googleapis no longer needed
html = html.replace(/<link[^>]*rel=["']?(?:dns-prefetch|preconnect)["']?[^>]*(?:gstatic|googleapis|facebook|googletagmanager)[^>]*>/gi, '');

// 6) origin -> root-relative
html = html.replace(/https?:\/\/advleads\.com\.br\//g, '');
html = html.replace(/\/\/advleads\.com\.br\//g, '');
// 7) strip ?ver=… (and any query) after asset extensions so file:// + static servers both resolve
html = html.replace(/\.(css|js|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot|mp4|webm|ogg|m4v)\?[^"'\s)>]*/gi, '.$1');

fs.writeFileSync(path.join(ROOT, 'index.html'), html);
console.log('Wrote index.html (', html.length, 'bytes )');
console.log('DONE');
