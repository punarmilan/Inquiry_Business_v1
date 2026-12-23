const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('../../admin-frontend/node_modules/typescript');

const { sanitizeSvg, isSafeSvg } = require('../src/validators/uiSvg');
const { validateImage } = require('../src/validators/uiImage');
const { isValidStudioConfig, collectStudioAssetIds, collectStudioAssetRefs } = require('../src/validators/uiStudio');
const uiValidator = require('../src/validators/ui.validator');
const campaignRuntime = require('../src/services/uiCampaignRuntime');

function loadTS(relativePath) {
  const root = path.resolve(__dirname, '../../..');
  const cache = new Map();
  function load(file) {
    let resolved = path.isAbsolute(file) ? file : path.resolve(root, file);
    if (!fs.existsSync(resolved)) {
      resolved = ['.ts', '.tsx'].map((ext) => resolved + ext).find(fs.existsSync);
    }
    if (cache.has(resolved)) return cache.get(resolved).exports;
    const mod = { exports: {} };
    cache.set(resolved, mod);
    const req = (name) => {
      if (name.startsWith('.')) return load(path.resolve(path.dirname(resolved), name));
      return require(name);
    };
    const code = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), {
      fileName: resolved,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText;
    new Function('require', 'module', 'exports', code)(req, mod, mod.exports);
    return mod.exports;
  }
  return load(relativePath);
}

test('SVG sanitizer blocks XSS, external resources, entities, and preserves safe vector art', () => {
  const safe = '<svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="30" fill="#FFD966"/><path d="M10 10 L50 50" stroke="#0B4F3F" stroke-width="3"/></svg>';
  const doc = sanitizeSvg(safe);
  assert.ok(doc);
  assert.equal(doc.nodes.length, 2);
  assert.ok(doc.sanitized.includes('<circle'));
  assert.equal(isSafeSvg(safe), true);

  const attacks = [
    '<svg><script>alert(1)</script></svg>',
    '<svg><circle cx="5" cy="5" r="5" onclick="alert(1)"/></svg>',
    '<svg><foreignObject><body>hi</body></foreignObject></svg>',
    '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg/>',
    '<svg><image href="https://evil.test/x.png"/></svg>',
    '<svg><use href="#other"/></svg>',
    '<svg><style>.a{background:url(javascript:alert(1))}</style></svg>',
    '<svg><circle fill="url(https://evil.test/g)"/></svg>',
    '<svg><a href="javascript:alert(1)"><circle/></a></svg>',
    '<svg><circle cx="1" cy="1" r="1" fill="data:image/png;base64,AA=="/></svg>',
    'not an svg',
  ];
  for (const payload of attacks) {
    assert.equal(sanitizeSvg(payload), null, `Expected rejection for: ${payload}`);
  }
});

test('all 17 built-in Experience Studio templates pass frontend, backend, and size budget validation', () => {
  const { BUILT_IN_TEMPLATES, STUDIO_VECTOR_ART } = loadTS('mobile/frontend/src/utils/uiTemplates.ts');
  const { isValidStudioConfig: frontendValid } = loadTS('mobile/frontend/src/utils/uiStudioValidator.ts');

  assert.equal(BUILT_IN_TEMPLATES.length, 17);
  for (const [name, svg] of Object.entries(STUDIO_VECTOR_ART)) {
    assert.ok(isSafeSvg(svg), `Built-in SVG invalid: ${name}`);
  }

  for (const tpl of BUILT_IN_TEMPLATES) {
    assert.equal(frontendValid(tpl.studio), true, `Frontend rejected template: ${tpl.id}`);
    assert.equal(isValidStudioConfig(tpl.studio), true, `Backend rejected template: ${tpl.id}`);
    const page = {
      schemaVersion: 1,
      kind: 'page',
      key: 'offersHome',
      rendererVersion: 8,
      slots: { beforeContent: [], afterContent: [] },
      studio: tpl.studio,
    };
    const validated = uiValidator.validateConfig(page);
    assert.equal(validated.rendererVersion, 8);
    assert.ok(Buffer.byteLength(JSON.stringify(page), 'utf8') < 64 * 1024, `Template too large: ${tpl.id}`);
  }
});

