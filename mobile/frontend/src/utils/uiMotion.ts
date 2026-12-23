import type {
  StudioEasing,
  StudioKeyframe,
  StudioKeyframeProperty,
  StudioMotionPath,
} from '../types/uiStudio';

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function cubicBezierAt(t: number, p1x: number, p1y: number, p2x: number, p2y: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const cx = 3 * p1x;
  const bx = 3 * (p2x - p1x) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * p1y;
  const by = 3 * (p2y - p1y) - cy;
  const ay = 1 - cy - by;
  const sampleX = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sampleY = (u: number) => ((ay * u + by) * u + cy) * u;
  const slopeX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;
  let u = t;
  for (let i = 0; i < 6; i += 1) {
    const err = sampleX(u) - t;
    if (Math.abs(err) < 1e-5) break;
    const d = slopeX(u);
    if (Math.abs(d) < 1e-5) break;
    u -= err / d;
  }
  return clamp(sampleY(clamp(u, 0, 1)), -0.35, 1.35);
}

export function evaluateEasing(t: number, easing: StudioEasing = 'easeOut', bezier?: [number, number, number, number]): number {
  const x = clamp(t, 0, 1);
  switch (easing) {
    case 'linear': return x;
    case 'easeIn': return x * x;
    case 'easeOut': return 1 - (1 - x) * (1 - x);
    case 'easeInOut': return x < 0.5 ? 2 * x * x : 1 - ((-2 * x + 2) ** 2) / 2;
    case 'easeOutCubic': return 1 - (1 - x) ** 3;
    case 'easeInOutCubic': return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2;
    case 'cubicBezier': {
      const [a, b, c, d] = bezier ?? [0.22, 1, 0.36, 1];
      return cubicBezierAt(x, a, b, c, d);
    }
    case 'bounce': {
      const n1 = 7.5625;
      const d1 = 2.75;
      if (x < 1 / d1) return n1 * x * x;
      if (x < 2 / d1) { const k = x - 1.5 / d1; return n1 * k * k + 0.75; }
      if (x < 2.5 / d1) { const k = x - 2.25 / d1; return n1 * k * k + 0.9375; }
      const k = x - 2.625 / d1;
      return n1 * k * k + 0.984375;
    }
    case 'elastic': {
      if (x === 0 || x === 1) return x;
      const c4 = (2 * Math.PI) / 3;
      return 2 ** (-10 * x) * Math.sin((x * 10 - 0.75) * c4) + 1;
    }
    case 'spring':
      return 1 - Math.exp(-6 * x) * Math.cos(8 * x);
    default:
      return x;
  }
}

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function interpolateColor(from: string, to: string, t: number): string {
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  if (!a || !b) return t < 0.5 ? from : to;
  return rgbToHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}

/** Evaluate a keyframe track at a given timeline timestamp (ms). */
export function evaluateKeyframes(
  keyframes: StudioKeyframe[] | undefined,
  property: StudioKeyframeProperty,
  timeMs: number,
  fallback: number | string,
): number | string {
  if (!keyframes?.length) return fallback;
  const track = keyframes.filter(k => k.property === property).sort((a, b) => a.timeMs - b.timeMs);
  if (!track.length) return fallback;
  if (timeMs <= track[0].timeMs) return track[0].value;
  if (timeMs >= track[track.length - 1].timeMs) return track[track.length - 1].value;

  for (let i = 0; i < track.length - 1; i += 1) {
    const start = track[i];
    const end = track[i + 1];
    if (timeMs >= start.timeMs && timeMs <= end.timeMs) {
      const span = end.timeMs - start.timeMs;
      const rawT = span <= 0 ? 1 : (timeMs - start.timeMs) / span;
      const t = evaluateEasing(rawT, end.easing ?? start.easing ?? 'easeInOut');
      if (property === 'color' && typeof start.value === 'string' && typeof end.value === 'string') {
        return interpolateColor(start.value, end.value, t);
      }
      if (typeof start.value === 'number' && typeof end.value === 'number') {
        return start.value + (end.value - start.value) * t;
      }
      return t < 0.5 ? start.value : end.value;
    }
  }
  return fallback;
}

