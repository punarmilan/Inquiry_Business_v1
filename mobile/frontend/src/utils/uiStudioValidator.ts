import {
  STUDIO_BANNER_PLACEMENTS,
  STUDIO_EASINGS,
  STUDIO_ELEMENT_ANIMATIONS,
  STUDIO_LAYER_TYPES,
  STUDIO_LIMITS,
  STUDIO_PARTICLE_EFFECTS,
  STUDIO_SCHEMA_VERSION,
  STUDIO_TEXT_ANIMATIONS,
  STUDIO_TRIGGERS,
  type StudioAction,
  type StudioBanner,
  type StudioLayer,
  type StudioPromoCard,
  type StudioScene,
  type UIStudioConfig,
} from '../types/uiStudio';
import { validHomeLink } from './uiHomeHeader';
import { isSafeSvg } from './uiSvg';

type Rec = Record<string, unknown>;
const isObj = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v)
  && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const has = (o: Rec, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const opt = (o: Rec, k: string, fn: (v: unknown) => boolean) => !has(o, k) || o[k] === undefined || fn(o[k]);
const inList = (v: unknown, list: readonly unknown[]) => list.includes(v);
const num = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const int = (v: unknown, min: number, max: number) => num(v, min, max) && Number.isSafeInteger(v);
const hex = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const id24 = (v: unknown) => typeof v === 'string' && /^[a-fA-F0-9]{24}$/.test(v);
const safeId = (v: unknown) => typeof v === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(v);
const safeStr = (v: unknown, max = 300) => typeof v === 'string' && v.length > 0 && v.length <= max
  && !/<\/?[a-z][^>]*>|javascript\s*:|vbscript\s*:|data\s*:|\{\{|\}\}/i.test(v);
const safeOptStr = (v: unknown, max = 300) => typeof v === 'string' && v.length <= max
  && !/<\/?[a-z][^>]*>|javascript\s*:|vbscript\s*:|data\s*:|\{\{|\}\}/i.test(v);
const localized = (v: unknown) => isObj(v) && Object.keys(v).every(k => k === 'en' || k === 'hi') && safeOptStr(v.en, 300) && (v.en as string).length > 0 && opt(v, 'hi', x => safeOptStr(x, 300));
const isoInstant = (v: unknown) => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v));

const FEEDS = ['all', 'popular', 'offers', 'nearby'] as const;
const TABS = [...FEEDS, 'offersTab', 'servicesTab', 'postTab', 'moreTab', 'profileTab'] as const;
const SHAPES = ['rect', 'roundedRect', 'circle', 'ellipse', 'pill', 'star', 'heart', 'triangle', 'diamond', 'burst', 'ribbon', 'line', 'ring'] as const;
const KF_PROPS = ['x', 'y', 'scale', 'rotation', 'opacity', 'color', 'width', 'height', 'pathProgress'] as const;
const BANNER_KINDS = ['static', 'animated', 'carousel', 'lottie', 'layered', 'coupon', 'discount', 'countdown'] as const;
const FONT_WEIGHTS = ['400', '500', '600', '700', '800', '900'] as const;
const FONT_FAMILIES = ['default', 'serif', 'monospace'] as const;

const validGradient = (v: unknown): boolean => isObj(v)
  && opt(v, 'type', x => x === 'linear' || x === 'radial')
  && Array.isArray(v.colors) && v.colors.length >= 2 && v.colors.length <= 5 && v.colors.every(hex)
  && opt(v, 'angle', x => num(x, 0, 360))
  && opt(v, 'locations', x => Array.isArray(x) && x.length === (v.colors as unknown[]).length && x.every(n => num(n, 0, 1)));

const validShadow = (v: unknown): boolean => isObj(v)
  && opt(v, 'color', hex) && opt(v, 'opacity', x => num(x, 0, 1))
  && opt(v, 'radius', x => num(x, 0, 40)) && opt(v, 'offsetX', x => num(x, -30, 30)) && opt(v, 'offsetY', x => num(x, -30, 30));

