import type { StudioParticleConfig, StudioParticleEffect } from '../types/uiStudio';
import { clamp } from './uiMotion';

export type ParticleMeta = {
  id: StudioParticleEffect;
  label: string;
  defaultColor: string;
  defaultSecondary: string;
  defaultCount: number;
  emoji: string;
  category: 'weather' | 'festive' | 'ambient' | 'celebration';
};

export const PARTICLE_EFFECT_META: ParticleMeta[] = [
  { id: 'snowfall', label: 'Snowfall', defaultColor: '#FFFFFF', defaultSecondary: '#D8F3FF', defaultCount: 28, emoji: '❄️', category: 'weather' },
  { id: 'rain', label: 'Monsoon Rain', defaultColor: '#A5E3FF', defaultSecondary: '#5DBAE8', defaultCount: 32, emoji: '🌧️', category: 'weather' },
  { id: 'confetti', label: 'Confetti', defaultColor: '#FFD166', defaultSecondary: '#FF4D79', defaultCount: 28, emoji: '🎊', category: 'celebration' },
  { id: 'fireworks', label: 'Fireworks', defaultColor: '#FFE066', defaultSecondary: '#FF5C8D', defaultCount: 24, emoji: '🎆', category: 'celebration' },
  { id: 'sparkles', label: 'Sparkles', defaultColor: '#FFE699', defaultSecondary: '#FFFFFF', defaultCount: 22, emoji: '✨', category: 'ambient' },
  { id: 'floatingStars', label: 'Floating Stars', defaultColor: '#FFE27A', defaultSecondary: '#C8F4FF', defaultCount: 20, emoji: '⭐', category: 'ambient' },
  { id: 'fallingFlowers', label: 'Falling Flowers', defaultColor: '#FF9ECF', defaultSecondary: '#FFD166', defaultCount: 20, emoji: '🌸', category: 'festive' },
  { id: 'fallingLeaves', label: 'Falling Leaves', defaultColor: '#FF9248', defaultSecondary: '#86C96E', defaultCount: 18, emoji: '🍂', category: 'weather' },
  { id: 'floatingHearts', label: 'Floating Hearts', defaultColor: '#FF4D79', defaultSecondary: '#FF99B8', defaultCount: 18, emoji: '💖', category: 'celebration' },
  { id: 'floatingBalloons', label: 'Floating Balloons', defaultColor: '#FF6B6B', defaultSecondary: '#4ECDC4', defaultCount: 12, emoji: '🎈', category: 'celebration' },
  { id: 'diwaliLights', label: 'Diwali Lights', defaultColor: '#FFD166', defaultSecondary: '#FF8C42', defaultCount: 20, emoji: '🪔', category: 'festive' },
  { id: 'glowingParticles', label: 'Glowing Orbs', defaultColor: '#72F5E1', defaultSecondary: '#FFE299', defaultCount: 18, emoji: '💫', category: 'ambient' },
  { id: 'goldenDust', label: 'Golden Dust', defaultColor: '#F5C451', defaultSecondary: '#FFF3C4', defaultCount: 26, emoji: '🌟', category: 'ambient' },
  { id: 'movingClouds', label: 'Moving Clouds', defaultColor: '#FFFFFF', defaultSecondary: '#DCEFF5', defaultCount: 6, emoji: '☁️', category: 'weather' },
  { id: 'animatedGradients', label: 'Animated Gradient', defaultColor: '#0F766E', defaultSecondary: '#F59E0B', defaultCount: 4, emoji: '🌈', category: 'ambient' },
  { id: 'lightSweeps', label: 'Light Sweeps', defaultColor: '#FFFFFF', defaultSecondary: '#FFE699', defaultCount: 3, emoji: '🔦', category: 'ambient' },
  { id: 'holiParticles', label: 'Holi Colors', defaultColor: '#FF3D81', defaultSecondary: '#FFD600', defaultCount: 30, emoji: '🎨', category: 'festive' },
  { id: 'floatingCoins', label: 'Floating Coins', defaultColor: '#FFD166', defaultSecondary: '#D99B26', defaultCount: 16, emoji: '🪙', category: 'celebration' },
  { id: 'movingPatterns', label: 'Decorative Pattern', defaultColor: '#FFFFFF', defaultSecondary: '#FFD166', defaultCount: 18, emoji: '◆', category: 'ambient' },
];

export type DeterministicParticle = {
  id: number;
  startX: number; // 0..100
  startY: number; // 0..100
  driftX: number; // -20..20
  endY: number; // -20..120
  size: number; // px
  color: string;
  opacity: number;
  delayRatio: number; // 0..1
  durationRatio: number; // 0.6..1.5
  rotation: number;
  shape: 'circle' | 'rect' | 'star' | 'heart' | 'petal' | 'line' | 'cloud' | 'coin' | 'diamond' | 'bulb';
};

