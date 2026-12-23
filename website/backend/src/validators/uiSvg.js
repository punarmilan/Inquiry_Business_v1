// Zero-dependency SVG sanitizer mirrored between website/backend and mobile/backend.
const ALLOWED_TAGS = new Set([
  'svg', 'path', 'circle', 'ellipse', 'rect', 'line', 'polygon', 'polyline',
  'g', 'defs', 'linearGradient', 'radialGradient', 'stop',
]);
const ALLOWED_ATTRS = new Set([
  'viewBox', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2',
  'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points',
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity',
  'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset',
  'opacity', 'transform', 'id', 'offset', 'stop-color', 'stop-opacity',
  'gradientUnits', 'gradientTransform', 'preserveAspectRatio', 'clip-rule',
]);
const FORBIDDEN_PATTERNS = /<\s*(?:script|foreignObject|iframe|object|embed|image|use|style|link|meta|animate|set|feImage)|<!ENTITY|<!DOCTYPE|javascript:|vbscript:|data:|https?:\/\/|expression\s*\(|\bon[a-z]+\s*=/i;
const SAFE_COLOR_OR_REF = /^(?:#[0-9a-fA-F]{3,8}|none|currentColor|transparent|url\(#[-a-zA-Z0-9_]+\)|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)|rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(?:0|1|0?\.\d+)\s*\)|[a-z]{3,20})$/i;
const SAFE_TRANSFORM = /^(?:(?:translate|scale|rotate|skewX|skewY|matrix)\(\s*[-0-9.,\s]+\)\s*)+$/;
const MAX_SVG_BYTES = 48 * 1024;
const MAX_SVG_ELEMENTS = 120;

const escapeAttr = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function sanitizeAttrValue(name, raw) {
  const value = String(raw).trim();
  if (!value || value.length > 4096) return null;
  if (/javascript:|vbscript:|data:|https?:|expression\s*\(|[<>"']/i.test(value)) return null;
  if (name === 'fill' || name === 'stroke' || name === 'stop-color') return SAFE_COLOR_OR_REF.test(value) ? value : null;
  if (name === 'transform' || name === 'gradientTransform') return SAFE_TRANSFORM.test(value) ? value : null;
  if (name === 'id') return /^[-a-zA-Z0-9_]{1,48}$/.test(value) ? value : null;
  if (name === 'd') return /^[mzlhvcsqtaMZLHVCSQTA0-9.,\s\-eE]+$/.test(value) ? value : null;
  if (name === 'points' || name === 'viewBox' || name === 'stroke-dasharray') return /^[0-9.,\s\-eE]+$/.test(value) ? value : null;
  if (name === 'offset') return /^\d{1,3}(?:\.\d+)?%?$/.test(value) ? value : null;
  if (['opacity', 'fill-opacity', 'stroke-opacity', 'stop-opacity', 'stroke-width', 'stroke-dashoffset'].includes(name)) {
    const n = Number(value);
    return Number.isFinite(n) && n >= -1000 && n <= 1000 ? String(n) : null;
  }
  if (['x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height'].includes(name)) {
    return /^-?\d+(?:\.\d+)?%?$/.test(value) ? value : null;
  }
  if (name === 'stroke-linecap') return /^(?:butt|round|square)$/.test(value) ? value : null;
  if (name === 'stroke-linejoin') return /^(?:miter|round|bevel)$/.test(value) ? value : null;
  if (name === 'fill-rule' || name === 'clip-rule') return /^(?:nonzero|evenodd)$/.test(value) ? value : null;
  if (name === 'gradientUnits') return /^(?:userSpaceOnUse|objectBoundingBox)$/.test(value) ? value : null;
  if (name === 'preserveAspectRatio') return /^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?:\s+(?:meet|slice))?)$/.test(value) ? value : null;
  return null;
}

function parseAttributes(raw) {
  const attrs = {};
  const attrPattern = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = attrPattern.exec(raw)) !== null) {
    const name = match[1];
    if (!ALLOWED_ATTRS.has(name)) continue;
    const clean = sanitizeAttrValue(name, match[2] ?? match[3] ?? '');
    if (clean !== null) attrs[name] = clean;
  }
  return attrs;
}

function renderNode(node) {
  const attrStr = Object.entries(node.attrs).map(([k, v]) => ` ${k}="${escapeAttr(String(v))}"`).join('');
  if (!node.children.length) return `<${node.tag}${attrStr}/>`;
  return `<${node.tag}${attrStr}>${node.children.map(renderNode).join('')}</${node.tag}>`;
}

function sanitizeSvg(input) {
  if (typeof input !== 'string') return null;
  const stripped = input
    .trim()
    .replace(/^\uFEFF/, '')
    .replace(/\s+xmlns\s*=\s*(?:"http:\/\/www\.w3\.org\/2000\/svg"|'http:\/\/www\.w3\.org\/2000\/svg')/gi, '');
  if (!stripped || stripped.length > MAX_SVG_BYTES) return null;
  if (FORBIDDEN_PATTERNS.test(stripped)) return null;
  const body = stripped.replace(/<\?xml[\s\S]*?\?>/gi, '').replace(/<!--[\s\S]*?-->/g, '').trim();
  if (!body.startsWith('<svg') || (!body.endsWith('</svg>') && !body.endsWith('/>'))) return null;

  const tagPattern = /<\/?([a-zA-Z][a-zA-Z0-9]*)([^<>]*?)(\/?)>/g;
  const stack = [];
  let rootAttrs = null;
  const rootChildren = [];
  let elementCount = 0;
  let cursor = 0;
  let match;

  while ((match = tagPattern.exec(body)) !== null) {
    if (body.slice(cursor, match.index).trim().length > 0) return null;
    cursor = tagPattern.lastIndex;
    const full = match[0];
    const tag = match[1];
    const rawAttrs = match[2] || '';
    const selfClosing = match[3] === '/';
    const closing = full.startsWith('</');
    if (!ALLOWED_TAGS.has(tag)) return null;
    if (closing) {
      if (selfClosing || !stack.length || stack[stack.length - 1].tag !== tag) return null;
      stack.pop();
      continue;
    }
    elementCount += 1;
    if (elementCount > MAX_SVG_ELEMENTS || stack.length > 10) return null;
    const attrs = parseAttributes(rawAttrs);
    if (tag === 'svg') {
      if (rootAttrs !== null || stack.length > 0) return null;
      rootAttrs = attrs;
      if (!selfClosing) stack.push({ tag: 'svg', node: null });
      continue;
    }
    if (rootAttrs === null || stack.length === 0) return null;
    const node = { tag, attrs, children: [] };
    const parent = stack[stack.length - 1].node;
    if (parent) parent.children.push(node);
    else rootChildren.push(node);
    if (!selfClosing) stack.push({ tag, node });
  }

  if (rootAttrs === null || stack.length !== 0 || body.slice(cursor).trim().length > 0) return null;
  const viewBox = typeof rootAttrs.viewBox === 'string' && rootAttrs.viewBox.split(/\s+/).length === 4
    ? rootAttrs.viewBox
    : `0 0 ${parseFloat(String(rootAttrs.width || 100)) || 100} ${parseFloat(String(rootAttrs.height || 100)) || 100}`;
  const parts = viewBox.split(/[\s,]+/).map(Number);
  const width = Math.max(1, Math.min(2048, Number(parseFloat(String(rootAttrs.width || parts[2] || 100))) || 100));
  const height = Math.max(1, Math.min(2048, Number(parseFloat(String(rootAttrs.height || parts[3] || 100))) || 100));
  const inner = rootChildren.map(renderNode).join('');
  const sanitized = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${escapeAttr(viewBox)}" width="${width}" height="${height}">${inner}</svg>`;
  return { viewBox, width, height, nodes: rootChildren, sanitized };
}

const isSafeSvg = (input) => sanitizeSvg(input) !== null;
module.exports = { sanitizeSvg, isSafeSvg, MAX_SVG_BYTES, MAX_SVG_ELEMENTS };
