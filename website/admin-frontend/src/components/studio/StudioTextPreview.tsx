import { useMemo, type CSSProperties } from 'react';
import type { StudioLayer, StudioAnimationSpec } from '../../../../../mobile/frontend/src/types/uiStudio';
import { evaluateEasing, splitGraphemes } from '../../../../../mobile/frontend/src/utils/uiMotion';

function motion(anim: StudioAnimationSpec, ratio: number): CSSProperties {
  const p = evaluateEasing(ratio, anim.easing, anim.bezier);
  const offset = (anim.distance ?? 18) * (1 - p);
  const wave = Math.sin(Math.PI * p);
  switch (anim.name) {
    case 'fadeIn': return { opacity: p };
    case 'fadeOut': return { opacity: 1 - p };
    case 'slideUp': case 'slideDown':
      return { opacity: p, transform: 'translateY(' + (anim.name === 'slideUp' ? offset : -offset) + 'px)' };
    case 'slideLeft': case 'slideRight':
      return { opacity: p, transform: 'translateX(' + (anim.name === 'slideLeft' ? offset : -offset) + 'px)' };
    case 'scaleIn': return { opacity: p, transform: 'scale(' + (0.65 + p * 0.35) + ')' };
    case 'scaleOut': return { opacity: 1 - p * 0.8, transform: 'scale(' + (1 + p * 0.35) + ')' };
    case 'textReveal': return { opacity: p, transform: 'scaleY(' + (0.1 + p * 0.9) + ')' };
    case 'charBounce': return { transform: 'translateY(' + (-6 * wave) + 'px)' };
    case 'charWave': return { transform: 'translateY(' + (6 * wave - 3) + 'px) rotate(' + (4 * wave - 2) + 'deg)' };
    case 'sparkle': case 'glow': return { opacity: 0.78 + wave * 0.22, textShadow: '0 0 ' + (12 * wave) + 'px currentColor' };
    case 'shimmer': case 'gradientMove':
      return { backgroundImage: 'linear-gradient(110deg,currentColor 35%,#fff 50%,currentColor 65%)',
        backgroundSize: '300% 100%', backgroundPosition: (p * 100) + '% 0', backgroundClip: 'text', WebkitTextFillColor: 'transparent' };
    default: return {};
  }
}

export function StudioTextPreview({ layer, locale, playheadMs }: {
  layer: StudioLayer; locale: 'en' | 'hi'; playheadMs: number;
}) {
  const st = layer.style ?? {};
  const label = layer.type === 'button'
    ? (layer.buttonLabel?.[locale] || layer.buttonLabel?.en || 'Button')
    : layer.type === 'offerBadge'
      ? (layer.badgeText?.[locale] || layer.badgeText?.en || 'DEAL')
      : (layer.text?.[locale] || layer.text?.en || '');
  const textAnim = layer.animations?.find(a => a.kind === 'text' && !a.paused);
  const elapsed = Math.max(0, playheadMs - (textAnim?.delayMs ?? 0));
  const cycles = elapsed / Math.max(100, textAnim?.durationMs ?? 1400);
  const ratio = textAnim?.infinite ? 1 - Math.abs(1 - cycles % 2) : Math.min(1, cycles);
  const displayText = useMemo(() => {
    if (!textAnim) return label;
    if (textAnim.name === 'typewriter' || textAnim.name === 'letterByLetter' || textAnim.name === 'staggered') {
      const g = splitGraphemes(label);
      return g.slice(0, Math.ceil(g.length * ratio)).join('') + (textAnim.name === 'typewriter' && ratio < 1 ? '|' : '');
    }
    if (textAnim.name === 'wordByWord') {
      const w = label.split(/\s+/);
      return w.slice(0, Math.ceil(w.length * ratio)).join(' ');
    }
    if (textAnim.name === 'countUp') {
      const from = layer.countFrom ?? 0;
      const to = layer.countTo ?? 100;
      return `${layer.countPrefix ?? ''}${Math.round(from + (to - from) * ratio).toLocaleString('en-IN')}${layer.countSuffix ?? ''}`;
    }
    if (textAnim.name === 'rotatingWords' && layer.rotatingTexts?.length) {
      return layer.rotatingTexts[Math.floor((playheadMs / Math.max(800, textAnim.durationMs)) % layer.rotatingTexts.length)];
    }
    return label;
  }, [ratio, textAnim, playheadMs, label, layer.countFrom, layer.countTo, layer.countPrefix, layer.countSuffix, layer.rotatingTexts]);

  const textStyle: React.CSSProperties = {
    color: st.color || '#FFFFFF',
    fontSize: st.fontSize ?? 16,
    fontWeight: st.fontWeight ?? '700',
    fontFamily: st.fontFamily === 'serif' ? 'Georgia, serif' : st.fontFamily === 'monospace' ? 'monospace' : undefined,
    fontStyle: st.fontStyle ?? 'normal',
    textAlign: st.textAlign ?? 'center',
    letterSpacing: st.letterSpacing ?? 0,
    lineHeight: st.lineHeight ?? 1.15,
    textTransform: st.textTransform ?? 'none',
    textShadow: st.textShadowColor ? `0 2px ${st.textShadowRadius ?? 6}px ${st.textShadowColor}` : undefined,
  };

  return <div className="flex h-full w-full items-center justify-center px-1" style={textStyle}>
    <span className="min-w-0 break-words" style={textAnim ? motion(textAnim, ratio) : undefined}>{displayText}</span>
  </div>;
}