// Deterministic pseudo-random generator so web preview & mobile render identical balanced compositions
function seeded(seed: number) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function hexToRgba(hex: string): [number, number, number, number] {
  const clean = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#FFFFFF';
  return [
    parseInt(clean.slice(1, 3), 16) / 255,
    parseInt(clean.slice(3, 5), 16) / 255,
    parseInt(clean.slice(5, 7), 16) / 255,
    1,
  ];
}

export function getParticleMeta(effect: StudioParticleEffect): ParticleMeta {
  return PARTICLE_EFFECT_META.find(m => m.id === effect) ?? PARTICLE_EFFECT_META[0];
}

/** Generate bounded deterministic particle specs shared between web & mobile. */
export function buildParticles(config: StudioParticleConfig, maxCap = 60): DeterministicParticle[] {
  const meta = getParticleMeta(config.effect);
  const count = clamp(Math.round(config.count ?? meta.defaultCount), 1, maxCap);
  const primary = config.color || meta.defaultColor;
  const secondary = config.secondaryColor || meta.defaultSecondary;
  const baseOpacity = clamp(config.opacity ?? 0.85, 0.1, 1);
  const sizeMul = clamp(config.size ?? 1, 0.4, 2.5);
  const palette = config.effect === 'holiParticles'
    ? [primary, secondary, '#00D2D3', '#A55EEA', '#FF6B35', '#2ED573']
    : config.effect === 'confetti'
      ? [primary, secondary, '#4ECDC4', '#A78BFA', '#FFFFFF']
      : config.effect === 'fireworks'
        ? [primary, secondary, '#FFFFFF', '#72F5E1']
        : config.effect === 'floatingBalloons'
          ? [primary, secondary, '#FFD166', '#A78BFA', '#FF9ECF']
          : config.effect === 'fallingFlowers'
            ? [primary, secondary, '#FFF0F5', '#FF6B81']
            : config.effect === 'fallingLeaves'
              ? [primary, secondary, '#E07A5F', '#F2CC8F']
              : [primary, secondary];

  const shapeByEffect: Record<StudioParticleEffect, DeterministicParticle['shape']> = {
    snowfall: 'circle',
    rain: 'line',
    confetti: 'rect',
    fireworks: 'star',
    sparkles: 'star',
    floatingStars: 'star',
    fallingFlowers: 'petal',
    fallingLeaves: 'petal',
    floatingHearts: 'heart',
    floatingBalloons: 'circle',
    diwaliLights: 'bulb',
    glowingParticles: 'circle',
    goldenDust: 'circle',
    movingClouds: 'cloud',
    animatedGradients: 'circle',
    lightSweeps: 'rect',
    holiParticles: 'circle',
    floatingCoins: 'coin',
    movingPatterns: 'diamond',
  };

  return Array.from({ length: count }, (_, i) => {
    const r1 = seeded(i + 1);
    const r2 = seeded(i + 101);
    const r3 = seeded(i + 211);
    const r4 = seeded(i + 307);
    const rising = config.effect === 'floatingHearts'
      || config.effect === 'floatingBalloons'
      || config.effect === 'floatingCoins'
      || config.effect === 'goldenDust'
      || config.direction === 'up';
    const falling = config.effect === 'snowfall'
      || config.effect === 'rain'
      || config.effect === 'confetti'
      || config.effect === 'fallingFlowers'
      || config.effect === 'fallingLeaves'
      || config.effect === 'holiParticles'
      || config.direction === 'down';
    const horizontal = config.effect === 'movingClouds' || config.effect === 'lightSweeps' || config.effect === 'movingPatterns';

    const startX = horizontal ? -15 + r1 * 120 : 4 + r1 * 92;
    const startY = falling ? -12 - r2 * 25 : rising ? 105 + r2 * 20 : 8 + r2 * 84;
    const endY = falling ? 114 : rising ? -18 : startY + (r3 - 0.5) * 28;
    const driftX = horizontal ? 32 + r3 * 25 : config.effect === 'rain' ? -8 : (r3 - 0.5) * 24;
    const baseSize = config.effect === 'movingClouds' ? 44 + r4 * 26
      : config.effect === 'floatingBalloons' ? 16 + r4 * 10
        : config.effect === 'floatingCoins' ? 12 + r4 * 6
          : config.effect === 'diwaliLights' ? 7 + r4 * 5
            : config.effect === 'glowingParticles' ? 10 + r4 * 14
              : config.effect === 'rain' ? 2 + r4 * 1.5
                : 4 + r4 * 6;

    return {
      id: i,
      startX,
      startY,
      driftX,
      endY,
      size: Number((baseSize * sizeMul).toFixed(1)),
      color: palette[i % palette.length],
      opacity: Number((baseOpacity * (0.55 + r4 * 0.45)).toFixed(2)),
      delayRatio: Number(r2.toFixed(3)),
      durationRatio: Number((0.7 + r3 * 0.7).toFixed(3)),
      rotation: Math.round((r1 - 0.5) * 180),
      shape: shapeByEffect[config.effect],
    };
  });
}