export const validStudioAction = (v: unknown): v is StudioAction => {
  if (!isObj(v) || typeof v.type !== 'string') return false;
  switch (v.type) {
    case 'none': case 'openSavedOffers': case 'openWallet': case 'openProfile':
    case 'openCreatePost': case 'openEvents': case 'openAllOffers': return true;
    case 'openOffer': return id24(v.offerId);
    case 'openBusiness': return id24(v.businessId);
    case 'openService': return opt(v, 'categoryId', id24) && opt(v, 'categoryName', x => safeStr(x, 80));
    case 'openCategory': return safeStr(v.category, 80);
    case 'openSearch': return opt(v, 'query', x => safeOptStr(x, 120));
    case 'openTab': return inList(v.tab, TABS);
    case 'applyFilter':
      return opt(v, 'quickFilter', x => inList(x, ['all', 'deals', 'budget']))
        && opt(v, 'category', x => safeStr(x, 80)) && opt(v, 'radiusKm', x => num(x, 0.1, 25));
    case 'applyCoupon': return typeof v.code === 'string' && /^[A-Z0-9_-]{3,24}$/i.test(v.code);
    case 'openUrl': return validHomeLink(v.url);
    case 'openCampaign': return typeof v.campaignIdentifier === 'string' && /^[a-z0-9][a-z0-9-]{2,79}$/.test(v.campaignIdentifier);
    default: return false;
  }
};

const validMotionPath = (v: unknown): boolean => isObj(v)
  && inList(v.mode, ['line', 'curved', 'circular', 'bezier'])
  && Array.isArray(v.points) && v.points.length >= 1 && v.points.length <= STUDIO_LIMITS.maxMotionPathPoints
  && v.points.every(p => isObj(p) && num(p.x, -50, 150) && num(p.y, -50, 150)
    && opt(p, 'cx1', x => num(x, -100, 200)) && opt(p, 'cy1', x => num(x, -100, 200))
    && opt(p, 'cx2', x => num(x, -100, 200)) && opt(p, 'cy2', x => num(x, -100, 200)))
  && opt(v, 'radius', x => num(x, 1, 80)) && opt(v, 'autoReverse', x => typeof x === 'boolean')
  && opt(v, 'loop', x => typeof x === 'boolean') && opt(v, 'followRotation', x => typeof x === 'boolean')
  && opt(v, 'speed', x => num(x, 0.1, 5)) && opt(v, 'closed', x => typeof x === 'boolean');

const validAnimation = (v: unknown): boolean => isObj(v)
  && safeId(v.id) && inList(v.kind, ['text', 'element', 'particle', 'path']) && safeStr(v.name, 60)
  && (v.kind === 'text' ? inList(v.name, STUDIO_TEXT_ANIMATIONS)
    : v.kind === 'element' ? inList(v.name, STUDIO_ELEMENT_ANIMATIONS)
      : v.kind === 'particle' ? inList(v.name, STUDIO_PARTICLE_EFFECTS)
        : v.name === 'motionPath')
  && int(v.durationMs, 100, STUDIO_LIMITS.maxTimelineDurationMs)
  && opt(v, 'delayMs', x => int(x, 0, STUDIO_LIMITS.maxTimelineDurationMs))
  && opt(v, 'speed', x => num(x, 0.1, 4))
  && opt(v, 'intensity', x => num(x, 0.1, 3))
  && opt(v, 'direction', x => inList(x, ['up', 'down', 'left', 'right', 'normal', 'reverse', 'alternate']))
  && opt(v, 'distance', x => num(x, 0, 240))
  && opt(v, 'angle', x => num(x, -360, 360))
  && opt(v, 'scaleAmount', x => num(x, 0.05, 3))
  && opt(v, 'particleCount', x => int(x, 1, STUDIO_LIMITS.maxParticles))
  && opt(v, 'color', hex) && opt(v, 'secondaryColor', hex) && opt(v, 'opacity', x => num(x, 0, 1))
  && opt(v, 'easing', x => inList(x, STUDIO_EASINGS))
  && opt(v, 'bezier', x => Array.isArray(x) && x.length === 4 && num(x[0], 0, 1) && num(x[1], -1, 2) && num(x[2], 0, 1) && num(x[3], -1, 2))
  && opt(v, 'loopCount', x => int(x, 0, 50))
  && opt(v, 'infinite', x => typeof x === 'boolean') && opt(v, 'reverse', x => typeof x === 'boolean')
  && opt(v, 'alternate', x => typeof x === 'boolean') && opt(v, 'paused', x => typeof x === 'boolean')
  && opt(v, 'trigger', x => inList(x, STUDIO_TRIGGERS))
  && opt(v, 'afterLayerId', safeId) && opt(v, 'afterAnimationId', safeId)
  && opt(v, 'atTimeMs', x => int(x, 0, STUDIO_LIMITS.maxTimelineDurationMs))
  && opt(v, 'path', validMotionPath);