export type PathSample = { x: number; y: number; angleDeg: number };

/** Sample a point & tangent angle along straight, curved, circular or cubic bezier paths. Coordinates are 0..100 normalized. */
export function sampleMotionPath(path: StudioMotionPath, progress: number): PathSample {
  const pts = path.points;
  if (!pts.length) return { x: 50, y: 50, angleDeg: 0 };
  const tRaw = path.autoReverse
    ? (progress % 2 <= 1 ? progress % 1 : 1 - (progress % 1))
    : path.loop
      ? ((progress % 1) + 1) % 1
      : clamp(progress, 0, 1);

  if (path.mode === 'circular') {
    const center = pts[0];
    const r = path.radius ?? 18;
    const angle = tRaw * Math.PI * 2;
    const x = center.x + Math.cos(angle) * r;
    const y = center.y + Math.sin(angle) * r;
    return { x, y, angleDeg: (angle * 180) / Math.PI + 90 };
  }

  if (pts.length === 1) return { x: pts[0].x, y: pts[0].y, angleDeg: 0 };

  const segments = path.closed && pts.length > 2 ? pts.length : pts.length - 1;
  const scaled = tRaw * segments;
  const segIndex = Math.min(segments - 1, Math.floor(scaled));
  const localT = clamp(scaled - segIndex, 0, 1);
  const p0 = pts[segIndex];
  const p1 = pts[(segIndex + 1) % pts.length];

  const evalSeg = (u: number): { x: number; y: number } => {
    if (path.mode === 'line') {
      return { x: p0.x + (p1.x - p0.x) * u, y: p0.y + (p1.y - p0.y) * u };
    }
    if (path.mode === 'curved') {
      const cx = p0.cx1 ?? (p0.x + p1.x) / 2;
      const cy = p0.cy1 ?? Math.min(p0.y, p1.y) - 18;
      const inv = 1 - u;
      return {
        x: inv * inv * p0.x + 2 * inv * u * cx + u * u * p1.x,
        y: inv * inv * p0.y + 2 * inv * u * cy + u * u * p1.y,
      };
    }
    // cubic bezier
    const c1x = p0.cx1 ?? p0.x + (p1.x - p0.x) * 0.33;
    const c1y = p0.cy1 ?? p0.y - 12;
    const c2x = p0.cx2 ?? p0.x + (p1.x - p0.x) * 0.66;
    const c2y = p0.cy2 ?? p1.y + 12;
    const inv = 1 - u;
    return {
      x: inv * inv * inv * p0.x + 3 * inv * inv * u * c1x + 3 * inv * u * u * c2x + u * u * u * p1.x,
      y: inv * inv * inv * p0.y + 3 * inv * inv * u * c1y + 3 * inv * u * u * c2y + u * u * u * p1.y,
    };
  };

  const pos = evalSeg(localT);
  const ahead = evalSeg(Math.min(1, localT + 0.02));
  const dx = ahead.x - pos.x;
  const dy = ahead.y - pos.y;
  const angleDeg = Math.hypot(dx, dy) > 1e-4 ? (Math.atan2(dy, dx) * 180) / Math.PI : 0;
  return { x: pos.x, y: pos.y, angleDeg };
}

