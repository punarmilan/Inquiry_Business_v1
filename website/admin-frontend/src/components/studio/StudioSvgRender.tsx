import { useEffect, useMemo, useRef, useState } from 'react';
import type { AnimationItem } from 'lottie-web';
import type { StudioParticleConfig, StudioShapeKind } from '../../../../../mobile/frontend/src/types/uiStudio';
import { sanitizeSvg } from '../../../../../mobile/frontend/src/utils/uiSvg';
import { buildParticleLottie, getParticleMeta } from '../../../../../mobile/frontend/src/utils/uiParticles';

/** Safe inline SVG renderer for web preview (sanitized AST, zero innerHTML XSS!). */
export function WebSafeSvg({ svg, className = 'h-full w-full' }: { svg: string; className?: string }) {
  const doc = useMemo(() => sanitizeSvg(svg), [svg]);
  if (!doc) return null;
  const renderNode = (node: ReturnType<typeof sanitizeSvg> extends infer T ? T extends { nodes: (infer N)[] } ? N : never : never, key: string): React.ReactNode => {
    const Tag = node.tag as any;
    const props: Record<string, any> = {};
    for (const [k, v] of Object.entries(node.attrs)) {
      const camel = k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
      props[camel] = v;
    }
    if (!node.children.length) return <Tag key={key} {...props} />;
    return <Tag key={key} {...props}>{node.children.map((child, idx) => renderNode(child, `${key}-${idx}`))}</Tag>;
  };
  return (
    <svg className={className} viewBox={doc.viewBox} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {doc.nodes.map((node, i) => renderNode(node, `s-${i}`))}
    </svg>
  );
}

export function WebShape({ shape, fill = '#FFD966', stroke, strokeWidth = 0, borderRadius = 8 }: {
  shape: StudioShapeKind; fill?: string; stroke?: string; strokeWidth?: number; borderRadius?: number;
}) {
  const sp = stroke && strokeWidth > 0 ? { stroke, strokeWidth } : {};
  switch (shape) {
    case 'circle': return <svg className="h-full w-full" viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" fill={fill} {...sp} /></svg>;
    case 'ring': return <svg className="h-full w-full" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="none" stroke={stroke || fill} strokeWidth={Math.max(4, strokeWidth || 8)} /></svg>;
    case 'ellipse': return <svg className="h-full w-full" viewBox="0 0 100 60"><ellipse cx="50" cy="30" rx="46" ry="26" fill={fill} {...sp} /></svg>;
    case 'triangle': return <svg className="h-full w-full" viewBox="0 0 100 100"><polygon points="50,6 94,92 6,92" fill={fill} {...sp} /></svg>;
    case 'diamond': return <svg className="h-full w-full" viewBox="0 0 100 100"><polygon points="50,4 96,50 50,96 4,50" fill={fill} {...sp} /></svg>;
    case 'star': return <svg className="h-full w-full" viewBox="0 0 100 100"><polygon points="50,4 62,36 96,38 70,60 78,94 50,76 22,94 30,60 4,38 38,36" fill={fill} {...sp} /></svg>;
    case 'heart': return <svg className="h-full w-full" viewBox="0 0 100 90"><path d="M50 82 C16 58,4 34,22 16 C34 4,48 16,50 24 C52 16,66 4,78 16 C96 34,84 58,50 82 Z" fill={fill} {...sp} /></svg>;
    case 'burst': return <svg className="h-full w-full" viewBox="0 0 100 100"><polygon points="50,2 60,22 82,12 76,34 98,42 80,56 92,76 70,74 64,96 50,78 36,96 30,74 8,76 20,56 2,42 24,34 18,12 40,22" fill={fill} {...sp} /></svg>;
    case 'ribbon': return <svg className="h-full w-full" viewBox="0 0 120 40" preserveAspectRatio="none"><polygon points="0,0 120,0 108,20 120,40 0,40 12,20" fill={fill} {...sp} /></svg>;
    case 'line': return <svg className="h-full w-full" viewBox="0 0 100 10"><line x1="2" y1="5" x2="98" y2="5" stroke={stroke || fill} strokeWidth={Math.max(2, strokeWidth || 3)} strokeLinecap="round" /></svg>;
    case 'pill': return <div className="h-full w-full rounded-full" style={{ backgroundColor: fill, border: strokeWidth ? `${strokeWidth}px solid ${stroke || 'transparent'}` : undefined }} />;
    case 'rect': return <div className="h-full w-full" style={{ backgroundColor: fill, border: strokeWidth ? `${strokeWidth}px solid ${stroke || 'transparent'}` : undefined }} />;
    default: return <div className="h-full w-full" style={{ backgroundColor: fill, borderRadius, border: strokeWidth ? `${strokeWidth}px solid ${stroke || 'transparent'}` : undefined }} />;
  }
}

export function WebParticles({ config, playing = true }: { config: StudioParticleConfig; playing?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const meta = getParticleMeta(config.effect);
  const lottieData = useMemo(() => buildParticleLottie(config, 360, 150), [config]);

  useEffect(() => {
    if (config.effect === 'animatedGradients' || config.effect === 'lightSweeps') return;
    setFailed(false);
    let player: AnimationItem | undefined;
    let cancelled = false;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      if (!player) return;
      if (playing && !config.paused && !motion.matches && !document.hidden) player.play();
      else player.pause();
    };
    void import('lottie-web/build/player/lottie_light')
      .then(({ default: lottie }) => {
        if (cancelled || !host.current) return;
        player = lottie.loadAnimation({ container: host.current, renderer: 'svg', loop: true, autoplay: false, animationData: lottieData });
        player.setSpeed(config.speed ?? 1);
        sync();
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    motion.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      cancelled = true;
      player?.destroy();
      motion.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [config, lottieData, playing]);

  if (config.effect === 'animatedGradients') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          opacity: config.opacity ?? 0.55,
          background: `linear-gradient(125deg, ${config.color || meta.defaultColor}, ${config.secondaryColor || meta.defaultSecondary}, ${config.color || meta.defaultColor})`,
          backgroundSize: '200% 200%',
          animation: playing && !config.paused ? 'studio-gradient-flow 5s ease infinite' : undefined,
        }}
      />
    );
  }
  if (config.effect === 'lightSweeps') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          style={{
            position: 'absolute',
            top: '-30%',
            bottom: '-30%',
            width: '30%',
            opacity: config.opacity ?? 0.32,
            background: `linear-gradient(90deg, transparent, ${config.color || '#FFFFFF'}, transparent)`,
            transform: 'skewX(-22deg)',
            animation: playing && !config.paused ? 'studio-light-sweep 3.2s ease-in-out infinite' : undefined,
          }}
        />
      </div>
    );
  }
  if (failed) {
    return <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-around opacity-40 text-lg">{meta.emoji}</div>;
  }
  return <div ref={host} aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ opacity: config.opacity ?? 0.9 }} />;
}
