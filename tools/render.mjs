// Builds this profile from the live site, so it follows jevtic.dev by itself: the texts of the README, and a
// picture of the tree and the name. The picture has no background, so it stands on the page of GitHub in every
// theme. It is recorded layer by layer through a local proxy and put back together as animated SVGs.
// Runs in a Playwright container, see .github/workflows.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ORIGIN = process.env.SITE ?? 'https://jevtic.dev';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'assets');
const FORCE = process.env.FORCE === 'true';
const PORT = 8098;

// Colours that are not in the recorded layers. The wood is lighter than on the site: there it stands before a
// night sky of its own, here before the dark grey of GitHub.
const THEMES = {
  dark: { petal: '#b4b6ff', ground: '#3d3a86', wood: [74, 62, 170] },
  light: { petal: '#9290fb', ground: '#c9ccfd', wood: [35, 24, 92] },
};

// Trees of their own, whose whole crown fits into the picture. The site shows a larger one that runs over the
// edges of the window. The limbs are in units of the scene, see src/sakura/tree.js of the site.
const PI = Math.PI;
const DEVICES = [
  {
    name: 'wide', width: 830, height: 380, scale: 2, mobile: false, nameSize: 108, petals: 11, petalSize: [0.36, 0.5],
    scene: { width: 1400, height: 640, unit: 1.2, seed: 375, cluster: 1, maxFlowers: 12000, swayAmp: 1, keepOut: { x: 0.66, y: 0.7 }, trunk: { x: 0.77, length: 0.36, width: 70, lean: 0.1, wobble: 0.05, jitter: 0.03 } },
    limbs: [
      { angle: -PI + 0.62, length: 188, width: 34, delay: 0, side: -1 },
      { angle: -PI + 1.05, length: 160, width: 28, delay: 0.04, side: -1, dx: 3, dy: -8 },
      { angle: -PI / 2 + 0.1, length: 132, width: 28, delay: 0, side: 1, dy: -2.8 },
      { angle: -0.72, length: 140, width: 27, delay: 0.05, side: 1 },
    ],
  },
  {
    name: 'phone', width: 390, height: 320, scale: 2, mobile: true, nameSize: 63, petals: 7, petalSize: [0.36, 0.48],
    scene: { width: 780, height: 640, unit: 1.2, seed: 200, cluster: 1, maxFlowers: 12000, swayAmp: 1, keepOut: { x: 0.68, y: 0.6 }, trunk: { x: 0.8, length: 0.4, width: 62, lean: 0.2, wobble: 0.04, jitter: 0.02 } },
    limbs: [
      { angle: -PI + 0.62, length: 152, width: 31, delay: 0, side: -1 },
      { angle: -PI + 1.05, length: 136, width: 25, delay: 0.04, side: -1, dx: 3, dy: -8 },
      { angle: -PI / 2 + 0.1, length: 104, width: 26, delay: 0, side: 1, dy: -2.8 },
      { angle: -0.8, length: 73.6, width: 20, delay: 0.05, side: 1 },
    ],
  },
];

const profileCss = `
html, body, .hero, .scene { background: none !important; }
body { overflow: hidden; }
.about, #ground { display: none !important; }
.underground { position: absolute; visibility: hidden; }
.hero { height: 100vh; min-height: 0; padding: 0 0 22px 2px; }
.name { font-size: var(--name-size); line-height: 0.84; }
html[data-layer="tree"] body *:not(#tree, #sway), html[data-layer="name"] body *:not(.name, .name *) { visibility: hidden !important; }
html[data-layer="name"] :is(.name, .name *) { visibility: visible !important; }
`;

const response = await fetch(`${ORIGIN}/en/`);
if (!response.ok) throw new Error(`${ORIGIN}/en/ answered ${response.status}`);
const page = await response.text();

// ---------- The README ----------

const all = (html, pattern) => [...html.matchAll(pattern)].map((match) => match.slice(1));
const one = (html, pattern) => {
  const match = html.match(pattern);
  if (!match) throw new Error(`The site no longer looks like expected: nothing matches ${pattern}`);
  return match[1];
};
const paragraphs = (html) => all(html, /<p[^>]*>([\s\S]*?)<\/p>/g).map(([text]) => text.trim());