const validKeyframe = (v: unknown): boolean => isObj(v)
  && safeId(v.id) && inList(v.property, KF_PROPS)
  && int(v.timeMs, 0, STUDIO_LIMITS.maxTimelineDurationMs)
  && (v.property === 'color' ? hex(v.value) : num(v.value, -500, 500))
  && opt(v, 'easing', x => inList(x, STUDIO_EASINGS));

const validLayerStyle = (v: unknown): boolean => isObj(v)
  && opt(v, 'opacity', x => num(x, 0, 1))
  && opt(v, 'backgroundColor', x => hex(x) || x === 'transparent')
  && opt(v, 'gradient', validGradient)
  && opt(v, 'borderColor', hex) && opt(v, 'borderWidth', x => num(x, 0, 16))
  && opt(v, 'borderStyle', x => inList(x, ['solid', 'dashed', 'dotted']))
  && opt(v, 'borderRadius', x => num(x, 0, 200))
  && opt(v, 'shadow', validShadow)
  && opt(v, 'padding', x => num(x, 0, 48)) && opt(v, 'paddingX', x => num(x, 0, 48)) && opt(v, 'paddingY', x => num(x, 0, 48))
  && opt(v, 'margin', x => num(x, 0, 48))
  && opt(v, 'color', hex) && opt(v, 'fontSize', x => num(x, 8, 96))
  && opt(v, 'fontWeight', x => inList(x, FONT_WEIGHTS))
  && opt(v, 'fontFamily', x => inList(x, FONT_FAMILIES))
  && opt(v, 'fontStyle', x => x === 'normal' || x === 'italic')
  && opt(v, 'textAlign', x => inList(x, ['left', 'center', 'right']))
  && opt(v, 'letterSpacing', x => num(x, -2, 16))
  && opt(v, 'lineHeight', x => num(x, 0.8, 3))
  && opt(v, 'textTransform', x => inList(x, ['none', 'uppercase', 'lowercase', 'capitalize']))
  && opt(v, 'textShadowColor', hex) && opt(v, 'textShadowRadius', x => num(x, 0, 24));

