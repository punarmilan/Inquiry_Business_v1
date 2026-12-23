import type { HomeFeed, UIPage } from '../../../../../mobile/frontend/src/types/dynamicUI';
import {
  STUDIO_SCHEMA_VERSION,
  type StudioLayer,
  type StudioLayerType,
  type StudioScene,
  type StudioTabStyleConfig,
  type UIStudioConfig,
} from '../../../../../mobile/frontend/src/types/uiStudio';
import { STUDIO_VECTOR_ART } from '../../../../../mobile/frontend/src/utils/uiTemplates';

export const uid = (prefix = 'layer') => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;

export function emptyScene(height = 160): StudioScene {
  return {
    height,
    durationMs: 5000,
    loop: true,
    autoPlay: true,
    gradient: { type: 'linear', colors: ['#0B4F3F', '#062D27'], angle: 165 },
    overflow: 'hidden',
    layers: [],
  };
}

export function ensureStudio(page: UIPage): UIStudioConfig {
  if (page.studio) return page.studio;
  return {
    schemaVersion: STUDIO_SCHEMA_VERSION,
    header: {},
    search: {
      placeholderAnimation: 'slide',
      suggestions: ['Search for Pizza', 'Search for Salon', 'Search for Offers', 'Search for Services', 'Search for Events'],
      rotationIntervalMs: 3200,
      showMic: true,
      showCamera: true,
    },
    quickFilters: {},
    tabs: {
      all: { scene: emptyScene(150), promoCards: [], banners: [] },
      popular: { scene: emptyScene(150), promoCards: [], banners: [] },
      offers: { scene: emptyScene(150), promoCards: [], banners: [] },
      nearby: { scene: emptyScene(150), promoCards: [], banners: [] },
    },
    sections: {},
    globalBanner: [],
  };
}

export function ensureTabStudio(page: UIPage, feed: HomeFeed): { studio: UIStudioConfig; tab: StudioTabStyleConfig; scene: StudioScene } {
  const studio = structuredClone(ensureStudio(page));
  studio.tabs ||= {};
  const tab = (studio.tabs[feed] ||= { scene: emptyScene(150), promoCards: [], banners: [] });
  if (!tab.scene) tab.scene = emptyScene(150);
  return { studio, tab, scene: tab.scene };
}

export function updateStudioOnPage(page: UIPage, updater: (studio: UIStudioConfig) => void): UIPage {
  const next = structuredClone(page);
  const studio = structuredClone(ensureStudio(next));
  updater(studio);
  next.studio = studio;
  next.rendererVersion = 8;
  return next;
}

export function updateTabScene(page: UIPage, feed: HomeFeed, updater: (scene: StudioScene, tab: StudioTabStyleConfig, studio: UIStudioConfig) => void): UIPage {
  return updateStudioOnPage(page, (studio) => {
    studio.tabs ||= {};
    const tab = (studio.tabs[feed] ||= { scene: emptyScene(150), promoCards: [], banners: [] });
    if (!tab.scene) tab.scene = emptyScene(150);
    updater(tab.scene, tab, studio);
  });
}

export function normalizeLayerOrder(layers: StudioLayer[]): StudioLayer[] {
  return layers.map((layer, index) => ({ ...layer, order: index }));
}

