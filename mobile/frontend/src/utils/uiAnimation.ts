import { jsonBytes } from './dynamicUI';
import { UI_ANIMATION_MAX_BYTES, UI_ANIMATION_MAX_DEPTH, UI_ANIMATION_MAX_NODES } from './uiAnimationLimits';

// Shared JSON contract: usable by both native playback and the web editor.
export interface AnimationObject {
  v: string;
  fr: number;
  ip: number;
  op: number;
  w: number;
  h: number;
  nm?: string;
  ddd?: number;
  assets: any[];
  layers: any[];
  markers?: any[];
}

/**
 * Normalize Lottie keyframe easing handles so `i` and `o` use consistent scalar
 * numbers instead of mixed scalar + single-element arrays (e.g. `i.x: 1, o.x: [0]`),
 * which crashes `lottie-android` while silently working in `lottie-web`.
 */
export function normalizeUIAnimationEasings<T>(input: T): T {
  const unwrap = (v: unknown): unknown =>
    Array.isArray(v) && v.length === 1 && typeof v[0] === 'number' ? v[0] : v;
  const cloneShapeList = (val: unknown): unknown => {
    if (!Array.isArray(val)) return undefined;
    return val.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const sd = item as Record<string, unknown>;
      return {
        ...sd,
        ...(Array.isArray(sd.i) ? { i: sd.i.map((pt) => (Array.isArray(pt) ? [...pt] : pt)) } : {}),
        ...(Array.isArray(sd.o) ? { o: sd.o.map((pt) => (Array.isArray(pt) ? [...pt] : pt)) } : {}),
        ...(Array.isArray(sd.v) ? { v: sd.v.map((pt) => (Array.isArray(pt) ? [...pt] : pt)) } : {}),
      };
    });
  };
  const visit = (value: unknown, depth: number): unknown => {
    if (depth > 96 || !value || typeof value !== 'object') return value;
    if (Array.isArray(value)) {
      for (let idx = 0; idx < value.length; idx++) {
        value[idx] = visit(value[idx], depth + 1);
      }
      return value;
    }
    const obj = value as Record<string, unknown>;
    if ('t' in obj && obj.i && obj.o && typeof obj.i === 'object' && typeof obj.o === 'object' && !Array.isArray(obj.i) && !Array.isArray(obj.o)) {
      const iObj = obj.i as Record<string, unknown>;
      const oObj = obj.o as Record<string, unknown>;
      if ('x' in iObj && 'x' in oObj) {
        const ix = unwrap(iObj.x), ox = unwrap(oObj.x);
        if (typeof ix === 'number' && typeof ox === 'number') { iObj.x = ix; oObj.x = ox; }
      }
      if ('y' in iObj && 'y' in oObj) {
        const iy = unwrap(iObj.y), oy = unwrap(oObj.y);
        if (typeof iy === 'number' && typeof oy === 'number') { iObj.y = iy; oObj.y = oy; }
      }
    }
    for (const [k, child] of Object.entries(obj)) {
      obj[k] = visit(child, depth + 1);
    }
    // Shape group transforms (`ty: 'tr'`) must stay 2D in `lottie-android` (some exporters emit 3D `[x, y, z]` anchors).
    if (obj.ty === 'tr' && obj.a && typeof obj.a === 'object' && !Array.isArray(obj.a)) {
      const anchor = obj.a as Record<string, unknown>;
      if (anchor.a === 0 && Array.isArray(anchor.k) && anchor.k.length > 2) {
        anchor.k = anchor.k.slice(0, 2);
      } else if (anchor.a === 1 && Array.isArray(anchor.k)) {
        for (const kf of anchor.k) {
          if (!kf || typeof kf !== 'object') continue;
          const kRec = kf as Record<string, unknown>;
          if (Array.isArray(kRec.s) && kRec.s.length > 2) kRec.s = kRec.s.slice(0, 2);
          if (Array.isArray(kRec.e) && kRec.e.length > 2) kRec.e = kRec.e.slice(0, 2);
        }
      }
    }
    // Guard final animated shape keyframe so `lottie-android` `ShapeKeyframeAnimation` never hits a null `endValue`.
    if (obj.ty === 'sh' && obj.ks && typeof obj.ks === 'object' && !Array.isArray(obj.ks)) {
      const ks = obj.ks as Record<string, unknown>;
      if (ks.a === 1 && Array.isArray(ks.k) && ks.k.length > 1) {
        const lastKf = ks.k[ks.k.length - 1] as Record<string, unknown> | undefined;
        const lastShape = lastKf?.s;
        if (lastKf && lastKf.e === undefined && Array.isArray(lastShape) && lastShape[0] && typeof lastShape[0] === 'object' && 'v' in (lastShape[0] as Record<string, unknown>)) {
          lastKf.h = 1;
          lastKf.e = cloneShapeList(lastShape);
        }
      }
    }
    // `lottie-android`'s streaming `ContentModelParser` skips every field before `"ty"`!
    // If `"ty"` is not the first key on a shape object (e.g. `"it"` / `"p"` / `"c"` precedes `"ty"`),
    // Android silently drops all shape contents while `lottie-web` still renders normally.
    if (typeof obj.ty === 'string') {
      const keys = Object.keys(obj);
      if (keys[0] !== 'ty') {
        const reordered: Record<string, unknown> = { ty: obj.ty };
        for (const key of keys) {
          if (key !== 'ty') reordered[key] = obj[key];
        }
        return reordered;
      }
    }
    return obj;
  };
  return visit(input, 0) as T;
}