const validLayer = (v: unknown): v is StudioLayer => {
  if (!isObj(v) || !safeId(v.id) || !safeStr(v.name, 80) || !inList(v.type, STUDIO_LAYER_TYPES)) return false;
  if (!opt(v, 'parentId', safeId) || !int(v.order, -1000, 1000)) return false;
  if (!num(v.x, -100, 200) || !num(v.y, -100, 200) || !num(v.width, 1, 200) || !num(v.height, 1, 200)) return false;
  if (!opt(v, 'rotation', x => num(x, -360, 360)) || !opt(v, 'scale', x => num(x, 0.1, 5))) return false;
  if (!opt(v, 'hidden', x => typeof x === 'boolean') || !opt(v, 'locked', x => typeof x === 'boolean')) return false;
  if (!opt(v, 'interactive', x => typeof x === 'boolean') || !opt(v, 'pointerEventsNone', x => typeof x === 'boolean')) return false;
  if (!opt(v, 'accessibilityLabel', x => safeOptStr(x, 160))) return false;
  if (!opt(v, 'style', validLayerStyle)) return false;
  if (!opt(v, 'responsive', r => isObj(r) && opt(r, 'anchorX', x => inList(x, ['left', 'center', 'right', 'stretch'])) && opt(r, 'anchorY', x => inList(x, ['top', 'center', 'bottom', 'stretch'])) && opt(r, 'minWidth', x => num(x, 0, 600)) && opt(r, 'maxWidth', x => num(x, 0, 600)) && opt(r, 'keepAspect', x => typeof x === 'boolean') && opt(r, 'hideOnCompact', x => typeof x === 'boolean'))) return false;
  if (!opt(v, 'text', localized) || !opt(v, 'badgeText', localized) || !opt(v, 'buttonLabel', localized) || !opt(v, 'subtitle', localized)) return false;
  if (!opt(v, 'richSpans', arr => Array.isArray(arr) && arr.length <= 24 && arr.every(s => isObj(s) && safeOptStr(s.text, 120) && opt(s, 'color', hex) && opt(s, 'bold', x => typeof x === 'boolean') && opt(s, 'italic', x => typeof x === 'boolean') && opt(s, 'size', x => num(x, 8, 96)) && opt(s, 'highlight', hex)))) return false;
  if (!opt(v, 'rotatingTexts', arr => Array.isArray(arr) && arr.length <= 10 && arr.every(s => safeStr(s, 60)))) return false;
  if (!opt(v, 'countFrom', x => num(x, -1000000, 1000000)) || !opt(v, 'countTo', x => num(x, -1000000, 1000000))) return false;
  if (!opt(v, 'countPrefix', x => safeOptStr(x, 12)) || !opt(v, 'countSuffix', x => safeOptStr(x, 12))) return false;
  if (!opt(v, 'assetId', id24) || !opt(v, 'fit', x => inList(x, ['contain', 'cover', 'fill']))) return false;
  if (!opt(v, 'crop', c => isObj(c) && opt(c, 'zoom', x => num(x, 1, 4)) && opt(c, 'x', x => num(x, 0, 100)) && opt(c, 'y', x => num(x, 0, 100)))) return false;
  if (!opt(v, 'iconName', x => safeStr(x, 48)) || !opt(v, 'emoji', x => safeStr(x, 16))) return false;
  if (!opt(v, 'svg', isSafeSvg)) return false;
  if (!opt(v, 'shape', x => inList(x, SHAPES))) return false;
  if (!opt(v, 'priceText', x => safeOptStr(x, 24)) || !opt(v, 'originalPriceText', x => safeOptStr(x, 24))) return false;
  if (!opt(v, 'lottieSpeed', x => num(x, 0.25, 3)) || !opt(v, 'lottieLoop', x => typeof x === 'boolean') || !opt(v, 'lottieLoopCount', x => int(x, 0, 20))) return false;
  if (!opt(v, 'imageSequence', s => isObj(s)
    && inList(s.mode, ['slideshow', 'frames'])
    && Array.isArray(s.frames) && s.frames.length >= 1 && s.frames.length <= STUDIO_LIMITS.maxSequenceFrames
    && s.frames.every(f => isObj(f) && safeId(f.id) && id24(f.assetId) && opt(f, 'durationMs', x => int(x, 50, 10000)) && opt(f, 'label', x => safeOptStr(x, 40)))
    && opt(s, 'fps', x => num(x, 0.5, 24)) && opt(s, 'speed', x => num(x, 0.25, 4))
    && opt(s, 'loop', x => typeof x === 'boolean') && opt(s, 'reverse', x => typeof x === 'boolean') && opt(s, 'pingPong', x => typeof x === 'boolean')
    && opt(s, 'transition', x => inList(x, ['instant', 'crossfade', 'slide', 'zoom'])) && opt(s, 'transitionMs', x => int(x, 0, 2000))
    && opt(s, 'autoPlay', x => typeof x === 'boolean') && opt(s, 'transparentBg', x => typeof x === 'boolean'))) return false;
  if (!opt(v, 'particles', p => isObj(p)
    && inList(p.effect, STUDIO_PARTICLE_EFFECTS)
    && opt(p, 'count', x => int(x, 1, STUDIO_LIMITS.maxParticles))
    && opt(p, 'speed', x => num(x, 0.1, 4)) && opt(p, 'intensity', x => num(x, 0.1, 3))
    && opt(p, 'color', hex) && opt(p, 'secondaryColor', hex)
    && opt(p, 'opacity', x => num(x, 0.05, 1))
    && opt(p, 'direction', x => inList(x, ['up', 'down', 'left', 'right']))
    && opt(p, 'size', x => num(x, 0.4, 2.5))
    && opt(p, 'paused', x => typeof x === 'boolean'))) return false;
  if (!opt(v, 'animations', a => Array.isArray(a) && a.length <= STUDIO_LIMITS.maxAnimationsPerLayer && a.every(validAnimation))) return false;
  if (!opt(v, 'keyframes', k => Array.isArray(k) && k.length <= STUDIO_LIMITS.maxKeyframesPerTrack * 6 && k.every(validKeyframe))) return false;
  if (!opt(v, 'motionPath', validMotionPath)) return false;
  if (!opt(v, 'trackStartMs', x => int(x, 0, STUDIO_LIMITS.maxTimelineDurationMs))) return false;
  if (!opt(v, 'trackEndMs', x => int(x, 0, STUDIO_LIMITS.maxTimelineDurationMs))) return false;
  if (!opt(v, 'action', validStudioAction)) return false;
  if (!opt(v, 'visibility', vis => isObj(vis)
    && opt(vis, 'hideWhenReducedMotion', x => typeof x === 'boolean')
    && opt(vis, 'minWidth', x => int(x, 200, 1200))
    && opt(vis, 'maxWidth', x => int(x, 200, 1200))
    && opt(vis, 'platforms', p => Array.isArray(p) && p.every(x => x === 'android' || x === 'ios')))) return false;
  return true;
};