export function createStudioLayer(type: StudioLayerType, order: number, extra: Partial<StudioLayer> = {}): StudioLayer {
  const base: StudioLayer = {
    id: uid(type),
    name: type[0].toUpperCase() + type.slice(1).replace(/([A-Z])/g, ' $1'),
    type,
    order,
    x: 20,
    y: 20,
    width: 40,
    height: 30,
    rotation: 0,
    scale: 1,
    pointerEventsNone: type !== 'button' && type !== 'promoCard' && type !== 'banner',
    trackStartMs: 0,
    trackEndMs: 5000,
    style: { opacity: 1 },
  };

  switch (type) {
    case 'text':
      return { ...base, name: 'Headline Text', x: 15, y: 28, width: 70, height: 28, text: { en: 'FESTIVE DEALS', hi: 'खास ऑफ़र' }, style: { opacity: 1, color: '#FFD966', fontSize: 22, fontWeight: '900', textAlign: 'center', letterSpacing: 1 }, ...extra };
    case 'richText':
      return { ...base, name: 'Rich Text', x: 18, y: 30, width: 64, height: 26, richSpans: [{ text: 'FLAT ', color: '#FFFFFF', bold: true }, { text: '50% OFF', color: '#FFD966', bold: true, size: 22 }], style: { opacity: 1, fontSize: 16, textAlign: 'center' }, ...extra };
    case 'image':
    case 'animatedImage':
    case 'productImage':
      return { ...base, name: type === 'productImage' ? 'Product Image' : type === 'animatedImage' ? 'Animated Image' : 'Custom Image', x: 32, y: 18, width: 36, height: 58, fit: 'contain', emoji: type === 'productImage' ? '🍕' : '🖼️', ...extra };
    case 'lottie':
      return { ...base, name: 'Lottie Animation', x: 35, y: 15, width: 30, height: 60, lottieLoop: true, lottieSpeed: 1, lottieLoopCount: 0, ...extra };
    case 'icon':
      return { ...base, name: 'Icon', x: 42, y: 28, width: 16, height: 32, iconName: 'Sparkles', style: { opacity: 1, color: '#FFD966' }, ...extra };
    case 'svg':
      return { ...base, name: 'Vector Graphic', x: 4, y: 16, width: 22, height: 68, svg: STUDIO_VECTOR_ART.christmasTree, ...extra };
    case 'shape':
      return { ...base, name: 'Shape', x: 35, y: 25, width: 30, height: 42, shape: 'star', style: { opacity: 0.9, backgroundColor: '#FFD966', borderRadius: 12 }, ...extra };
    case 'sticker':
      return { ...base, name: 'Sticker', x: 70, y: 16, width: 18, height: 36, emoji: '🎁', ...extra };
    case 'button':
      return { ...base, name: 'CTA Button', x: 32, y: 66, width: 36, height: 22, interactive: true, pointerEventsNone: false, buttonLabel: { en: 'Explore Now' }, style: { opacity: 1, backgroundColor: '#FFD966', color: '#06262F', borderRadius: 99, fontSize: 12, fontWeight: '800', textAlign: 'center' }, action: { type: 'openAllOffers' }, ...extra };
    case 'background':
      return { ...base, name: 'Background', x: 0, y: 0, width: 100, height: 100, order: 0, style: { opacity: 1, backgroundColor: '#0B4F3F' }, ...extra };
    case 'gradient':
      return { ...base, name: 'Gradient Layer', x: 0, y: 0, width: 100, height: 100, order: 0, style: { opacity: 1, gradient: { type: 'linear', colors: ['#0B4F3F', '#06262F'], angle: 160 } }, ...extra };
    case 'decorative':
      return { ...base, name: 'Decorative Art', x: 74, y: 10, width: 20, height: 40, svg: STUDIO_VECTOR_ART.starCluster, ...extra };
    case 'offerBadge':
      return { ...base, name: 'Offer Badge', x: 66, y: 12, width: 28, height: 20, badgeText: { en: 'HOT DEAL' }, style: { opacity: 1, backgroundColor: '#EF4444', color: '#FFFFFF', borderRadius: 99, fontSize: 10, fontWeight: '900', textAlign: 'center' }, ...extra };
    case 'discountLabel':
      return { ...base, name: 'Discount Label', x: 25, y: 62, width: 50, height: 20, text: { en: 'UP TO 50% OFF' }, style: { opacity: 1, backgroundColor: '#FFD966', color: '#06262F', borderRadius: 99, fontSize: 11, fontWeight: '900', textAlign: 'center' }, ...extra };
    case 'banner':
      return { ...base, name: 'Mini Banner', x: 6, y: 62, width: 88, height: 28, text: { en: 'Extra 20% Off · Use LOCAL20' }, style: { opacity: 1, backgroundColor: '#13735C', color: '#FFFFFF', borderRadius: 12, fontSize: 12, fontWeight: '800', textAlign: 'center' }, interactive: true, pointerEventsNone: false, action: { type: 'openAllOffers' }, ...extra };
    case 'promoCard':
      return { ...base, name: 'Promo Card', x: 10, y: 16, width: 32, height: 68, text: { en: 'Deal Drop' }, priceText: '₹199', style: { opacity: 1, backgroundColor: '#13735C', color: '#FFFFFF', borderRadius: 14, fontSize: 12, fontWeight: '800', textAlign: 'center', borderColor: '#FFD966', borderWidth: 1 }, interactive: true, pointerEventsNone: false, action: { type: 'openAllOffers' }, ...extra };
    case 'imageSequence':
      return { ...base, name: 'Image Sequence', x: 30, y: 16, width: 40, height: 64, fit: 'contain', emoji: '🎞️', ...extra };
    case 'particles':
      return { ...base, name: 'Particle Effect', x: 0, y: 0, width: 100, height: 100, particles: { effect: 'snowfall', count: 24, speed: 1, color: '#FFFFFF', opacity: 0.85 }, ...extra };
    case 'group':
      return { ...base, name: 'Layer Group', x: 10, y: 10, width: 80, height: 80, ...extra };
    default:
      return { ...base, ...extra };
  }
}