function readme() {
  const lead = paragraphs(one(page, /<section class="lead"[^>]*>([\s\S]*?)<\/section>/));
  const projects = all(page, /<h3>(.*?)<\/h3><div><p>(.*?)<\/p>(?:<p class="meta">(.*?)<\/p>)?<\/div>/g);
  const notes = all(one(page, /<div class="notes">([\s\S]*?)<\/div>/), /<h2[^>]*>(.*?)<\/h2>([\s\S]*?)<\/section>/g);
  const mail = one(page, /href="mailto:([^"]+)"/);
  if (!lead.length || !projects.length || !notes.length) throw new Error('The site no longer looks like expected: texts are missing.');
  const image = (name) => `assets/${name}.svg`;
  return `<p><a href="https://jevtic.dev">
  <picture>
${DEVICES.toReversed().flatMap(({ name }) => ['reduced', 'full'].flatMap((motion) => ['light', 'dark'].map((theme) => {
    const media = [name === 'phone' && '(max-width: 600px)', motion === 'reduced' && '(prefers-reduced-motion: reduce)', `(prefers-color-scheme: ${theme})`].filter(Boolean).join(' and ');
    return `    <source media="${media}" srcset="${image(`${name}-${theme}${motion === 'reduced' ? '-still' : ''}`)}">`;
  }))).join('\n')}
    <img src="${image('wide-dark')}" width="100%" alt="Leon Jevtić, beside a cherry tree in violet blue bloom">
  </picture>
</a></p>

${lead.join('\n\n')}

### Projects

${projects.map(([title, text, meta]) => `**${title}**<br>\n${text}${meta ? `<br>\n<sub>${meta}</sub>` : ''}`).join('\n\n')}

${notes.map(([title, body]) => `### ${title}\n\n${paragraphs(body).map((text) => text.replace(/<\/strong> /, '</strong><br>\n')).join('\n\n')}`).join('\n\n')}

### Write to me

[${mail}](mailto:${mail}) · [jevtic.dev](https://jevtic.dev)
`;
}
const text = readme();

// The page names its asset folder by a hash of everything in it, so this covers text, code, styles and fonts.
const source = createHash('sha256').update(page).update(readFileSync(fileURLToPath(import.meta.url), 'utf8').replaceAll('\r\n', '\n')).digest('hex');
const sourceFile = join(ASSETS, 'source.sha');
if (!FORCE && existsSync(sourceFile) && readFileSync(sourceFile, 'utf8').trim() === source) {
  console.log('The site has not changed, nothing to do.');
  process.exit(0);
}

// ---------- Recording ----------

let recording;
const sceneOf = ({ scene, limbs }) => `Object.assign(SCENES.land, ${JSON.stringify(scene)}, { limbs: () => (${JSON.stringify(limbs)}) });`;
const replaced = (code, pattern, by) => {
  if (!pattern.test(code)) throw new Error(`The code of the site no longer looks like expected: nothing matches ${pattern}`);
  return code.replace(pattern, by);
};
const proxy = createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  const { device, theme } = recording;
  if (path === '/en/') {
    const style = `<style>:root { --name-size: ${device.nameSize}px; }${profileCss}</style></head>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(page.replace('</head>', style));
    return;
  }
  const upstream = await fetch(ORIGIN + path);
  let body = Buffer.from(await upstream.arrayBuffer());
  if (path.endsWith('/sakura/tree.js')) body = `${body}\n${sceneOf(device)}`;
  if (path.endsWith('/sakura/sprites.js')) {
    body = replaced(String(body), new RegExp(`(${theme}: \\{[^}]*?wood: )\\[[^\\]]*\\]`), `$1${JSON.stringify(THEMES[theme].wood)}`);
  }
  res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(body);
}).listen(PORT, '127.0.0.1');