export const validStudioScene = (v: unknown): v is StudioScene => {
  if (!isObj(v)) return false;
  if (!int(v.height, STUDIO_LIMITS.minSceneHeight, STUDIO_LIMITS.maxSceneHeight)) return false;
  if (!int(v.durationMs, 500, STUDIO_LIMITS.maxTimelineDurationMs)) return false;
  if (!opt(v, 'aspectRatio', x => num(x, 0.3, 6))) return false;
  if (!opt(v, 'loop', x => typeof x === 'boolean') || !opt(v, 'autoPlay', x => typeof x === 'boolean')) return false;
  if (!opt(v, 'backgroundColor', x => hex(x) || x === 'transparent') || !opt(v, 'gradient', validGradient)) return false;
  if (!opt(v, 'backgroundAssetId', id24) || !opt(v, 'backgroundFit', x => x === 'cover' || x === 'contain')) return false;
  if (!opt(v, 'borderRadius', x => num(x, 0, 64)) || !opt(v, 'overflow', x => x === 'hidden' || x === 'visible')) return false;
  if (!Array.isArray(v.layers) || v.layers.length > STUDIO_LIMITS.maxLayersPerScene) return false;
  const ids = new Set<string>();
  for (const layer of v.layers) {
    if (!validLayer(layer) || ids.has(layer.id)) return false;
    ids.add(layer.id);
  }
  return true;
};

const validPromoCard = (v: unknown): v is StudioPromoCard => isObj(v)
  && safeId(v.id) && localized(v.title)
  && opt(v, 'subtitle', localized) && opt(v, 'discountBadge', localized) && opt(v, 'ctaLabel', localized)
  && opt(v, 'price', x => safeOptStr(x, 24)) && opt(v, 'originalPrice', x => safeOptStr(x, 24))
  && opt(v, 'backgroundColor', hex) && opt(v, 'gradient', validGradient) && opt(v, 'textColor', hex)
  && opt(v, 'borderRadius', x => num(x, 0, 40)) && opt(v, 'borderColor', hex) && opt(v, 'borderWidth', x => num(x, 0, 8))
  && opt(v, 'shadow', validShadow)
  && opt(v, 'width', x => int(x, 80, 380)) && opt(v, 'height', x => int(x, 60, 280))
  && opt(v, 'imageAssetId', id24) && opt(v, 'cutoutAssetId', id24) && opt(v, 'imageFit', x => x === 'cover' || x === 'contain')
  && opt(v, 'lottieAssetId', id24) && opt(v, 'lottieSpeed', x => num(x, 0.25, 3)) && opt(v, 'lottieLoopCount', x => int(x, 0, 10))
  && opt(v, 'scene', validStudioScene) && opt(v, 'action', validStudioAction)
  && opt(v, 'entranceAnimation', x => inList(x, STUDIO_ELEMENT_ANIMATIONS))
  && opt(v, 'continuousAnimation', x => inList(x, STUDIO_ELEMENT_ANIMATIONS))
  && opt(v, 'pressAnimation', x => inList(x, ['scale', 'bounce', 'pulse', 'opacity', 'none']))
  && opt(v, 'hidden', x => typeof x === 'boolean');

