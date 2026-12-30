// Builds this profile from the live site, so it follows jevtic.dev by itself: the texts of the README, a picture
// of the tree and the name, and one of the roots that grow down beside the text. The pictures have no background,
// so they stand on the page of GitHub in every theme. Tree and name are recorded layer by layer through a local
// proxy and put back together as animated SVGs, the roots are drawn as vectors (roots.mjs).
// Runs in a Playwright container, see .github/workflows.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSakura, paint, planFor, trunkOf } from './roots.mjs';

const ORIGIN = process.env.SITE ?? 'https://jevtic.dev';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'assets');
const FORCE = process.env.FORCE === 'true';
const PORT = 8098;

// Colours that are not in the recorded layers. The wood is lighter than on the site: there it stands before a
// night sky of its own, here before the dark grey of GitHub.
const THEMES = {
  dark: { petal: '#b4b6ff', core: '#644ef8', ground: '#5b52c4', wood: [74, 62, 170], rim: [138, 130, 250] },
  light: { petal: '#9290fb', core: '#5c3df1', ground: '#b3b5f5', wood: [35, 24, 92], rim: [134, 122, 244] },
};

// Trees of their own, whose whole crown fits into the picture. The site shows a larger one that runs over the
// edges of the window. The limbs are in units of the scene, see src/sakura/tree.js of the site.
const PI = Math.PI;
const DEVICES = [
  {
    name: 'wide', width: 830, height: 380, soil: 92, scale: 2, mobile: false, nameSize: 108, petals: 11, petalSize: [0.36, 0.5],
    scene: { width: 1400, height: 640, unit: 1.2, seed: 671, cluster: 1, maxFlowers: 12000, swayAmp: 1, keepOut: { x: 0.66, y: 0.68 }, trunk: { x: 0.8, length: 0.36, width: 78, lean: 0.2, wobble: 0.07, jitter: 0.04 } },
    limbs: [
      { angle: -PI + 0.5, length: 261, width: 40, delay: 0, side: -1 },
      { angle: -PI + 1, length: 193.5, width: 30, delay: 0.04, side: -1, dx: 3, dy: -8 },
      { angle: -PI / 2 + 0.05, length: 148.5, width: 28, delay: 0, side: 1, dy: -2.8 },
      { angle: -0.7, length: 112.5, width: 25, delay: 0.05, side: 1 },
    ],
  },
  {
    // All of the roots are in this one picture: on a phone there is no room for them beside the text.
    name: 'phone', width: 390, height: 320, soil: 250, scale: 2, mobile: true, nameSize: 63, petals: 7, petalSize: [0.36, 0.48],
    scene: { width: 780, height: 640, unit: 1.2, seed: 200, cluster: 1, maxFlowers: 12000, swayAmp: 1, keepOut: { x: 0.68, y: 0.6 }, trunk: { x: 0.8, length: 0.4, width: 62, lean: 0.2, wobble: 0.04, jitter: 0.02 } },
    limbs: [
      { angle: -PI + 0.62, length: 152, width: 31, delay: 0, side: -1 },
      { angle: -PI + 1.05, length: 136, width: 25, delay: 0.04, side: -1, dx: 3, dy: -8 },
      { angle: -PI / 2 + 0.1, length: 104, width: 26, delay: 0, side: 1, dy: -2.8 },
      { angle: -0.8, length: 73.6, width: 20, delay: 0.05, side: 1 },
    ],
  },
];