test('mandatory Christmas acceptance scene validates independent tabs, timeline, multi-animation & deep asset refs', () => {
  const { BUILT_IN_TEMPLATES } = loadTS('mobile/frontend/src/utils/uiTemplates.ts');
  const xmas = structuredClone(BUILT_IN_TEMPLATES.find((t) => t.id === 'tpl_christmas').studio);
  const treeLeftId = '507f1f77bcf86cd799439001';
  const treeRightId = '507f1f77bcf86cd799439002';
  const giftId = '507f1f77bcf86cd799439003';
  const iconAll = '507f1f77bcf86cd799439004';
  const iconPop = '507f1f77bcf86cd799439005';
  const iconOff = '507f1f77bcf86cd799439006';
  const iconNear = '507f1f77bcf86cd799439007';

  xmas.tabs.all.iconAssetId = iconAll;
  xmas.tabs.popular = { backgroundThemeColor: '#661F48', emoji: '🔥', iconAssetId: iconPop, scene: { height: 140, durationMs: 4000, layers: [] } };
  xmas.tabs.offers = { backgroundThemeColor: '#173A77', emoji: '🎁', iconAssetId: iconOff, scene: { height: 140, durationMs: 4000, layers: [] } };
  xmas.tabs.nearby = { backgroundThemeColor: '#0A4645', emoji: '📍', iconAssetId: iconNear, scene: { height: 140, durationMs: 4000, layers: [] } };

  // Twin Christmas trees + gift box with independent float + rotate animations + keyframes
  xmas.tabs.all.scene.layers.push(
    { id: 'xmas_tree_l', name: 'Left Tree', type: 'image', order: 10, x: 2, y: 15, width: 22, height: 70, assetId: treeLeftId, fit: 'contain' },
    { id: 'xmas_tree_r', name: 'Right Tree', type: 'image', order: 11, x: 76, y: 15, width: 22, height: 70, assetId: treeRightId, fit: 'contain' },
    {
      id: 'xmas_gift', name: 'Gift Box', type: 'image', order: 12, x: 38, y: 58, width: 18, height: 34, assetId: giftId, fit: 'contain',
      animations: [
        { id: 'g_float', kind: 'element', name: 'float', durationMs: 2000, delayMs: 500, distance: 10, infinite: true, trigger: 'onLoad' },
        { id: 'g_rot', kind: 'element', name: 'rotate', durationMs: 2400, delayMs: 800, angle: 12, infinite: true, trigger: 'onLoad' },
      ],
      keyframes: [
        { id: 'kf1', property: 'opacity', timeMs: 0, value: 0, easing: 'easeOut' },
        { id: 'kf2', property: 'opacity', timeMs: 1000, value: 1, easing: 'easeOut' },
      ],
    },
  );

  assert.equal(isValidStudioConfig(xmas), true);
  assert.equal(xmas.tabs.all.promoCards.length, 4);
  assert.equal(xmas.tabs.all.banners.length, 1);
  assert.equal(xmas.tabs.popular.backgroundThemeColor, '#661F48');
  assert.equal(xmas.tabs.offers.backgroundThemeColor, '#173A77');
  assert.equal(xmas.tabs.nearby.backgroundThemeColor, '#0A4645');

  const ids = collectStudioAssetIds(xmas);
  for (const id of [treeLeftId, treeRightId, giftId, iconAll, iconPop, iconOff, iconNear]) {
    assert.ok(ids.includes(id), `Asset reference missing from tracker: ${id}`);
  }
  assert.ok(collectStudioAssetRefs(xmas).length >= 7);
});

test('image validator preserves transparent PNG alpha, supports GIF/WebP/SVG, and blocks unsafe SVG', () => {
  const safeSvg = Buffer.from('<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" fill="#0F766E"/></svg>', 'utf8').toString('base64');
  const svgMeta = validateImage({ mimeType: 'image/svg+xml', dataBase64: safeSvg });
  assert.equal(svgMeta.kind, 'svg');
  assert.equal(svgMeta.hasAlpha, true);
  assert.equal(svgMeta.width, 20);

  const evilSvg = Buffer.from('<svg><script>alert(1)</script></svg>', 'utf8').toString('base64');
  assert.throws(() => validateImage({ mimeType: 'image/svg+xml', dataBase64: evilSvg }), { code: 'UI_IMAGE_INVALID' });

  // Minimal 1x1 GIF89a
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  const gifMeta = validateImage({ mimeType: 'image/gif', dataBase64: gif.toString('base64') });
  assert.equal(gifMeta.kind, 'image');
  assert.equal(gifMeta.width, 1);
  assert.equal(gifMeta.height, 1);
  assert.equal(gifMeta.frameCount, 1);

  // Minimal 1x1 transparent PNG (colorType 6 = RGBA)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const pngMeta = validateImage({ mimeType: 'image/png', dataBase64: png.toString('base64') });
  assert.equal(pngMeta.hasAlpha, true);
  assert.equal(pngMeta.width, 1);
});