const validBanner = (v: unknown): v is StudioBanner => isObj(v)
  && safeId(v.id) && safeStr(v.name, 80)
  && inList(v.placement, STUDIO_BANNER_PLACEMENTS)
  && inList(v.kind, BANNER_KINDS)
  && opt(v, 'height', x => int(x, 40, 320))
  && opt(v, 'borderRadius', x => int(x, 0, 40))
  && opt(v, 'marginX', x => int(x, 0, 32)) && opt(v, 'marginY', x => int(x, 0, 32))
  && opt(v, 'backgroundColor', hex) && opt(v, 'gradient', validGradient) && opt(v, 'textColor', hex)
  && opt(v, 'assetId', id24) && opt(v, 'lottieAssetId', id24)
  && opt(v, 'title', localized) && opt(v, 'subtitle', localized) && opt(v, 'ctaLabel', localized)
  && opt(v, 'couponCode', x => typeof x === 'string' && /^[A-Z0-9_-]{3,24}$/i.test(x))
  && opt(v, 'discountText', localized)
  && opt(v, 'countdownEndsAt', isoInstant) && opt(v, 'countdownExpiredText', localized)
  && opt(v, 'slides', arr => Array.isArray(arr) && arr.length <= STUDIO_LIMITS.maxBannerSlides && arr.every(s => isObj(s) && safeId(s.id) && opt(s, 'assetId', id24) && opt(s, 'lottieAssetId', id24) && opt(s, 'title', localized) && opt(s, 'subtitle', localized) && opt(s, 'ctaLabel', localized) && opt(s, 'couponCode', x => typeof x === 'string' && /^[A-Z0-9_-]{3,24}$/i.test(x)) && opt(s, 'discountLabel', localized) && opt(s, 'backgroundColor', hex) && opt(s, 'gradient', validGradient) && opt(s, 'textColor', hex) && opt(s, 'action', validStudioAction)))
  && opt(v, 'autoPlay', x => typeof x === 'boolean') && opt(v, 'intervalMs', x => int(x, 1000, 15000))
  && opt(v, 'showDots', x => typeof x === 'boolean')
  && opt(v, 'scene', validStudioScene)
  && opt(v, 'animation', x => inList(x, STUDIO_ELEMENT_ANIMATIONS))
  && opt(v, 'action', validStudioAction)
  && opt(v, 'hidden', x => typeof x === 'boolean');

const validSectionStyle = (v: unknown): boolean => isObj(v)
  && opt(v, 'title', localized) && opt(v, 'subtitle', localized) && opt(v, 'viewAllLabel', localized)
  && opt(v, 'headingColor', hex) && opt(v, 'subtitleColor', hex)
  && opt(v, 'backgroundColor', hex) && opt(v, 'cardBackgroundColor', hex) && opt(v, 'cardBorderColor', hex)
  && opt(v, 'cardBorderRadius', x => int(x, 0, 32))
  && opt(v, 'viewAllColor', hex) && opt(v, 'viewAllBackground', hex)
  && opt(v, 'badgeBackground', hex) && opt(v, 'badgeColor', hex) && opt(v, 'accentColor', hex)
  && opt(v, 'hidden', x => typeof x === 'boolean');