// The picture of the roots takes this share of the width, and GitHub keeps this distance between it and the text.
const ROOTS_SHARE = 0.36;
const ROOTS_GAP = 20;
// The column of a README on a wide screen, for which the side roots are planned to end beside the headings.
const COLUMN = 846;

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
  const picture = (names, img) => `  <picture>
${names.flatMap(({ name, phone }) => ['reduced', 'full'].flatMap((motion) => ['light', 'dark'].map((theme) => {
    const media = [phone && '(max-width: 600px)', motion === 'reduced' && '(prefers-reduced-motion: reduce)', `(prefers-color-scheme: ${theme})`].filter(Boolean).join(' and ');
    return `    <source media="${media}" srcset="${image(`${name}-${theme}${motion === 'reduced' ? '-still' : ''}`)}">`;
  }))).join('\n')}
    <img src="${image(`${names.at(-1).name}-dark`)}" ${img}>
  </picture>`;
  return `<p><a href="https://jevtic.dev">
${picture([{ name: 'phone', phone: true }, { name: 'wide' }], 'width="100%" align="top" alt="Leon Jevtić, beside a cherry tree in violet blue bloom, its roots growing down along the text"')}
${picture([{ name: 'roots' }], `width="${ROOTS_SHARE * 100}%" align="right" alt=""`).replace('<picture>', `<picture>
    <source media="(max-width: 600px)" srcset="${image('none')}">`)}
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
const source = createHash('sha256').update(page).update(['render.mjs', 'roots.mjs'].map((file) => readFileSync(join(ROOT, 'tools', file), 'utf8').replaceAll('\r\n', '\n')).join('')).digest('hex');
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

// Where the headings of the README stand, next to the roots: measured in a column as wide as on GitHub.
async function measure() {
  const blocks = text.slice(text.indexOf('</p>') + 4).trim().split(/\n{2,}/).map((block) => (block.startsWith('### ') ? `<h3>${block.slice(4)}</h3>` : `<p>${block}</p>`)).join('');
  const html = blocks.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  await browser.size(1280, 900, 1, false);
  await browser.go('data:text/html,<!doctype html><title>README</title>');
  return browser.js(`(() => {
    document.body.innerHTML = ${JSON.stringify(`<style>body{margin:0}main{display:flow-root;width:${COLUMN * (1 - ROOTS_SHARE) - ROOTS_GAP}px;font:14px/1.5 "Segoe UI","Noto Sans",Helvetica,Arial,sans-serif}p{margin:0 0 16px}h3{margin:24px 0 16px;font-size:1.25em;line-height:1.25}sub{font-size:75%;line-height:0}</style><main>${html}</main>`)};
    const middle = (element) => { const box = element.getClientRects()[0]; return box.top + Math.min(box.height, 21) / 2; };
    const marks = [document.querySelector('p'), ...document.querySelectorAll('p > strong:first-child'), [...document.querySelectorAll('h3')].at(-1)];
    return { headings: marks.map(middle), height: document.querySelector('main').offsetHeight };
  })()`);
}

const sakura = await loadSakura(ORIGIN, one(page, /(\/assets\/\w+\/)/));
const [WIDE, PHONE] = DEVICES;
const PAGE_GAP = 16;

// Beside the text, the roots start at this height and reach down almost as far as the text does.
async function planRoots() {
  const { headings, height } = await measure();
  const scale = WIDE.width / COLUMN;
  const left = WIDE.width * (1 - ROOTS_SHARE);
  const depth = Math.round(WIDE.soil + (PAGE_GAP + height - 24) * scale);
  const wide = planFor(sakura, {
    width: WIDE.width, depth, trunk: trunkOf(sakura, WIDE), seed: 7, textRight: left,
    anchors: headings.map((y) => ({ x: left + 24, y: WIDE.soil + (PAGE_GAP + y) * scale })),
    room: (p) => p.x > (p.y < WIDE.soil - 3 ? 4 : left + 4) && p.x < WIDE.width - 3 && p.y < depth - 3,
  });
  const phone = planFor(sakura, {
    width: PHONE.width, depth: PHONE.soil, trunk: trunkOf(sakura, PHONE), seed: 7, textRight: 0,
    anchors: [{ x: 128, y: 132 }, { x: 52, y: 214 }],
    room: (p) => p.x > 4 && p.x < PHONE.width - 3 && p.y < PHONE.soil - 3,
  });
  return { wide, phone, left, depth };
}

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

  // Where the trunk stands, read from the layer itself: the point the tree grows from.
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
  return { ...scan, tree, name, ...THEMES[theme], W: width * scale, H: height * scale, soil: device.soil * scale, scale, base: trunkOf(sakura, device) };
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

// The edge of the ground, gently uneven like on the site, with a few petals that have already fallen.
function ground({ W, H, scale, base, trunk, ground: color }) {
  const rng = randomFrom(5);
  const [from, to] = [base.x - base.width / 2, base.x + base.width / 2].map((x) => x * scale);
  const heights = Array.from({ length: Math.ceil(W / 80) + 1 }, (_, i) => [Math.min(Math.max(i * 80, 3), W - 3), H + rng.uniform(-5, 5)]);
  const heightAt = (x) => {
    const i = Math.max(1, heights.findIndex(([at]) => at >= x));
    const [[x0, y0], [x1, y1]] = [heights[i - 1], heights[i]];
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  };
  const line = (points) => `M${points.map(([x, y]) => `${x.toFixed(0)} ${y.toFixed(1)}`).join('L')}`;
  const left = line([...heights.filter(([x]) => x < from), [from, H]]);
  const right = line([[to, H], ...heights.filter(([x]) => x > to)]);
  const fallen = Array.from({ length: Math.round(W / 105) }, () => {
    const x = trunk[0] + rng.uniform(-1, 1) * rng.uniform(0.05, 0.6) * W;
    const turn = rng.uniform(72, 108).toFixed(0);
    const flat = rng.uniform(0.3, 0.42).toFixed(2);
    return x > 20 && x < W - 20 && (x < from - 14 || x > to + 14) ? `<use href="#p" transform="translate(${x.toFixed(0)} ${(heightAt(x) - 4).toFixed(0)}) rotate(${turn}) scale(.2 ${flat})"/>` : '';
  }).join('');
  return { line: `<path d="${left}${right}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`, fallen };
}