// The folder inside the container is called chrome-linux or chrome-linux64, depending on the version.
function findChrome() {
  const base = '/ms-playwright';
  const builds = readdirSync(base).filter((dir) => dir.startsWith('chromium-'));
  const found = builds.flatMap((dir) => ['chrome-linux64', 'chrome-linux'].map((sub) => join(base, dir, sub, 'chrome'))).find(existsSync);
  if (!found) throw new Error(`No Chrome in ${base}, only: ${readdirSync(base).join(', ')}`);
  return found;
}
process.env.CHROME ??= findChrome();
const { launch, sleep } = await import('./cdp.mjs');
const browser = await launch({ port: 9347, flags: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function record(device, theme) {
  recording = { device, theme };
  const { width, height, scale, mobile } = device;
  await browser.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: theme }],
  });
  await browser.size(width, height, scale, mobile);
  await browser.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  await browser.go('about:blank');
  await browser.go(`http://127.0.0.1:${PORT}/en/#debug`);
  await browser.waitGrown(240000);
  await sleep(1200);
  const take = async (layer, quality) => {
    await browser.js(`document.documentElement.dataset.layer = ${JSON.stringify(layer)}`);
    await sleep(300);
    return (await browser.send('Page.captureScreenshot', { format: 'webp', quality, clip: { x: 0, y: 0, width, height, scale: 1 } })).data;
  };
  const tree = await take('tree', 88);
  const name = await take('name', 92);

  // Where the trunk stands, read from the layer itself.
  const scan = await browser.js(`(async () => {
    const load = async (b64) => { const img = new Image(); img.src = 'data:image/webp;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0); return x; };
    const t = await load(${JSON.stringify(tree)});
    const row = t.canvas.height - 8;
    const line = t.getImageData(0, row, t.canvas.width, 1).data;
    let best = [0, 0], start = -1;
    for (let x = 0; x <= t.canvas.width; x++) {
      const on = x < t.canvas.width && line[x * 4 + 3] > 150;
      if (on && start < 0) start = x;
      if (!on && start >= 0) { if (x - start > best[1] - best[0]) best = [start, x]; start = -1; }
    }
    return { trunk: [(best[0] + best[1]) / 2, row], trunkWidth: best[1] - best[0] };
  })()`);
  if (scan.trunkWidth < 20) throw new Error(`${device.name} ${theme}: layers look wrong: ${JSON.stringify(scan)}`);
  return { ...scan, tree, name, ...THEMES[theme], W: width * scale, H: height * scale };
}

// ---------- Putting it back together ----------

const PETAL = 'M0 0C13.5-8.36 14.7-31.16 3-37.24Q0-31.92-3-37.24C-14.7-31.16-13.5-8.36 0 0Z';
const TREE_DONE = 4.2;
const webp = (b64) => `data:image/webp;base64,${b64}`;

function randomFrom(seed) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { uniform: (min, max) => min + (max - min) * next() };
}

// Every petal falls at an even speed and swings like a pendulum meanwhile: two simple movements, one inside the
// other. A single path with stops on the way would make it slow down and turn at each of them.
function petals({ W, H, trunk }, count, sizes) {
  const rng = randomFrom(11);
  const css = [];
  const groups = [];
  for (let i = 0; i < count; i++) {
    const x = trunk[0] + rng.uniform(-0.4, 0.17) * W;
    const y = rng.uniform(0.22, 0.46) * H;
    const end = H - rng.uniform(8, 16);
    const fall = (end - y) / rng.uniform(72, 96);
    const beat = rng.uniform(1.6, 2.6);
    const at = (left, top) => `transform:translate(${left.toFixed(1)}px,${top.toFixed(1)}px)`;
    css.push(`@keyframes f${i}{0%{${at(x, y)};opacity:0}10%,88%{opacity:1}100%{${at(x - rng.uniform(20, 150), end)};opacity:0}}`);
    const swing = `--w:${rng.uniform(14, 26).toFixed(0)}px;animation:t ${beat.toFixed(1)}s cubic-bezier(.37,0,.63,1) ${(-rng.uniform(0, beat)).toFixed(1)}s infinite alternate`;
    const start = TREE_DONE + rng.uniform(-1, fall);
    groups.push(`<g class="f" style="animation:f${i} ${fall.toFixed(1)}s linear ${start.toFixed(1)}s infinite both"><g style="${swing}"><use href="#p" transform="scale(${rng.uniform(...sizes).toFixed(2)}) translate(0 19)"/></g></g>`);
  }
  return { css: css.join(''), groups: groups.join('') };
}

