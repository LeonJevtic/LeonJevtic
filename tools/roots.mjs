// The roots of the tree as vector shapes, grown by the code of the site itself.
//
// They run through two pictures: the first part lies under the ground of the banner, the rest is a picture of
// its own that floats beside the text. Both are drawn in the same coordinates (origin on the ground at the left
// edge, y down, in pixels of the banner), so the root carries on across the seam at every width.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// The main root stops this far above the lower edge.
const MAIN_END = 14;
// The end of a root that was cut thins out over this length, without bark.
const TAPER = 60;
const BLOOM = 'M0 0C10-6 13-20 3-27Q0-23-3-27C-13-20-10-6 0 0Z';

// The modules of the site that compute tree and roots. They need no browser.
export async function loadSakura(origin, folder) {
  const dir = mkdtempSync(join(tmpdir(), 'sakura-'));
  try {
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    for (const name of ['tree', 'sprites', 'roots']) {
      const response = await fetch(`${origin}${folder}sakura/${name}.js`);
      if (!response.ok) throw new Error(`${name}.js of the site answered ${response.status}`);
      writeFileSync(join(dir, `${name}.js`), (await response.text()) + (name === 'roots' ? '\nexport { strip, layersOf };\n' : ''));
    }
    const load = (name) => import(pathToFileURL(join(dir, `${name}.js`)));
    return { ...(await load('tree')), ...(await load('sprites')), ...(await load('roots')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Where the trunk of a device's tree meets the ground, in pixels of the picture, and how much light it gets there.
export function trunkOf(sakura, { scene, limbs, width, height }) {
  Object.assign(sakura.SCENES.land, scene, { limbs: () => limbs });
  const tree = sakura.generate('land');
  const { left, right } = sakura.trunkAtGround(tree);
  // The site covers the window with the scene and keeps it at the lower right corner.
  const scale = Math.max(width / scene.width, height / scene.height);
  const x = (at) => width + (at - scene.width) * scale;
  // The same amount of rim light as on the trunk, see rimGlow in the scene.js of the site.
  const glow = 0.1 + 0.48 * sakura.light(tree.scene, (left.x + right.x) / 2, tree.scene.height);
  return { x: (x(left.x) + x(right.x)) / 2, width: (right.x - left.x) * scale, leftSlope: left.slope, rightSlope: right.slope, glow };
}

// `depth` is how far the ground goes down, `anchors` are the ends of the side roots, and `room` says whether a
// point lies inside the pictures. No root is cut off at an edge.
export function planFor(sakura, { width, depth, trunk, anchors, textRight, room, seed }) {
  const plan = sakura.planRoots({ width: width - 44, height: depth, trunk, anchors, textRight, portrait: false, seed });
  // The last point each root keeps, or -1 without it. One that branches off beyond its parent's end goes with it.
  const ends = new Map();
  const endOf = (root) => {
    if (!ends.has(root)) ends.set(root, root.parent && !(root.at <= branching(root.parent)) ? -1 : ownEnd(root));
    return ends.get(root);
  };
  const ownEnd = ({ kind, points }) => {
    if (kind === 'main') return points.findIndex((p) => p.y > depth - MAIN_END);
    const outside = points.findIndex((p) => p.y >= 0 && !room(p));
    if (outside < 0) return points.length - 1;
    // One that would leave the pictures ends where the room does, a thin one is left out.
    return kind === 'fine' ? -1 : Math.max(1, outside - 1);
  };
  // Nothing branches off from the very tip of the main root.
  const branching = (root) => (root.kind === 'main' ? root.points.findIndex((p) => p.y > depth - MAIN_END - Math.min(TAPER, depth / 10)) : endOf(root));

  const roots = plan.roots.filter((root) => endOf(root) > 0).map((root) => {
    const end = endOf(root);
    if (end === root.points.length - 1) return root;
    const points = sakura.grownPart(root, root.along[end]);
    const layers = sakura.layersOf(root.kind).map((layer) => sakura.strip(points, layer.from, root.side));
    return { ...root, points, layers, bark: root.bark.filter((part) => part.end < root.along[end] - TAPER) };
  });
  const tips = roots.map((root) => root.points.at(-1));
  return { roots, blooms: plan.blooms.filter((bloom) => room(bloom) && tips.some((tip) => Math.hypot(tip.x - bloom.x, tip.y - bloom.y) < 24)) };
}

// The painted roots between two depths. `delayOf` is when a blossom opens, in seconds, or nothing without movement.
export function paint(sakura, { roots, blooms }, { wood, rim, glow, petal, core }, { top, bottom }) {
  const within = ({ box }) => box.y < bottom && box.y + box.height > top;
  const colour = (light) => sakura.rgba(sakura.mix(wood, rim, light * glow));
  const shapes = roots.filter(within).map((root) => {
    const layers = sakura.layersOf(root.kind).map((layer, i) => `<path fill="${colour(layer.light)}" d="${root.layers[i]}"/>`);
    const bark = (key, alpha) => {
      const d = root.bark.map((part) => part[key]).join('');
      return d && `<path fill="none" stroke="${sakura.rgba(rim, alpha)}" d="${d}"/>`;
    };
    return layers.join('') + bark('faint', 0.07) + bark('bright', 0.15);
  });
  const leaves = Array.from({ length: 5 }, (_, i) => `<path d="${BLOOM}" transform="rotate(${i * 72})"/>`).join('');
  const flowers = blooms.filter((bloom) => bloom.y > top && bloom.y < bottom).map((bloom) =>
    `<g transform="translate(${bloom.x.toFixed(1)} ${bloom.y.toFixed(1)}) rotate(${bloom.rotation.toFixed(0)}) scale(.42)"><g class="bloom" style="animation-delay:${(1.6 + bloom.y / 330).toFixed(1)}s" fill="${petal}">${leaves}<circle r="4" fill="${core}"/></g></g>`);
  return { shapes: shapes.join('\n'), flowers: flowers.join('\n') };
}