// `box` is the part of the drawing that shows: left, top, width and height.
const svg = (box, size, title, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map((n) => +n.toFixed(2)).join(' ')}" width="${size[0]}" height="${size[1]}"${title ? ` role="img" aria-label="${title}"` : ''}>
${title ? `<title>${title}</title>\n` : ''}${body}
</svg>
`;
const TITLE = 'Leon Jevtić, beside a cherry tree in violet blue bloom';
const petalDef = (art) => `<path id="p" fill="${art.petal}" d="${PETAL}"/>`;
const bannerSvg = (art, body) => svg([0, 0, art.W, art.H + art.soil], [art.W, art.H + art.soil], TITLE, body);

// The roots under the banner. Everything of them is in the coordinates of the ground.
function rootsOf(art, plan, top, bottom) {
  const { shapes, flowers } = paint(sakura, plan, { ...art, glow: art.base.glow }, { top, bottom });
  const place = `transform="translate(0 ${art.H}) scale(${art.scale})"`;
  // They begin a little above the ground, behind the trunk of the page. Here only the part below shows.
  const below = `<clipPath id="g"><rect y="${art.H - art.scale}" width="${art.W}" height="${art.soil + art.scale}"/></clipPath>`;
  return { shapes: `${below}<g clip-path="url(#g)"><g ${place}>${shapes}</g></g>`, flowers: `<g ${place}>${flowers}</g>` };
}

const POP = `.bloom{animation:pop .7s cubic-bezier(.34,1.5,.64,1) both}
@keyframes pop{from{transform:scale(0) rotate(-120deg)}to{transform:none}}`;

function stillSvg(art, plan) {
  const { line, fallen } = ground(art);
  const { shapes, flowers } = rootsOf(art, plan, 0, art.soil / art.scale);
  const { W, H } = art;
  return bannerSvg(art, `<defs>${petalDef(art)}</defs>
