const { createHash } = require('node:crypto');
const ApiError = require('../utils/ApiError');
const MAX_ANIMATION_BYTES = 10 * 1024 * 1024;
const MAX_ANIMATION_NODES = 500000;
const MAX_ANIMATION_DEPTH = 48;
const ALLOWED_STRING_KEYS = new Set(['v', 'nm', 'mn', 'ln', 'refId', 'id', 'ty', 'sc', 'n']);
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'ef', 'fonts', 'chars', 'expression', 'url', 'href']);
const invalid = (detail = 'Use a self-contained vector Lottie JSON: at most 10 MB, 2048 px, 60 fps, 30 seconds and 100 layers; no expressions, effects, text, media or external resources') => {
  throw new ApiError(422, detail, 'UI_ANIMATION_INVALID');
};

/**
 * Normalize Lottie JSON for `lottie-android` compatibility on upload:
 * - ensures `"ty"` is the first key on every shape object (prevents streaming parser skips),
 * - keeps shape group `tr.a` anchors 2D,
 * - unwraps mixed scalar + single-element array easing handles,
 * - guards the final keyframe of animated `ty: 'sh'` morph paths.
 */
function normalizeForAndroid(input) {
  const unwrap = (v) => (Array.isArray(v) && v.length === 1 && typeof v[0] === 'number' ? v[0] : v);
  const cloneShapeList = (val) => {
    if (!Array.isArray(val)) return undefined;
    return val.map((item) => {
      if (!item || typeof item !== 'object') return item;
      return {
        ...item,
        ...(Array.isArray(item.i) ? { i: item.i.map((pt) => (Array.isArray(pt) ? [...pt] : pt)) } : {}),
        ...(Array.isArray(item.o) ? { o: item.o.map((pt) => (Array.isArray(pt) ? [...pt] : pt)) } : {}),
        ...(Array.isArray(item.v) ? { v: item.v.map((pt) => (Array.isArray(pt) ? [...pt] : pt)) } : {}),
      };
    });
  };
  const visit = (value, depth) => {
    if (depth > 96 || !value || typeof value !== 'object') return value;
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) value[i] = visit(value[i], depth + 1);
      return value;
    }
    if ('t' in value && value.i && value.o && typeof value.i === 'object' && typeof value.o === 'object' && !Array.isArray(value.i) && !Array.isArray(value.o)) {
      if ('x' in value.i && 'x' in value.o) {
        const ix = unwrap(value.i.x);
        const ox = unwrap(value.o.x);
        if (typeof ix === 'number' && typeof ox === 'number') { value.i.x = ix; value.o.x = ox; }
      }
      if ('y' in value.i && 'y' in value.o) {
        const iy = unwrap(value.i.y);
        const oy = unwrap(value.o.y);
        if (typeof iy === 'number' && typeof oy === 'number') { value.i.y = iy; value.o.y = oy; }
      }
    }
    for (const [k, child] of Object.entries(value)) {
      value[k] = visit(child, depth + 1);
    }
    if (value.ty === 'tr' && value.a && typeof value.a === 'object' && !Array.isArray(value.a)) {
      if (value.a.a === 0 && Array.isArray(value.a.k) && value.a.k.length > 2) {
        value.a.k = value.a.k.slice(0, 2);
      } else if (value.a.a === 1 && Array.isArray(value.a.k)) {
        for (const kf of value.a.k) {
          if (!kf || typeof kf !== 'object') continue;
          if (Array.isArray(kf.s) && kf.s.length > 2) kf.s = kf.s.slice(0, 2);
          if (Array.isArray(kf.e) && kf.e.length > 2) kf.e = kf.e.slice(0, 2);
        }
      }
    }
    if (value.ty === 'sh' && value.ks && typeof value.ks === 'object' && !Array.isArray(value.ks)) {
      if (value.ks.a === 1 && Array.isArray(value.ks.k) && value.ks.k.length > 1) {
        const lastKf = value.ks.k[value.ks.k.length - 1];
        const lastShape = lastKf?.s;
        if (lastKf && lastKf.e === undefined && Array.isArray(lastShape) && lastShape[0] && typeof lastShape[0] === 'object' && 'v' in lastShape[0]) {
          lastKf.h = 1;
          lastKf.e = cloneShapeList(lastShape);
        }
      }
    }
    if (typeof value.ty === 'string') {
      const keys = Object.keys(value);
      if (keys[0] !== 'ty') {
        const reordered = { ty: value.ty };
        for (const key of keys) {
          if (key !== 'ty') reordered[key] = value[key];
        }
        return reordered;
      }
    }
    return value;
  };
  return visit(input, 0);
}