export function isValidStudioConfig(value: unknown): value is UIStudioConfig {
  if (!isObj(value) || value.schemaVersion !== STUDIO_SCHEMA_VERSION) return false;
  if (!opt(value, 'activeTemplateId', x => typeof x === 'string' && x.length <= 80 && /^[a-zA-Z0-9_-]+$/.test(x))) return false;
  if (!opt(value, 'activeTemplateName', x => safeStr(x, 80))) return false;
  if (!opt(value, 'header', h => isObj(h)
    && opt(h, 'height', x => int(x, 40, 140))
    && opt(h, 'backgroundColor', hex) && opt(h, 'gradient', validGradient) && opt(h, 'backgroundAssetId', id24)
    && opt(h, 'textColor', hex) && opt(h, 'subTextColor', hex)
    && opt(h, 'locationIconName', x => safeStr(x, 48)) && opt(h, 'locationIconColor', hex)
    && opt(h, 'menuIconName', x => safeStr(x, 48)) && opt(h, 'menuIconColor', hex) && opt(h, 'menuBorderColor', hex)
    && opt(h, 'decorativeSvg', isSafeSvg) && opt(h, 'decorativeAssetId', id24)
    && opt(h, 'particleEffect', x => inList(x, STUDIO_PARTICLE_EFFECTS)) && opt(h, 'particleOpacity', x => num(x, 0.05, 1))
    && opt(h, 'festiveArtworkEmoji', x => safeOptStr(x, 12)))) return false;
  if (!opt(value, 'search', s => isObj(s)
    && opt(s, 'backgroundColor', hex) && opt(s, 'textColor', hex) && opt(s, 'placeholderColor', hex) && opt(s, 'borderColor', hex)
    && opt(s, 'borderRadius', x => int(x, 0, 40)) && opt(s, 'height', x => int(x, 36, 64))
    && opt(s, 'searchIconName', x => safeStr(x, 48)) && opt(s, 'searchIconColor', hex)
    && opt(s, 'micIconName', x => safeStr(x, 48)) && opt(s, 'micIconColor', hex)
    && opt(s, 'cameraIconName', x => safeStr(x, 48)) && opt(s, 'cameraIconColor', hex)
    && opt(s, 'showMic', x => typeof x === 'boolean') && opt(s, 'showCamera', x => typeof x === 'boolean')
    && opt(s, 'placeholderAnimation', x => inList(x, ['slide', 'fade', 'typewriter', 'static']))
    && opt(s, 'suggestions', arr => Array.isArray(arr) && arr.length <= STUDIO_LIMITS.maxSearchSuggestions && arr.every(x => safeStr(x, 60)))
    && opt(s, 'rotationIntervalMs', x => int(x, 1000, 15000))
    && opt(s, 'decorationEmoji', x => safeOptStr(x, 12)) && opt(s, 'decorationSvg', isSafeSvg))) return false;
  if (!opt(value, 'quickFilters', q => isObj(q)
    && opt(q, 'items', items => isObj(items) && Object.keys(items).every(k => inList(k, ['all', 'deals', 'budget'])) && Object.values(items).every(it => isObj(it) && opt(it, 'label', localized) && opt(it, 'iconName', x => safeStr(x, 48)) && opt(it, 'emoji', x => safeOptStr(x, 12)) && opt(it, 'iconAssetId', id24)))
    && opt(q, 'filterButtonIcon', x => safeStr(x, 48))
    && opt(q, 'activeColor', hex) && opt(q, 'inactiveColor', hex)
    && opt(q, 'activeBackground', hex) && opt(q, 'inactiveBackground', hex)
    && opt(q, 'indicatorColor', hex) && opt(q, 'indicatorStyle', x => inList(x, ['underline', 'pill', 'border']))
    && opt(q, 'selectionAnimation', x => inList(x, ['none', 'bounce', 'pulse', 'scale']))
    && opt(q, 'borderRadius', x => int(x, 0, 32)))) return false;
  if (!opt(value, 'tabs', tabs => isObj(tabs) && Object.keys(tabs).every(k => inList(k, FEEDS)) && Object.values(tabs).every(t => isObj(t)
    && opt(t, 'label', localized) && opt(t, 'emoji', x => safeOptStr(x, 16))
    && opt(t, 'iconAssetId', id24) && opt(t, 'lottieAssetId', id24)
    && opt(t, 'iconSize', x => int(x, 16, 48)) && opt(t, 'labelFontSize', x => int(x, 9, 18))
    && opt(t, 'labelFontWeight', x => inList(x, ['500', '600', '700', '800']))
    && opt(t, 'labelFontFamily', x => inList(x, FONT_FAMILIES))
    && opt(t, 'activeColor', hex) && opt(t, 'inactiveColor', hex)
    && opt(t, 'activeBackground', x => hex(x) || x === 'transparent') && opt(t, 'inactiveBackground', x => hex(x) || x === 'transparent')
    && opt(t, 'shape', x => inList(x, ['folder', 'pill', 'rounded', 'underline', 'card']))
    && opt(t, 'borderRadius', x => int(x, 0, 32)) && opt(t, 'borderColor', hex)
    && opt(t, 'activeIndicatorColor', hex) && opt(t, 'activeIndicatorStyle', x => inList(x, ['top', 'bottom', 'border', 'fill', 'none']))
    && opt(t, 'selectionAnimation', x => inList(x, ['none', 'bounce', 'pulse', 'scale', 'wiggle', 'spin', 'pop']))
    && opt(t, 'backgroundThemeColor', hex) && opt(t, 'backgroundGradient', validGradient)
    && opt(t, 'scene', validStudioScene)
    && opt(t, 'decorativeLayers', arr => Array.isArray(arr) && arr.length <= 20 && arr.every(validLayer))
    && opt(t, 'promoCards', arr => Array.isArray(arr) && arr.length <= STUDIO_LIMITS.maxPromoCardsPerTab && arr.every(validPromoCard))
    && opt(t, 'promoLayout', x => inList(x, ['horizontal', 'carousel', 'grid']))
    && opt(t, 'promoAutoPlay', x => typeof x === 'boolean') && opt(t, 'promoIntervalMs', x => int(x, 1500, 15000))
    && opt(t, 'promoShowDots', x => typeof x === 'boolean') && opt(t, 'hideDefaultShortcuts', x => typeof x === 'boolean')
    && opt(t, 'banners', arr => Array.isArray(arr) && arr.length <= STUDIO_LIMITS.maxBannersPerTab && arr.every(validBanner))))) return false;
  if (!opt(value, 'sections', sec => isObj(sec)
    && ['topOffers', 'nearYou', 'trending', 'categories', 'services', 'offerCard', 'businessCard', 'serviceCard'].every(k => opt(sec, k, validSectionStyle))
    && opt(sec, 'bottomNav', bn => isObj(bn) && ['backgroundColor', 'borderColor', 'activeColor', 'inactiveColor', 'centerButtonColor', 'centerButtonActiveColor', 'centerButtonTextColor', 'indicatorColor'].every(k => opt(bn, k, hex)))
    && opt(sec, 'refreshTintColor', hex) && opt(sec, 'refreshBackgroundColor', hex) && opt(sec, 'loadingAccentColor', hex)
    && opt(sec, 'emptyStateTitle', localized) && opt(sec, 'emptyStateSubtitle', localized) && opt(sec, 'emptyStateColor', hex) && opt(sec, 'emptyStateEmoji', x => safeOptStr(x, 12)))) return false;
  if (!opt(value, 'globalBanner', arr => Array.isArray(arr) && arr.length <= STUDIO_LIMITS.maxBannersPerTab && arr.every(validBanner))) return false;
  return true;
}