/** Generate an SVG path `d` string in a given pixel box for previewing/editing motion paths. */
export function motionPathToSvgD(path: StudioMotionPath, width: number, height: number): string {
  const pts = path.points;
  if (!pts.length) return '';
  const px = (x: number) => ((x / 100) * width).toFixed(1);
  const py = (y: number) => ((y / 100) * height).toFixed(1);
  if (path.mode === 'circular') {
    const c = pts[0];
    const rx = ((path.radius ?? 18) / 100) * width;
    const ry = ((path.radius ?? 18) / 100) * height;
    const cx = (c.x / 100) * width;
    const cy = (c.y / 100) * height;
    return `M ${(cx + rx).toFixed(1)} ${cy.toFixed(1)} A ${rx.toFixed(1)} ${ry.toFixed(1)} 0 1 0 ${(cx - rx).toFixed(1)} ${cy.toFixed(1)} A ${rx.toFixed(1)} ${ry.toFixed(1)} 0 1 0 ${(cx + rx).toFixed(1)} ${cy.toFixed(1)}`;
  }
  if (pts.length === 1) return '';
  let d = `M ${px(pts[0].x)} ${py(pts[0].y)}`;
  const segments = path.closed && pts.length > 2 ? pts.length : pts.length - 1;
  for (let i = 0; i < segments; i += 1) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % pts.length];
    if (path.mode === 'line') {
      d += ` L ${px(p1.x)} ${py(p1.y)}`;
    } else if (path.mode === 'curved') {
      const cx = p0.cx1 ?? (p0.x + p1.x) / 2;
      const cy = p0.cy1 ?? Math.min(p0.y, p1.y) - 18;
      d += ` Q ${px(cx)} ${py(cy)} ${px(p1.x)} ${py(p1.y)}`;
    } else {
      const c1x = p0.cx1 ?? p0.x + (p1.x - p0.x) * 0.33;
      const c1y = p0.cy1 ?? p0.y - 12;
      const c2x = p0.cx2 ?? p0.x + (p1.x - p0.x) * 0.66;
      const c2y = p0.cy2 ?? p1.y + 12;
      d += ` C ${px(c1x)} ${py(c1y)} ${px(c2x)} ${py(c2y)} ${px(p1.x)} ${py(p1.y)}`;
    }
  }
  return d;
}

/** Generate uniform interpolation lookup samples for native-driver Animated motion paths. */
export function buildMotionPathTables(path: StudioMotionPath, steps = 25) {
  const inputRange: number[] = [];
  const x: number[] = [];
  const y: number[] = [];
  const rotate: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    const sample = sampleMotionPath({ ...path, autoReverse: false, loop: false }, u);
    inputRange.push(u);
    x.push(sample.x);
    y.push(sample.y);
    rotate.push(sample.angleDeg);
  }
  return { inputRange, x, y, rotate };
}