${line}${shapes}${flowers}<image width="${W}" height="${H}" href="${webp(art.tree)}"/>${fallen}<image width="${W}" height="${H}" href="${webp(art.name)}"/>`);
}

function animatedSvg(art, plan, count, sizes) {
  const { W, H } = art;
  const full = H + art.soil;
  const [tx, ty] = art.trunk;
  const reach = Math.round(Math.hypot(Math.max(tx, W - tx), ty) * 1.25);
  const { line, fallen } = ground(art);
  const { shapes, flowers } = rootsOf(art, plan, 0, art.soil / art.scale);
  const { css, groups } = petals(art, count, sizes);
  return bannerSvg(art, `<style>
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
${POP}
${css}
</style>
<defs>
<radialGradient id="s"><stop offset=".8" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient>
<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${full}"><rect width="${W}" height="${full}" fill="#000"/><circle class="grow" cx="${tx}" cy="${ty}" r="${reach}" fill="url(#s)"/></mask>
${petalDef(art)}
<g id="i">${shapes}<image width="${W}" height="${H}" href="${webp(art.tree)}"/></g>
</defs>
${line}<g class="once" mask="url(#m)"><use href="#i"/></g><g class="after"><use href="#i"/></g>${flowers}<g class="land">${fallen}</g>
${groups}
<image class="name" width="${W}" height="${H}" href="${webp(art.name)}"/>`);
}

// The roots beside the text: they come down from the banner, and a blossom opens at the end of every side root.
function rootsSvg(theme, { wide, left, depth }, moves) {
  const base = trunkOf(sakura, WIDE);
  const box = [left, WIDE.soil, WIDE.width - left, depth - WIDE.soil];
  const { shapes, flowers } = paint(sakura, wide, { ...THEMES[theme], glow: base.glow }, { top: WIDE.soil, bottom: depth });
  const size = [box[2], box[3]].map(Math.round);
  if (!moves) return svg(box, size, '', shapes + flowers);
  const area = `x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}"`;
  return svg(box, size, '', `<style>
.grow{transform-origin:${base.x.toFixed(0)}px 0;animation:grow 5s cubic-bezier(.35,.4,.55,1) .4s both}
@keyframes grow{from{transform:scale(0)}to{transform:scale(1)}}
${POP}
</style>
<defs>
<radialGradient id="s"><stop offset=".88" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient>
<mask id="m" maskUnits="userSpaceOnUse" ${area}><circle class="grow" cx="${base.x.toFixed(0)}" cy="0" r="${Math.round(depth * 1.18)}" fill="url(#s)"/></mask>
</defs>
<g mask="url(#m)">${shapes}</g>
${flowers}`);
}

// ---------- Writing, only once everything has worked ----------

const work = mkdtempSync(join(tmpdir(), 'profile-'));
try {
  const plan = await planRoots();
  for (const theme of Object.keys(THEMES)) {
    for (const device of DEVICES) {
      const art = await record(device, theme);
      writeFileSync(join(work, `${device.name}-${theme}.svg`), animatedSvg(art, plan[device.name], device.petals, device.petalSize));
      writeFileSync(join(work, `${device.name}-${theme}-still.svg`), stillSvg(art, plan[device.name]));
    }
    writeFileSync(join(work, `roots-${theme}.svg`), rootsSvg(theme, plan, true));
    writeFileSync(join(work, `roots-${theme}-still.svg`), rootsSvg(theme, plan, false));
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
// Stands in for the roots where there is no room for them.
writeFileSync(join(ASSETS, 'none.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1" width="1000" height="1"/>\n');
for (const file of files) {
  copyFileSync(join(work, file), join(ASSETS, file));
  console.log(file, Math.round(statSync(join(work, file)).size / 1024), 'KB');
}
writeFileSync(join(ROOT, 'README.md'), text);
writeFileSync(sourceFile, `${source}\n`);
rmSync(work, { recursive: true, force: true });
await sleep(800);
process.exit(0);