/** Collect every asset ID referenced anywhere inside a UIStudioConfig with its expected media category. */
export function collectStudioAssetRefs(studio: UIStudioConfig | undefined): Array<{ id: string; kind: 'image' | 'lottie' | 'any' }> {
  if (!studio) return [];
  const refs: Array<{ id: string; kind: 'image' | 'lottie' | 'any' }> = [];
  const push = (id: string | undefined, kind: 'image' | 'lottie' | 'any') => { if (id) refs.push({ id, kind }); };

  const scanScene = (scene?: StudioScene) => {
    if (!scene) return;
    push(scene.backgroundAssetId, 'image');
    for (const layer of scene.layers) scanLayer(layer);
  };
  const scanLayer = (layer: StudioLayer) => {
    if (layer.assetId) push(layer.assetId, layer.type === 'lottie' ? 'lottie' : 'any');
    if (layer.imageSequence?.frames) {
      for (const f of layer.imageSequence.frames) push(f.assetId, 'image');
    }
  };
  const scanBanner = (banner: StudioBanner) => {
    push(banner.assetId, 'image');
    push(banner.lottieAssetId, 'lottie');
    scanScene(banner.scene);
    for (const slide of banner.slides ?? []) {
      push(slide.assetId, 'image');
      push(slide.lottieAssetId, 'lottie');
    }
  };

  push(studio.header?.backgroundAssetId, 'image');
  push(studio.header?.decorativeAssetId, 'any');
  for (const item of Object.values(studio.quickFilters?.items ?? {})) push(item?.iconAssetId, 'image');
  for (const tab of Object.values(studio.tabs ?? {})) {
    if (!tab) continue;
    push(tab.iconAssetId, 'image');
    push(tab.lottieAssetId, 'lottie');
    scanScene(tab.scene);
    for (const layer of tab.decorativeLayers ?? []) scanLayer(layer);
    for (const card of tab.promoCards ?? []) {
      push(card.imageAssetId, 'image');
      push(card.cutoutAssetId, 'image');
      push(card.lottieAssetId, 'lottie');
      scanScene(card.scene);
    }
    for (const banner of tab.banners ?? []) scanBanner(banner);
  }
  for (const banner of studio.globalBanner ?? []) scanBanner(banner);
  return refs;
}

export function collectStudioAssetIds(studio: UIStudioConfig | undefined): string[] {
  return [...new Set(collectStudioAssetRefs(studio).map(r => r.id))];
}