/** Generate a self-contained Lottie JSON object for particle layers so mobile can run 100% natively on UI thread when desired. */
export function buildParticleLottie(config: StudioParticleConfig, width = 360, height = 160) {
  const fixed = (k: unknown) => ({ a: 0, k });
  const kf = (t: number, s: number[]) => ({ t, s, i: { x: 0.5, y: 1 }, o: { x: 0.5, y: 0 } });
  const particles = buildParticles(config, 32);
  const totalFrames = 120;

  const layers = particles.map((pt, index) => {
    const startFrame = Math.round(pt.delayRatio * 40);
    const span = Math.round(clamp(75 * pt.durationRatio / (config.speed || 1), 35, 110));
    const sx = (pt.startX / 100) * width;
    const sy = (pt.startY / 100) * height;
    const ex = ((pt.startX + pt.driftX) / 100) * width;
    const ey = (pt.endY / 100) * height;
    const rgba = hexToRgba(pt.color);

    const shape = pt.shape === 'rect'
      ? { ty: 'rc', p: fixed([0, 0]), s: fixed([pt.size, pt.size * 1.6]), r: fixed(1) }
      : pt.shape === 'line'
        ? { ty: 'rc', p: fixed([0, 0]), s: fixed([Math.max(1.5, pt.size * 0.4), pt.size * 5]), r: fixed(1) }
        : pt.shape === 'star' || pt.shape === 'diamond'
          ? {
              ty: 'sh',
              ks: fixed({
                v: [[0, -pt.size], [pt.size * 0.35, -pt.size * 0.35], [pt.size, 0], [pt.size * 0.35, pt.size * 0.35], [0, pt.size], [-pt.size * 0.35, pt.size * 0.35], [-pt.size, 0], [-pt.size * 0.35, -pt.size * 0.35]],
                i: Array(8).fill([0, 0]),
                o: Array(8).fill([0, 0]),
                c: true,
              }),
            }
          : { ty: 'el', p: fixed([0, 0]), s: fixed([pt.size, pt.size]) };

    const isStaticGlow = config.effect === 'sparkles' || config.effect === 'diwaliLights' || config.effect === 'floatingStars';
    const opacityTrack = isStaticGlow
      ? { a: 1, k: [kf(startFrame, [15]), kf(startFrame + Math.round(span * 0.4), [Math.round(pt.opacity * 100)]), kf(startFrame + span, [15])] }
      : { a: 1, k: [kf(startFrame, [0]), kf(startFrame + 8, [Math.round(pt.opacity * 100)]), kf(startFrame + span - 10, [Math.round(pt.opacity * 80)]), kf(startFrame + span, [0])] };

    return {
      ty: 4,
      ind: index + 1,
      nm: `P${index}`,
      ip: startFrame,
      op: Math.min(totalFrames + 40, startFrame + span),
      st: 0,
      sr: 1,
      ks: {
        a: fixed([0, 0, 0]),
        s: isStaticGlow
          ? { a: 1, k: [kf(startFrame, [65, 65, 100]), kf(startFrame + Math.round(span / 2), [120, 120, 100]), kf(startFrame + span, [65, 65, 100])] }
          : fixed([100, 100, 100]),
        p: isStaticGlow
          ? fixed([sx, Math.max(8, Math.min(height - 8, (pt.endY / 100) * height)), 0])
          : { a: 1, k: [kf(startFrame, [sx, sy, 0]), kf(startFrame + span, [ex, ey, 0])] },
        r: { a: 1, k: [kf(startFrame, [0]), kf(startFrame + span, [pt.rotation * 2])] },
        o: opacityTrack,
      },
      shapes: [
        shape,
        { ty: 'fl', c: fixed(rgba), o: fixed(100), r: 1 },
      ],
    };
  });

  return {
    v: '5.7.4',
    fr: 30,
    ip: 0,
    op: totalFrames,
    w: width,
    h: height,
    assets: [],
    layers,
  };
}