function validateAnimation(input) {
  // Exporter metadata (including Lottie AI provenance URLs) is not playback data.
  // Drop it before validation so no metadata strings reach the renderer.
  if (input && typeof input === 'object' && Object.getPrototypeOf(input) === Object.prototype && 'meta' in input) {
    const { meta: _metadata, ...playback } = input;
    input = playback;
  }
  let count = 0;
  const walk = (value, depth = 0, key = '', path = 'root') => {
    if (++count > MAX_ANIMATION_NODES) invalid(`Animation is too complex (over ${MAX_ANIMATION_NODES.toLocaleString()} JSON nodes).`);
    if (depth > MAX_ANIMATION_DEPTH) invalid(`Animation nesting is too deep (depth over ${MAX_ANIMATION_DEPTH}) at ${path}.`);
    if (value === null || typeof value === 'boolean') return;
    if (typeof value === 'number') { if (!Number.isFinite(value) || Math.abs(value) > 10000000) invalid(`Invalid number value at ${path}.`); return; }
    if (typeof value === 'string') {
      if (!ALLOWED_STRING_KEYS.has(key)) invalid(`Unsupported string field "${key}" at ${path}.`);
      if (key === 'n' && !/^(d|g|o)\d*$/.test(value)) invalid(`Unsupported stroke dash code "${value}" at ${path}.`);
      if (value.length > 500 || /[<>]|javascript:|https?:|data:|\{\{/i.test(value)) invalid(`Unsafe or oversized string value at ${path}.`);
      return;
    }
    if (!value || typeof value !== 'object' || (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype)) invalid(`Unsupported value type at ${path}.`);
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) walk(value[i], depth + 1, key, `${path}[${i}]`);
      return;
    }
    for (const [name, child] of Object.entries(value)) {
      const childPath = path === 'root' ? name : `${path}.${name}`;
      if (BLOCKED_KEYS.has(name) || name.startsWith('$') || name.includes('.')) invalid(`Unsupported property "${name}" at ${childPath}.`);
      walk(child, depth + 1, name, childPath);
    }
  };
  walk(input);
  if (!input) invalid('Choose a valid Lottie JSON object.');
  if (Buffer.byteLength(JSON.stringify(input), 'utf8') > MAX_ANIMATION_BYTES) invalid('Animation exceeds the 10 MB limit.');
  if (!/^\d+\.\d+\.\d+$/.test(input.v)) invalid(`Invalid Lottie version "${String(input.v)}" (expected X.Y.Z).`);
  if (!Number.isInteger(input.w) || input.w < 1 || input.w > 2048 || !Number.isInteger(input.h) || input.h < 1 || input.h > 2048) {
    invalid(`Invalid canvas dimensions ${String(input.w)}x${String(input.h)} (must be integers 1..2048 px).`);
  }
  if (!(input.fr > 0 && input.fr <= 60)) invalid(`Invalid frame rate ${String(input.fr)} fps (must be > 0 and <= 60).`);
  if (!(input.op > input.ip) || (input.op - input.ip) / input.fr > 30) invalid('Invalid animation duration (must be > 0 and at most 30 seconds).');
  if (!Array.isArray(input.layers)) invalid('Animation is missing a valid layers array.');
  const assets = input.assets || [];
  if (!Array.isArray(assets) || assets.length > 100) invalid('Animation supports at most 100 precomposition assets.');
  const byId = new Map();
  for (let i = 0; i < assets.length; i++) {
    const asset = assets[i];
    if (!asset?.id || byId.has(asset.id)) invalid(`Asset at assets[${i}] is missing a unique id.`);
    if (!Array.isArray(asset.layers)) invalid(`Asset "${String(asset.id)}" is missing a layers array.`);
    const badKey = Object.keys(asset).find((key) => !['id', 'layers', 'nm'].includes(key));
    if (badKey) invalid(`Asset "${String(asset.id)}" contains unsupported key "${badKey}".`);
    byId.set(asset.id, asset);
  }
  let layers = 0;
  const inspect = (items, lineage = [], scope = 'layers') => {
    if (lineage.length > 4) invalid(`Precomposition nesting exceeds 4 levels at ${scope}.`);
    for (let i = 0; i < items.length; i++) {
      const layer = items[i];
      const layerPath = `${scope}[${i}]`;
      if (++layers > 100) invalid('Animation exceeds the 100-layer limit.');
      if (!layer || ![0, 3, 4].includes(layer.ty)) invalid(`Layer at ${layerPath} uses unsupported type ty=${String(layer?.ty)}.`);
      // Null layers carry transforms for children, never media or nested content.
      if (layer.ty === 3) {
        const badNullKey = ['refId', 'shapes', 'layers'].find((k) => k in layer);
        if (badNullKey) invalid(`Null layer at ${layerPath} cannot contain "${badNullKey}".`);
      }
      if (layer.ty === 0) {
        if (!byId.has(layer.refId)) invalid(`Precomposition layer at ${layerPath} references missing asset "${String(layer.refId)}".`);
        if (lineage.includes(layer.refId)) invalid(`Precomposition cycle detected for asset "${String(layer.refId)}" at ${layerPath}.`);
        inspect(byId.get(layer.refId).layers, [...lineage, layer.refId], `assets(${layer.refId}).layers`);
      }
    }
  };
  inspect(input.layers);
  for (const asset of assets) inspect(asset.layers, [asset.id], `assets(${asset.id}).layers`);
  const animation = normalizeForAndroid(JSON.parse(JSON.stringify(input)));
  const bytes = JSON.stringify(animation);
  if (Buffer.byteLength(bytes, 'utf8') > MAX_ANIMATION_BYTES) invalid('Animation exceeds the 10 MB limit.');
  return { animation, sha256: createHash('sha256').update(bytes).digest('hex'), size: Buffer.byteLength(bytes), width: input.w, height: input.h,
    fps: input.fr, duration: (input.op - input.ip) / input.fr };
}
module.exports = { validateAnimation, MAX_ANIMATION_BYTES };