/**
 * Safely compact exporter-bloated Lottie JSON before validation/upload:
 * drops unused `meta` provenance and trims excessive float precision without
 * altering layer structure, timing, keyframes, or visual playback.
 */
export function compactUIAnimation(input: unknown): unknown {
  const seen = new WeakSet<object>();
  const round = (n: number): number => {
    if (!Number.isFinite(n) || Number.isInteger(n)) return n;
    const factor = Math.abs(n) <= 2 ? 1000 : 100;
    const r = Math.round(n * factor) / factor;
    return Object.is(r, -0) ? 0 : r;
  };
  const isEmptyFonts = (v: unknown): boolean => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const keys = Object.keys(v as Record<string, unknown>);
    if (keys.length === 0) return true;
    return keys.length === 1 && keys[0] === 'list' && Array.isArray((v as { list?: unknown }).list) && (v as { list: unknown[] }).list.length === 0;
  };
  const isSafeShortString = (v: unknown): boolean =>
    typeof v === 'string' && v.length <= 120 && !/[<>]|javascript:|https?:|data:|\{\{/i.test(v);
  const visit = (value: unknown, depth: number, inPrecompAsset = false): unknown => {
    if (depth > 96) return value;
    if (typeof value === 'number') return round(value);
    if (value === null || typeof value !== 'object') return value;
    if (seen.has(value)) return value;
    seen.add(value);
    if (Array.isArray(value)) {
      const out = value.map((item) => visit(item, depth + 1, false));
      seen.delete(value);
      return out;
    }
    if (Object.getPrototypeOf(value) !== Object.prototype) {
      seen.delete(value);
      return value;
    }
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      // Drop harmless root-level exporter metadata & annotation markers.
      if (depth === 0 && (k === 'meta' || (k === 'markers' && Array.isArray(v)))) continue;
      // Drop harmless empty exporter arrays/objects while keeping non-empty blocks for strict validation.
      if ((k === 'ef' || k === 'chars') && Array.isArray(v) && v.length === 0) continue;
      if (k === 'fonts' && isEmptyFonts(v)) continue;
      // Drop harmless precomp-only metadata keys (never touches external media assets without `layers`).
      if (inPrecompAsset && (k === 'w' || k === 'h' || k === 'fr' || k === 'ddd')) continue;
      // Drop safe CSS class metadata strings emitted by exporters like Bodymovin/LottieFiles.
      if (k === 'cl' && isSafeShortString(v)) continue;
      if (k === 'assets' && Array.isArray(v)) {
        out[k] = v.map((asset) => {
          const isPrecomp = Boolean(asset && typeof asset === 'object' && !Array.isArray(asset) && Array.isArray((asset as { layers?: unknown }).layers));
          return visit(asset, depth + 1, isPrecomp);
        });
        continue;
      }
      out[k] = visit(v, depth + 1, false);
    }
    seen.delete(value);
    return out;
  };
  return normalizeUIAnimationEasings(visit(input, 0));
}