export function moveLayerZ(layers: StudioLayer[], id: string, op: 'forward' | 'backward' | 'front' | 'back'): StudioLayer[] {
  const sorted = [...layers].sort((a, b) => a.order - b.order);
  const idx = sorted.findIndex((l) => l.id === id);
  if (idx === -1) return layers;
  const [item] = sorted.splice(idx, 1);
  if (op === 'forward') sorted.splice(Math.min(sorted.length, idx + 1), 0, item);
  else if (op === 'backward') sorted.splice(Math.max(0, idx - 1), 0, item);
  else if (op === 'front') sorted.push(item);
  else sorted.unshift(item);
  return normalizeLayerOrder(sorted);
}

export function reorderLayer(layers: StudioLayer[], fromId: string, toId: string): StudioLayer[] {
  const sorted = [...layers].sort((a, b) => a.order - b.order);
  const fromIdx = sorted.findIndex((l) => l.id === fromId);
  const toIdx = sorted.findIndex((l) => l.id === toId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return layers;
  const [item] = sorted.splice(fromIdx, 1);
  sorted.splice(toIdx, 0, item);
  return normalizeLayerOrder(sorted);
}

export function alignLayers(layers: StudioLayer[], selectedIds: string[], mode: 'left' | 'centerH' | 'right' | 'top' | 'centerV' | 'bottom'): StudioLayer[] {
  const sel = new Set(selectedIds);
  return layers.map((layer) => {
    if (!sel.has(layer.id) || layer.locked) return layer;
    switch (mode) {
      case 'left': return { ...layer, x: 0 };
      case 'centerH': return { ...layer, x: Number(((100 - layer.width) / 2).toFixed(2)) };
      case 'right': return { ...layer, x: Number((100 - layer.width).toFixed(2)) };
      case 'top': return { ...layer, y: 0 };
      case 'centerV': return { ...layer, y: Number(((100 - layer.height) / 2).toFixed(2)) };
      case 'bottom': return { ...layer, y: Number((100 - layer.height).toFixed(2)) };
      default: return layer;
    }
  });
}

export function distributeLayers(layers: StudioLayer[], selectedIds: string[], axis: 'horizontal' | 'vertical'): StudioLayer[] {
  const targets = layers.filter((l) => selectedIds.includes(l.id) && !l.locked).sort((a, b) => axis === 'horizontal' ? a.x - b.x : a.y - b.y);
  if (targets.length < 3) return layers;
  const first = targets[0];
  const last = targets[targets.length - 1];
  const updates = new Map<string, Partial<StudioLayer>>();
  if (axis === 'horizontal') {
    const start = first.x;
    const end = last.x + last.width;
    const totalW = targets.reduce((sum, l) => sum + l.width, 0);
    const gap = (end - start - totalW) / (targets.length - 1);
    let cursor = start;
    for (const l of targets) {
      updates.set(l.id, { x: Number(cursor.toFixed(2)) });
      cursor += l.width + gap;
    }
  } else {
    const start = first.y;
    const end = last.y + last.height;
    const totalH = targets.reduce((sum, l) => sum + l.height, 0);
    const gap = (end - start - totalH) / (targets.length - 1);
    let cursor = start;
    for (const l of targets) {
      updates.set(l.id, { y: Number(cursor.toFixed(2)) });
      cursor += l.height + gap;
    }
  }
  return layers.map((l) => updates.has(l.id) ? { ...l, ...updates.get(l.id) } : l);
}

export function snapValue(val: number, grid = 2, enabled = true): number {
  return enabled ? Math.round(val / grid) * grid : Number(val.toFixed(1));
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