/** Format a remaining countdown duration cleanly (DD:HH:MM:SS or HH:MM:SS). */
export function formatCountdown(targetIso: string | undefined, nowMs = Date.now()) {
  if (!targetIso) return { expired: true, text: '00:00:00', days: 0, hours: 0, minutes: 0, seconds: 0 };
  const target = Date.parse(targetIso);
  if (!Number.isFinite(target) || target <= nowMs) {
    return { expired: true, text: '00:00:00', days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const totalSec = Math.floor((target - nowMs) / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    expired: false,
    days,
    hours,
    minutes,
    seconds,
    text: days > 0 ? `${days}d ${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
  };
}

/** Split text into graphemes/letters cleanly for letter-by-letter animations (Hindi/emoji safe). */
export function splitGraphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const seg = new (Intl as unknown as { Segmenter: new (loc?: string, opts?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter(undefined, { granularity: 'grapheme' });
    return [...seg.segment(text)].map(item => item.segment);
  }
  return Array.from(text);
}

/** Evaluate deterministic transform deltas for a single preset animation at progress 0..1. */
export type TransformDelta = {
  translateX: number;
  translateY: number;
  scaleX: number;
  scaleY: number;
  rotateDeg: number;
  opacity: number;
};

export function evaluateElementPreset(
  name: string,
  progress: number,
  options: { intensity?: number; distance?: number; angle?: number; scaleAmount?: number } = {},
): TransformDelta {
  const p = clamp(progress, 0, 1);
  const intensity = options.intensity ?? 1;
  const dist = (options.distance ?? 18) * intensity;
  const angle = (options.angle ?? 12) * intensity;
  const scaleAmt = options.scaleAmount ?? 0.14 * intensity;
  const wave = Math.sin(p * Math.PI * 2);
  const pulse = (1 - Math.cos(p * Math.PI * 2)) / 2;

  const base: TransformDelta = { translateX: 0, translateY: 0, scaleX: 1, scaleY: 1, rotateDeg: 0, opacity: 1 };
  switch (name) {
    case 'bounce': return { ...base, translateY: -Math.abs(wave) * dist * 0.8 };
    case 'jump': return { ...base, translateY: -Math.pow(Math.sin(p * Math.PI), 0.7) * dist * 1.4, scaleY: 1 + wave * 0.06, scaleX: 1 - wave * 0.05 };
    case 'float': return { ...base, translateY: wave * dist * 0.55 };
    case 'breathe': return { ...base, scaleX: 1 + pulse * scaleAmt, scaleY: 1 + pulse * scaleAmt };
    case 'pulse': return { ...base, scaleX: 1 + Math.abs(wave) * scaleAmt, scaleY: 1 + Math.abs(wave) * scaleAmt };
    case 'shake': return { ...base, translateX: Math.sin(p * Math.PI * 8) * dist * 0.45 * (1 - p * 0.3) };
    case 'wiggle': return { ...base, rotateDeg: Math.sin(p * Math.PI * 6) * angle * (1 - p * 0.25) };
    case 'swing': return { ...base, rotateDeg: wave * angle };
    case 'rotate': return { ...base, rotateDeg: wave * angle };
    case 'spin': return { ...base, rotateDeg: p * 360 };
    case 'orbit': return { ...base, translateX: Math.cos(p * Math.PI * 2) * dist, translateY: Math.sin(p * Math.PI * 2) * dist * 0.65 };
    case 'wave': return { ...base, translateY: wave * dist * 0.45, rotateDeg: Math.cos(p * Math.PI * 2) * angle * 0.6 };
    case 'flip': return { ...base, scaleX: Math.cos(p * Math.PI * 2) };
    case 'fadeIn': return { ...base, opacity: evaluateEasing(p, 'easeOut') };
    case 'fadeOut': return { ...base, opacity: 1 - evaluateEasing(p, 'easeIn') };
    case 'zoomIn': { const e = evaluateEasing(p, 'easeOutCubic'); return { ...base, scaleX: 0.4 + 0.6 * e, scaleY: 0.4 + 0.6 * e, opacity: e }; }
    case 'zoomOut': { const e = evaluateEasing(p, 'easeIn'); return { ...base, scaleX: 1 + 0.5 * e, scaleY: 1 + 0.5 * e, opacity: 1 - e }; }
    case 'pop': { const e = evaluateEasing(p, 'spring'); return { ...base, scaleX: 0.5 + 0.5 * e, scaleY: 0.5 + 0.5 * e, opacity: Math.min(1, p * 2.5) }; }
    case 'elastic': { const e = evaluateEasing(p, 'elastic'); return { ...base, scaleX: 0.65 + 0.35 * e, scaleY: 0.65 + 0.35 * e }; }
    case 'drop': { const e = evaluateEasing(p, 'bounce'); return { ...base, translateY: -dist * 2.2 * (1 - e), opacity: Math.min(1, p * 3) }; }
    case 'slideUp': { const e = evaluateEasing(p, 'easeOutCubic'); return { ...base, translateY: dist * 1.4 * (1 - e), opacity: e }; }
    case 'slideDown': { const e = evaluateEasing(p, 'easeOutCubic'); return { ...base, translateY: -dist * 1.4 * (1 - e), opacity: e }; }
    case 'slideLeft': { const e = evaluateEasing(p, 'easeOutCubic'); return { ...base, translateX: dist * 1.4 * (1 - e), opacity: e }; }
    case 'slideRight': { const e = evaluateEasing(p, 'easeOutCubic'); return { ...base, translateX: -dist * 1.4 * (1 - e), opacity: e }; }
    case 'shine': return { ...base, opacity: 0.82 + 0.18 * pulse };
    case 'blurReveal': { const e = evaluateEasing(p, 'easeOut'); return { ...base, opacity: e, scaleX: 1.08 - 0.08 * e, scaleY: 1.08 - 0.08 * e }; }
    default: return base;
  }
}

export const TEXT_ANIMATION_META: Array<{ id: string; label: string; group: 'entrance' | 'loop' | 'special' }> = [
  { id: 'typewriter', label: 'Typewriter', group: 'entrance' },
  { id: 'letterByLetter', label: 'Letter by letter', group: 'entrance' },
  { id: 'wordByWord', label: 'Word by word', group: 'entrance' },
  { id: 'charBounce', label: 'Character bounce', group: 'loop' },
  { id: 'charWave', label: 'Character wave', group: 'loop' },
  { id: 'fadeIn', label: 'Fade in', group: 'entrance' },
  { id: 'fadeOut', label: 'Fade out', group: 'special' },
  { id: 'slideUp', label: 'Slide up', group: 'entrance' },
  { id: 'slideDown', label: 'Slide down', group: 'entrance' },
  { id: 'slideLeft', label: 'Slide left', group: 'entrance' },
  { id: 'slideRight', label: 'Slide right', group: 'entrance' },
  { id: 'scaleIn', label: 'Scale in', group: 'entrance' },
  { id: 'scaleOut', label: 'Scale out', group: 'special' },
  { id: 'glow', label: 'Glow', group: 'loop' },
  { id: 'shimmer', label: 'Shimmer', group: 'loop' },
  { id: 'sparkle', label: 'Sparkle', group: 'loop' },
  { id: 'gradientMove', label: 'Gradient flow', group: 'loop' },
  { id: 'textReveal', label: 'Text reveal', group: 'entrance' },
  { id: 'staggered', label: 'Staggered', group: 'entrance' },
  { id: 'countUp', label: 'Counting numbers', group: 'special' },
  { id: 'rotatingWords', label: 'Rotating words', group: 'loop' },
];

export const ELEMENT_ANIMATION_META: Array<{ id: string; label: string; group: 'entrance' | 'loop' | 'attention' }> = [
  { id: 'float', label: 'Floating', group: 'loop' },
  { id: 'breathe', label: 'Breathing', group: 'loop' },
  { id: 'bounce', label: 'Bounce', group: 'loop' },
  { id: 'pulse', label: 'Pulse', group: 'loop' },
  { id: 'rotate', label: 'Gentle rotate', group: 'loop' },
  { id: 'spin', label: 'Spin', group: 'loop' },
  { id: 'swing', label: 'Swing', group: 'loop' },
  { id: 'wave', label: 'Wave', group: 'loop' },
  { id: 'orbit', label: 'Orbit', group: 'loop' },
  { id: 'shake', label: 'Shake', group: 'attention' },
  { id: 'wiggle', label: 'Wiggle', group: 'attention' },
  { id: 'pop', label: 'Pop', group: 'entrance' },
  { id: 'elastic', label: 'Elastic', group: 'entrance' },
  { id: 'flip', label: 'Flip', group: 'attention' },
  { id: 'drop', label: 'Drop', group: 'entrance' },
  { id: 'jump', label: 'Jump', group: 'attention' },
  { id: 'zoomIn', label: 'Zoom in', group: 'entrance' },
  { id: 'zoomOut', label: 'Zoom out', group: 'entrance' },
  { id: 'fadeIn', label: 'Fade in', group: 'entrance' },
  { id: 'slideUp', label: 'Slide up', group: 'entrance' },
  { id: 'slideDown', label: 'Slide down', group: 'entrance' },
  { id: 'slideLeft', label: 'Slide left', group: 'entrance' },
  { id: 'slideRight', label: 'Slide right', group: 'entrance' },
  { id: 'shine', label: 'Shine', group: 'loop' },
  { id: 'blurReveal', label: 'Soft reveal', group: 'entrance' },
];