test('motion math engine evaluates easings, keyframes, motion paths, countdowns, and Hindi graphemes', () => {
  const motion = loadTS('mobile/frontend/src/utils/uiMotion.ts');
  assert.equal(motion.evaluateEasing(0, 'easeOut'), 0);
  assert.equal(motion.evaluateEasing(1, 'easeOut'), 1);
  assert.ok(motion.evaluateEasing(0.5, 'bounce') > 0);
  assert.equal(motion.evaluateKeyframes([
    { id: 'a', property: 'x', timeMs: 0, value: 0, easing: 'linear' },
    { id: 'b', property: 'x', timeMs: 1000, value: 100, easing: 'linear' },
  ], 'x', 500, 0), 50);

  const line = motion.sampleMotionPath({ mode: 'line', points: [{ x: 0, y: 0 }, { x: 100, y: 100 }] }, 0.5);
  assert.equal(line.x, 50);
  assert.equal(line.y, 50);

  const circle = motion.sampleMotionPath({ mode: 'circular', points: [{ x: 50, y: 50 }], radius: 20 }, 0);
  assert.equal(circle.x, 70);
  assert.equal(circle.y, 50);

  assert.equal(motion.splitGraphemes('🎄HI').length, 3);
  assert.equal(motion.formatCountdown(new Date(Date.now() + 90_000).toISOString()).expired, false);
  assert.equal(motion.formatCountdown('2020-01-01T00:00:00Z').expired, true);
});

test('campaign runtime respects platform targeting, minAppVersion, paused state, and expiry fallback', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');
  const row = {
    _id: 'c1', identifier: 'xmas-android', enabled: true, state: 'scheduled', paused: false,
    priority: 50, cityIds: [], platforms: ['android'], minAppVersion: '1.0.3',
    startsAt: new Date(now - 60_000), endsAt: new Date(now + 60_000),
  };
  assert.equal(campaignRuntime.resolve([row], undefined, now, 'android', '1.0.3').winner?.identifier, 'xmas-android');
  assert.equal(campaignRuntime.resolve([row], undefined, now, 'ios', '1.0.3').winner, null);
  assert.equal(campaignRuntime.resolve([row], undefined, now, 'android', '1.0.2').winner, null);
  assert.equal(campaignRuntime.resolve([{ ...row, paused: true }], undefined, now, 'android', '1.0.3').winner, null);
  assert.equal(campaignRuntime.resolve([row], undefined, now + 60_000, 'android', '1.0.3').winner, null);
});

test('click action registry rejects unsafe URLs and arbitrary commands', () => {
  const { validStudioAction } = loadTS('mobile/frontend/src/utils/uiStudioValidator.ts');
  assert.equal(validStudioAction({ type: 'openUrl', url: 'https://inquiry.business/offers' }), true);
  assert.equal(validStudioAction({ type: 'applyCoupon', code: 'XMAS50' }), true);
  assert.equal(validStudioAction({ type: 'openUrl', url: 'javascript:alert(1)' }), false);
  assert.equal(validStudioAction({ type: 'eval', code: 'alert(1)' }), false);
  assert.equal(validStudioAction({ type: 'applyCoupon', code: '<script>' }), false);
});

test('image sequence sampling honors frame timing, reverse, ping-pong and finite playback', () => {
  const { sequenceTimeline } = loadTS('mobile/frontend/src/utils/studioSequence.ts');
  const frames = [100, 200, 300].map(durationMs => ({ durationMs }));
  const sequence = { frames, mode: 'slideshow', pingPong: true, loop: false };
  const sample = (options, times) => times.map(sequenceTimeline({ ...sequence, ...options }).at);
  assert.deepEqual(sample({}, [0, 99, 100, 300, 600, 800, 1600]), [0, 0, 1, 2, 1, 0, 0]);
  assert.deepEqual(sample({reverse: true}, [0, 300, 500, 600, 800]), [2, 1, 0, 1, 2]);
  assert.deepEqual(sample({mode: 'frames', fps: 5, speed: 2, loop: true}, [99, 100, 200, 300, 400]), [0, 1, 2, 1, 0]);
  assert.equal(sample({autoPlay: false, reverse: true}, [500])[0], 2);
});