// A calm line for the tree to stand on, with a few petals that have already fallen.
function ground({ W, H, trunk, ground: color }) {
  const rng = randomFrom(5);
  const y = H - 5;
  const fallen = Array.from({ length: Math.round(W / 105) }, () => {
    const x = trunk[0] + rng.uniform(-1, 1) * rng.uniform(0.05, 0.6) * W;
    return x > 20 && x < W - 20 ? `<use href="#p" transform="translate(${x.toFixed(0)} ${y - 4}) rotate(${rng.uniform(72, 108).toFixed(0)}) scale(.2 ${rng.uniform(0.3, 0.42).toFixed(2)})"/>` : '';
  }).join('');
  return { line: `<path d="M4 ${y}H${W - 4}" stroke="${color}" stroke-width="5" stroke-linecap="round"/>`, fallen };
}

const svg = ({ W, H }, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Leon Jevtić, beside a cherry tree in violet blue bloom">
<title>Leon Jevtić</title>
${body}
</svg>
`;
const petalDef = (art) => `<path id="p" fill="${art.petal}" d="${PETAL}"/>`;

function stillSvg(art) {
  const { line, fallen } = ground(art);
  const { W, H } = art;
  return svg(art, `<defs>${petalDef(art)}</defs>
${line}<image width="${W}" height="${H}" href="${webp(art.tree)}"/>${fallen}<image width="${W}" height="${H}" href="${webp(art.name)}"/>`);
}

function animatedSvg(art, count, sizes) {
  const { W, H } = art;
  const [tx, ty] = art.trunk;
  const reach = Math.round(Math.hypot(Math.max(tx, W - tx), ty) * 1.25);
  const { line, fallen } = ground(art);
  const { css, groups } = petals(art, count, sizes);
  return svg(art, `<style>
.grow{transform-origin:${tx}px ${ty}px;animation:grow ${TREE_DONE - 0.3}s cubic-bezier(.3,.55,.35,1) .1s both}
@keyframes grow{from{transform:scale(0)}to{transform:scale(1)}}
.once{opacity:0;animation:once ${TREE_DONE}s steps(1,end) both}
@keyframes once{0%{opacity:1}100%{opacity:0}}
.after{animation:after .01s linear ${TREE_DONE}s both}
@keyframes after{from{opacity:0}to{opacity:1}}
.name{animation:rise 1.1s cubic-bezier(.22,1,.36,1) .5s both}
@keyframes rise{from{opacity:0;transform:translateY(22px)}to{opacity:1;transform:none}}
.land{animation:fade 4s ease-out 4s both}
@keyframes fade{from{opacity:0}to{opacity:1}}
.f{opacity:0}
@keyframes t{from{transform:translateX(calc(var(--w)*-1)) rotate(-38deg)}to{transform:translateX(var(--w)) rotate(52deg)}}
${css}
</style>
<defs>
<radialGradient id="s"><stop offset=".8" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient>
<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#000"/><circle class="grow" cx="${tx}" cy="${ty}" r="${reach}" fill="url(#s)"/></mask>
${petalDef(art)}
<image id="i" width="${W}" height="${H}" href="${webp(art.tree)}"/>
</defs>
${line}<g class="once" mask="url(#m)"><use href="#i"/></g><g class="after"><use href="#i"/></g><g class="land">${fallen}</g>
${groups}
<image class="name" width="${W}" height="${H}" href="${webp(art.name)}"/>`);
}

// ---------- Writing, only once everything has worked ----------

const work = mkdtempSync(join(tmpdir(), 'profile-'));
try {
  for (const device of DEVICES) {
    for (const theme of Object.keys(THEMES)) {
      const art = await record(device, theme);
      writeFileSync(join(work, `${device.name}-${theme}.svg`), animatedSvg(art, device.petals, device.petalSize));
      writeFileSync(join(work, `${device.name}-${theme}-still.svg`), stillSvg(art));
    }
  }
} finally {
  browser.close();
  proxy.close();
}

const files = readdirSync(work);
for (const file of files) {
  if (statSync(join(work, file)).size < 5000) throw new Error(`${file} is suspiciously small`);
}
mkdirSync(ASSETS, { recursive: true });
for (const file of files) {
  copyFileSync(join(work, file), join(ASSETS, file));
  console.log(file, Math.round(statSync(join(work, file)).size / 1024), 'KB');
}
writeFileSync(join(ROOT, 'README.md'), text);
writeFileSync(sourceFile, `${source}\n`);
rmSync(work, { recursive: true, force: true });
await sleep(800);
process.exit(0);