/** Same self-contained vector subset accepted by the upload API. */
export function parseUIAnimation(input: unknown): AnimationObject {
  const fail = (reason = 'Use a self-contained vector Lottie JSON without external media, text, effects or expressions.'): never => { throw new Error(reason); };
  // Exporter metadata (including Lottie AI provenance URLs) is not playback data.
  // Drop it before validation so no metadata strings reach the renderer.
  if (input && typeof input === 'object' && Object.getPrototypeOf(input) === Object.prototype && 'meta' in input) {
    const { meta: _metadata, ...playback } = input;
    input = playback;
  }
  const allowedStringKeys = new Set(['v', 'nm', 'mn', 'ln', 'refId', 'id', 'ty', 'sc', 'n']);
  const blockedKeys = new Set(['__proto__', 'constructor', 'prototype', 'ef', 'fonts', 'chars', 'expression', 'url', 'href']);
  let count = 0;
  const walk = (value: unknown, depth = 0, key = '', path = 'root') => {
    if (++count > UI_ANIMATION_MAX_NODES) fail(`Animation is too complex (over ${UI_ANIMATION_MAX_NODES.toLocaleString()} JSON nodes). Simplify vector shapes or reduce keyframes.`);
    if (depth > UI_ANIMATION_MAX_DEPTH) fail(`Animation nesting is too deep (depth over ${UI_ANIMATION_MAX_DEPTH}) at ${path}. Flatten grouped layers before exporting.`);
    if (value === null || typeof value === 'boolean') return;
    if (typeof value === 'number') { if (!Number.isFinite(value) || Math.abs(value) > 10000000) fail(`Invalid number value at ${path}.`); return; }
    if (typeof value === 'string') {
      if (!allowedStringKeys.has(key)) fail(`Unsupported string field "${key}" at ${path}. Remove non-vector metadata or convert text to outlines.`);
      if (key === 'n' && !/^(d|g|o)\d*$/.test(value)) fail(`Unsupported stroke dash code "${value}" at ${path}.`);
      if (value.length > 500 || /[<>]|javascript:|https?:|data:|\{\{/i.test(value)) fail(`Unsafe or oversized string value at ${path}.`);
      return;
    }
    if (!value || typeof value !== 'object' || (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype)) fail(`Unsupported value type at ${path}.`);
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) walk(value[i], depth + 1, key, `${path}[${i}]`);
      return;
    }
    for (const [name, child] of Object.entries(value as object)) {
      const childPath = path === 'root' ? name : `${path}.${name}`;
      if (blockedKeys.has(name) || name.startsWith('$') || name.includes('.')) {
        fail(`Unsupported property "${name}" at ${childPath}. Remove effects, fonts, text glyphs, expressions or external URLs.`);
      }
      walk(child, depth + 1, name, childPath);
    }
  };
  walk(input);
  const value = input as AnimationObject;
  if (!value) fail('Choose a valid Lottie JSON object.');
  const byteSize = jsonBytes(JSON.stringify(value));
  if (byteSize > UI_ANIMATION_MAX_BYTES) fail(`Animation exceeds ${(UI_ANIMATION_MAX_BYTES / (1024 * 1024)).toFixed(0)} MB limit (${(byteSize / (1024 * 1024)).toFixed(1)} MB).`);
  if (!/^\d+\.\d+\.\d+$/.test(value.v)) fail(`Invalid Lottie version "${String(value.v)}" (expected format X.Y.Z).`);
  if (!Number.isInteger(value.w) || value.w < 1 || value.w > 2048 || !Number.isInteger(value.h) || value.h < 1 || value.h > 2048) {
    fail(`Invalid canvas dimensions ${String(value.w)}x${String(value.h)} (must be integers between 1 and 2048 px).`);
  }
  if (!(value.fr > 0 && value.fr <= 60)) fail(`Invalid frame rate ${String(value.fr)} fps (must be > 0 and <= 60).`);
  if (!(value.op > value.ip) || (value.op - value.ip) / value.fr > 30) {
    fail('Invalid animation duration (must be > 0 and at most 30 seconds).');
  }
  if (!Array.isArray(value.layers)) fail('Animation is missing a valid layers array.');
  const assets = value.assets || [];
  if (!Array.isArray(assets) || assets.length > 100) fail('Animation supports at most 100 precomposition assets.');
  const byId = new Map();
  for (let i = 0; i < assets.length; i++) {
    const asset = assets[i];
    if (!asset?.id || byId.has(asset.id)) fail(`Asset at assets[${i}] is missing a unique id.`);
    if (!Array.isArray(asset.layers)) fail(`Asset "${String(asset.id)}" is missing a layers array (external/embedded image assets are not supported).`);
    const badKey = Object.keys(asset).find((key) => !['id', 'layers', 'nm'].includes(key));
    if (badKey) fail(`Asset "${String(asset.id)}" contains unsupported key "${badKey}" (allowed: id, layers, nm).`);
    byId.set(asset.id, asset);
  }
  let layers = 0;
  const inspect = (items: AnimationObject['layers'], lineage: string[] = [], scope = 'layers') => {
    if (lineage.length > 4) fail(`Precomposition nesting exceeds 4 levels at ${scope}.`);
    for (let i = 0; i < items.length; i++) {
      const layer = items[i];
      const layerPath = `${scope}[${i}]`;
      if (++layers > 100) fail('Animation exceeds the 100-layer limit. Merge or simplify vector layers.');
      if (!layer || ![0, 3, 4].includes(layer.ty)) fail(`Layer at ${layerPath} uses unsupported type ty=${String(layer?.ty)}. Use only shape (4), null (3) or precomposition (0) layers and convert text to outlines.`);
      // Null layers carry transforms for children, never media or nested content.
      if (layer.ty === 3) {
        const badNullKey = ['refId', 'shapes', 'layers'].find((k) => k in layer);
        if (badNullKey) fail(`Null layer at ${layerPath} cannot contain "${badNullKey}".`);
      }
      if (layer.ty === 0) {
        if (!byId.has(layer.refId)) fail(`Precomposition layer at ${layerPath} references missing asset "${String(layer.refId)}".`);
        if (lineage.includes(layer.refId)) fail(`Precomposition cycle detected for asset "${String(layer.refId)}" at ${layerPath}.`);
        inspect(byId.get(layer.refId).layers, [...lineage, layer.refId], `assets(${layer.refId}).layers`);
      }
    }
  };
  inspect(value.layers);
  for (const asset of assets) inspect(asset.layers, [asset.id], `assets(${asset.id}).layers`);
  return { ...value, assets };
}
