import { StudioTextPreview } from './StudioTextPreview';
import { sequenceTimeline } from '../../../../../mobile/frontend/src/utils/studioSequence';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  AlignBottom,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignLeft,
  AlignRight,
  AlignTop,
  CornersOut,
  DeviceMobile,
  GridFour,
  MagnifyingGlass,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  MapPin,
  Pause,
  Play,
  Sparkle,
  X,
} from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import type { HomeFeed, UILocale } from '../../../../../mobile/frontend/src/types/dynamicUI';
import {
  STUDIO_DEVICE_WIDTHS,
  type StudioBanner,
  type StudioLayer,
  type StudioMotionPath,
  type StudioPromoCard,
  type StudioScene,
  type UIStudioConfig,
} from '../../../../../mobile/frontend/src/types/uiStudio';
import {
  evaluateElementPreset,
  evaluateKeyframes,
  formatCountdown,
  motionPathToSvgD,
  sampleMotionPath,
} from '../../../../../mobile/frontend/src/utils/uiMotion';
import { homeSeason } from '../../../../../mobile/frontend/src/utils/homeSeason';
import { campaigns } from '../../../../../mobile/frontend/src/screens/offers/campaignAnimation';
import { UIImagePreview, UIEditorIcon } from '@/components/hyperlocal/UIVisualAssets';
import { UIAnimationPreview } from '@/components/hyperlocal/UIAnimationPreview';
import { getHomeShowcase } from '@/api/hyperlocal';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { WebParticles, WebSafeSvg, WebShape } from './StudioSvgRender';
import { snapValue } from './studioUtils';

type DragMode =
  | { kind: 'move'; id: string; startX: number; startY: number; origX: number; origY: number }
  | { kind: 'resize'; id: string; handle: string; startX: number; startY: number; origX: number; origY: number; origW: number; origH: number }
  | { kind: 'rotate'; id: string; cx: number; cy: number; startAngle: number; origRot: number }
  | { kind: 'pathPoint'; index: number; field: 'pt' | 'c1' | 'c2'; startX: number; startY: number; origX: number; origY: number };

const DEFAULT_SHORTCUTS = [
  ['Explore deals', '🏷️'], ['Book a pro', '🧰'], ['Create post', '📣'], ['Saved offers', '💝'],
];

function BannerChip({ banner, locale }: { banner: StudioBanner; locale: UILocale }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (banner.kind !== 'countdown' || !banner.countdownEndsAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [banner.kind, banner.countdownEndsAt]);
  if (banner.hidden) return null;
  const cd = banner.kind === 'countdown' ? formatCountdown(banner.countdownEndsAt, now) : null;
  const bg = banner.gradient?.colors?.length
    ? `linear-gradient(${banner.gradient.angle ?? 110}deg, ${banner.gradient.colors.join(', ')})`
    : banner.backgroundColor || '#0F766E';
  return (
    <div
      className="mx-3 my-1.5 flex items-center justify-between gap-2 overflow-hidden px-3 py-2 text-white shadow-sm"
      style={{ background: bg, borderRadius: banner.borderRadius ?? 14, minHeight: Math.min(90, banner.height ?? 64), color: banner.textColor || '#FFFFFF' }}
    >
      <div className="min-w-0 flex-1">
        {banner.discountText?.en && (
          <span className="inline-block rounded-full bg-amber-300 px-1.5 py-0.5 text-[8px] font-black text-slate-900">
            {banner.discountText[locale] || banner.discountText.en}
          </span>
        )}
        <p className="truncate text-[11px] font-black">{banner.title?.[locale] || banner.title?.en || banner.name}</p>
        {banner.subtitle?.en && <p className="truncate text-[9px] opacity-90">{banner.subtitle[locale] || banner.subtitle.en}</p>}
        {cd && <span className="inline-block rounded bg-amber-300 px-1 text-[8px] font-bold text-slate-900">{cd.expired ? banner.countdownExpiredText?.[locale] || banner.countdownExpiredText?.en || 'Ended' : cd.text}</span>}
      </div>
      {banner.couponCode && (
        <span className="rounded border border-dashed border-white/80 px-1.5 py-0.5 text-[8px] font-black">{banner.couponCode}</span>
      )}
    </div>
  );
}

function PromoCardPreview({ card, locale }: { card: StudioPromoCard; locale: UILocale }) {
  if (card.hidden) return null;
  const bg = card.gradient?.colors?.length
    ? `linear-gradient(${card.gradient.angle ?? 135}deg, ${card.gradient.colors.join(', ')})`
    : card.backgroundColor || '#13735C';
  return (
    <div
      className="relative flex shrink-0 flex-col justify-between overflow-hidden p-2 text-white"
      style={{
        width: Math.min(160, card.width ?? 116),
        height: Math.min(130, card.height ?? 102),
        background: bg,
        color: card.textColor || '#FFFFFF',
        borderRadius: card.borderRadius ?? 14,
        border: card.borderWidth ? `${card.borderWidth}px solid ${card.borderColor || '#FFD966'}` : undefined,
      }}
    >
      {card.imageAssetId && <div className="pointer-events-none absolute inset-0"><UIImagePreview assetId={card.imageAssetId} height={130} fit="cover" alt={card.title.en} /></div>}
      <div className="relative z-10 flex flex-1 flex-col justify-between">
        <div>
          {card.discountBadge?.en && (
            <span className="inline-block rounded bg-amber-300 px-1 py-0.5 text-[7.5px] font-black text-slate-900">
              {card.discountBadge[locale] || card.discountBadge.en}
            </span>
          )}
          <p className="mt-0.5 line-clamp-2 text-[10px] font-extrabold leading-tight">{card.title[locale] || card.title.en}</p>
        </div>
        <div className="flex items-end justify-between">
          <span className="text-[10px] font-black">{card.price || ''}</span>
          <span className="rounded-full bg-white px-1.5 py-0.5 text-[7.5px] font-bold text-slate-900">{card.ctaLabel?.[locale] || card.ctaLabel?.en || '→'}</span>
        </div>
      </div>
    </div>
  );
}

function LayerVisual({
  layer,
  locale,
  playing,
  playheadMs,
}: {
  layer: StudioLayer;
  locale: UILocale;
  playing: boolean;
  playheadMs: number;
}) {
  const st = layer.style ?? {};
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

  switch (layer.type) {
    case 'particles':
      return layer.particles ? <WebParticles config={layer.particles} playing={playing} /> : null;
    case 'gradient':
    case 'background':
      return (
        <div
          className="h-full w-full"
          style={{
            background: st.gradient?.colors?.length
              ? `linear-gradient(${st.gradient.angle ?? 165}deg, ${st.gradient.colors.join(', ')})`
              : st.backgroundColor || '#0B4F3F',
            borderRadius: st.borderRadius ?? 0,
          }}
        />
      );
    case 'svg':
      return layer.svg ? <WebSafeSvg svg={layer.svg} /> : null;
    case 'shape':
      return <WebShape shape={layer.shape || 'roundedRect'} fill={st.backgroundColor || st.color || '#FFD966'} stroke={st.borderColor} strokeWidth={st.borderWidth} borderRadius={st.borderRadius} />;
    case 'sticker':
    case 'decorative':
      return layer.svg ? <WebSafeSvg svg={layer.svg} />
        : layer.assetId ? <UIImagePreview assetId={layer.assetId} height={90} fit="contain" alt={layer.name} />
          : <span className="flex h-full w-full items-center justify-center text-3xl leading-none">{layer.emoji || '✨'}</span>;
    case 'icon':
      return <div className="flex h-full w-full items-center justify-center"><UIEditorIcon name={layer.iconName || 'Sparkles'} size={28} color={st.color || '#FFD966'} /></div>;
    case 'image':
    case 'animatedImage':
    case 'productImage':
      return layer.assetId
        ? <div className="h-full w-full overflow-hidden" style={{ borderRadius: st.borderRadius ?? 0 }}><UIImagePreview assetId={layer.assetId} height={140} fit={layer.fit === 'cover' ? 'cover' : 'contain'} alt={layer.name} /></div>
        : <div className="flex h-full w-full items-center justify-center rounded border border-dashed border-white/40 bg-white/10 text-xl">{layer.emoji || '🖼️'}</div>;
    case 'lottie':
      return layer.assetId
        ? <UIAnimationPreview assetId={layer.assetId} height="100%" controls={false} autoPlay={playing} loop={layer.lottieLoop !== false} loopCount={layer.lottieLoopCount ?? 0} speed={layer.lottieSpeed ?? 1} />
        : <div className="flex h-full w-full items-center justify-center rounded border border-dashed border-white/40 bg-white/10 text-xl">{layer.emoji || '✨'}</div>;
    case 'imageSequence': {
      const frames = layer.imageSequence?.frames ?? [];
      if (!frames.length) return <div className="flex h-full w-full items-center justify-center rounded border border-dashed border-white/40 bg-white/10 text-lg">🎞️</div>;
      const idx = sequenceTimeline(layer.imageSequence!).at(playheadMs);
      const frame = frames[idx] ?? frames[0];
      return <UIImagePreview assetId={frame.assetId} height={120} fit={layer.fit === 'cover' ? 'cover' : 'contain'} alt={frame.label || layer.name} />;
    }
    case 'richText':
      return (
        <div className="flex h-full w-full items-center justify-center px-1" style={textStyle}>
          <span>{(layer.richSpans ?? []).map((span, i) => (
            <span key={i} style={{ color: span.color, fontWeight: span.bold ? 800 : undefined, fontStyle: span.italic ? 'italic' : undefined, fontSize: span.size, backgroundColor: span.highlight }}>{span.text}</span>
          ))}</span>
        </div>
      );
    default:
      return <StudioTextPreview layer={layer} locale={locale} playheadMs={playheadMs} />;
  }
}

export function StudioCanvas({
  studio,
  scene,
  feed,
  feedColor,
  selectedIds,
  deviceWidth,
  zoom: requestedZoom,
  onQuickStart,
  onGestureChange,
  snapToGrid,
  showSafeArea,
  playing,
  playheadMs,
  locale,
  editingPath,
  onSelectFeed,
  onSelectLayer,
  onClearSelection,
  onUpdateLayer,
  onUpdateMotionPath,
  onAlign,
  onDistribute,
  onDeviceWidthChange,
  onZoomChange,
  onToggleSnap,
  onToggleSafeArea,
  onTogglePlaying,
  onLocaleChange,
}: {
  studio: UIStudioConfig;
  scene: StudioScene;
  feed: HomeFeed;
  feedColor?: string;
  selectedIds: string[];
  deviceWidth: number;
  zoom: number;
  onQuickStart: (item: 'richText' | 'assets' | 'templates') => void;
  onGestureChange: (active: boolean) => void;
  snapToGrid: boolean;
  showSafeArea: boolean;
  playing: boolean;
  playheadMs: number;
  locale: UILocale;
  editingPath: boolean;
  onSelectFeed: (feed: HomeFeed) => void;
  onSelectLayer: (id: string, additive: boolean) => void;
  onClearSelection: () => void;
  onUpdateLayer: (id: string, patch: Partial<StudioLayer>) => void;
  onUpdateMotionPath: (id: string, path: StudioMotionPath) => void;
  onAlign: (mode: 'left' | 'centerH' | 'right' | 'top' | 'centerV' | 'bottom') => void;
  onDistribute: (axis: 'horizontal' | 'vertical') => void;
  onDeviceWidthChange: (width: number) => void;
  onZoomChange: (zoom: number) => void;
  onToggleSnap: () => void;
  onToggleSafeArea: () => void;
  onTogglePlaying: () => void;
  onLocaleChange: (locale: UILocale) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(deviceWidth);
  useEffect(() => {
    const node = viewport.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const zoom = requestedZoom || Math.max(0.3, Math.min(1, available / deviceWidth));
  const sceneRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragMode | null>(null);
  const [guideX, setGuideX] = useState<number | null>(null);
  const [guideY, setGuideY] = useState<number | null>(null);
  const [useRealData, setUseRealData] = useState(false);
  const [fullPreview, setFullPreview] = useState(false);
  const [searchIdx, setSearchIdx] = useState(0);

  const realShowcase = useQuery({
    queryKey: ['studio', 'real-showcase'],
    enabled: useRealData,
    queryFn: getHomeShowcase,
  });

  const suggestions = studio.search?.suggestions?.length
    ? studio.search.suggestions
    : ['Search for Pizza', 'Search for Salon', 'Search for Offers', 'Search for Services', 'Search for Events'];

  useEffect(() => {
    if (!playing || suggestions.length < 2) return;
    const timer = window.setInterval(() => setSearchIdx((i) => (i + 1) % suggestions.length), studio.search?.rotationIntervalMs ?? 3200);
    return () => window.clearInterval(timer);
  }, [playing, suggestions.length, studio.search?.rotationIntervalMs]);

  const tabStyle = studio.tabs?.[feed];
  const season = homeSeason(tabStyle?.backgroundThemeColor ?? feedColor);
  const orderedLayers = useMemo(() => [...scene.layers].sort((a, b) => a.order - b.order), [scene.layers]);
  const primaryLayer = scene.layers.find((l) => l.id === selectedIds[0]);
  const activePath = primaryLayer?.motionPath;
  const allBanners = [...(studio.globalBanner ?? []), ...(tabStyle?.banners ?? [])].filter((b) => !b.hidden);
  const bannersAt = (slot: StudioBanner['placement']) => allBanners.filter((b) => b.placement === slot).map((b) => <BannerChip key={b.id} banner={b} locale={locale} />);
  const scaledHeight = Math.round(scene.height * Math.min(1.15, Math.max(0.82, deviceWidth / 390)));

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag || !sceneRef.current) return;
    onGestureChange(true);
    const rect = sceneRef.current.getBoundingClientRect();
    if (drag.kind === 'rotate') {
      const ang = (Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx) * 180) / Math.PI;
      const nextRot = Math.round(drag.origRot + (ang - drag.startAngle));
      onUpdateLayer(drag.id, { rotation: Math.max(-360, Math.min(360, nextRot)) });
      return;
    }
    const dxPct = ((e.clientX - drag.startX) / Math.max(1, rect.width)) * 100;
    const dyPct = ((e.clientY - drag.startY) / Math.max(1, rect.height)) * 100;

    if (drag.kind === 'move') {
      let nx = snapValue(drag.origX + dxPct, 2, snapToGrid);
      let ny = snapValue(drag.origY + dyPct, 2, snapToGrid);
      const layer = scene.layers.find((l) => l.id === drag.id);
      if (layer) {
        const cx = nx + layer.width / 2;
        const cy = ny + layer.height / 2;
        if (Math.abs(cx - 50) < 2.2) { nx = Number((50 - layer.width / 2).toFixed(1)); setGuideX(50); } else setGuideX(null);
        if (Math.abs(cy - 50) < 2.2) { ny = Number((50 - layer.height / 2).toFixed(1)); setGuideY(50); } else setGuideY(null);
      }
      onUpdateLayer(drag.id, { x: Math.max(-50, Math.min(150, nx)), y: Math.max(-50, Math.min(150, ny)) });
    } else if (drag.kind === 'resize') {
      let nx = drag.origX, ny = drag.origY, nw = drag.origW, nh = drag.origH;
      if (drag.handle.includes('e')) nw = Math.max(4, snapValue(drag.origW + dxPct, 2, snapToGrid));
      if (drag.handle.includes('s')) nh = Math.max(4, snapValue(drag.origH + dyPct, 2, snapToGrid));
      if (drag.handle.includes('w')) {
        nw = Math.max(4, snapValue(drag.origW - dxPct, 2, snapToGrid));
        nx = drag.origX + (drag.origW - nw);
      }
      if (drag.handle.includes('n')) {
        nh = Math.max(4, snapValue(drag.origH - dyPct, 2, snapToGrid));
        ny = drag.origY + (drag.origH - nh);
      }
      onUpdateLayer(drag.id, { x: Number(nx.toFixed(1)), y: Number(ny.toFixed(1)), width: Number(nw.toFixed(1)), height: Number(nh.toFixed(1)) });
    } else if (drag.kind === 'pathPoint' && primaryLayer && activePath) {
      const pts = structuredClone(activePath.points);
      const pt = pts[drag.index];
      if (!pt) return;
      const nx = Math.max(-20, Math.min(120, Math.round(drag.origX + dxPct)));
      const ny = Math.max(-20, Math.min(120, Math.round(drag.origY + dyPct)));
      if (drag.field === 'pt') { pt.x = nx; pt.y = ny; }
      else if (drag.field === 'c1') { pt.cx1 = nx; pt.cy1 = ny; }
      else { pt.cx2 = nx; pt.cy2 = ny; }
      onUpdateMotionPath(primaryLayer.id, { ...activePath, points: pts });
    }
  };

  const endDrag = () => { onGestureChange(false); setDrag(null); setGuideX(null); setGuideY(null); };

  const renderPhone = (interactive: boolean) => {
    const headerGrad = studio.header?.gradient?.colors?.length
      ? `linear-gradient(${studio.header.gradient.angle ?? 180}deg, ${studio.header.gradient.colors.join(', ')})`
      : studio.header?.backgroundColor || season.sky;
    const tabBg = tabStyle?.backgroundGradient?.colors?.length
      ? `linear-gradient(${tabStyle.backgroundGradient.angle ?? 180}deg, ${tabStyle.backgroundGradient.colors.join(', ')})`
      : `linear-gradient(${tabStyle?.backgroundThemeColor || season.base} 65%, ${season.end})`;
    const promos = tabStyle?.promoCards?.filter((c) => !c.hidden) ?? [];
    const sampleOffers = useRealData && realShowcase.data?.selectedOffers?.length
      ? realShowcase.data.selectedOffers.slice(0, 4).map((o) => ({ id: o._id, title: o.title }))
      : [{ id: 's1', title: 'Pizza Combo 40% OFF' }, { id: 's2', title: 'Salon Glow ₹299' }, { id: 's3', title: 'Cafe Buy 1 Get 1' }, { id: 's4', title: 'AC Service Deal' }];

    return (
      <div
        className="mx-auto overflow-hidden rounded-[34px] border-[7px] border-slate-900 bg-white text-slate-900 shadow-2xl"
        style={{ width: deviceWidth }}
      >
        {showSafeArea && (
          <div className="flex h-6 items-center justify-between bg-slate-950/90 px-5 text-[9px] font-semibold text-white">
            <span>9:41</span>
            <span className="h-2.5 w-16 rounded-full bg-black" />
            <span>5G ●</span>
          </div>
        )}

        {/* Location Header */}
        <div className="relative overflow-hidden text-white" style={{ background: headerGrad }}>
          {studio.header?.backgroundAssetId && <div className="pointer-events-none absolute inset-0 opacity-60"><UIImagePreview assetId={studio.header.backgroundAssetId} height={140} fit="cover" alt="Header bg" /></div>}
          {studio.header?.particleEffect && <WebParticles config={{ effect: studio.header.particleEffect, opacity: studio.header.particleOpacity ?? 0.35, count: 14 }} playing={playing} />}
          {studio.header?.decorativeSvg && <div className="pointer-events-none absolute right-2 top-1 h-11 w-14"><WebSafeSvg svg={studio.header.decorativeSvg} /></div>}
          <div className="relative z-10 flex items-center justify-between px-4 py-3" style={{ minHeight: studio.header?.height ?? 50 }}>
            <div className="min-w-0">
              <div className="flex items-center gap-1 text-xs font-extrabold" style={{ color: studio.header?.textColor || '#FFFFFF' }}>
                <MapPin weight="fill" size={13} color={studio.header?.locationIconColor || season.accent} />
                <span className="truncate">Pune</span>
                {studio.header?.festiveArtworkEmoji && <span>{studio.header.festiveArtworkEmoji}</span>}
              </div>
              <p className="truncate text-[10px]" style={{ color: studio.header?.subTextColor || '#C6B8D9' }}>Kothrud, Pune</p>
            </div>
            <span className="rounded-full border px-2.5 py-1 text-[10px] font-bold" style={{ borderColor: studio.header?.menuBorderColor || '#58476D', color: studio.header?.menuIconColor || '#FFFFFF' }}>☰</span>
          </div>
          {bannersAt('belowLocationHeader')}

          {/* 4 Main Home Tabs */}
          <div className="relative z-10 grid grid-cols-4 gap-0.5 px-1.5 text-center text-[10px]">
            {(['all', 'popular', 'offers', 'nearby'] as const).map((key) => {
              const ts = studio.tabs?.[key];
              const active = feed === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelectFeed(key)}
                  className={cn(
                    'min-w-0 py-1.5 transition-all',
                    ts?.shape === 'pill' ? 'mb-1 rounded-full border' : ts?.shape === 'underline' ? 'border-b-2 bg-transparent' : 'rounded-t-xl border border-b-0',
                  )}
                  style={{
                    background: active ? (ts?.activeBackground || season.base) : (ts?.inactiveBackground || 'rgba(255,255,255,0.04)'),
                    borderColor: active ? (ts?.activeIndicatorColor || season.accent) : (ts?.borderColor || 'rgba(255,255,255,0.12)'),
                    color: active ? (ts?.activeColor || '#FFFFFF') : (ts?.inactiveColor || '#CDBDE0'),
                  }}
                >
                  <span className={cn('block text-base leading-tight', active && ts?.selectionAnimation === 'bounce' && playing && 'animate-bounce')}>
                    {ts?.lottieAssetId ? (
                      <span className="mx-auto block overflow-hidden" style={{ width: ts.iconSize ?? 27, height: ts.iconSize ?? 27 }}>
                        <UIAnimationPreview assetId={ts.lottieAssetId} height={ts.iconSize ?? 27} controls={false} autoPlay={playing && active} loop loopCount={0} speed={1} />
                      </span>
                    ) : ts?.iconAssetId ? (
                      <span className="mx-auto block w-7 overflow-hidden"><UIImagePreview assetId={ts.iconAssetId} height={22} fit="contain" alt={key} /></span>
                    ) : ts?.emoji || campaigns[key].art}
                  </span>
                  <span className="block truncate font-bold" style={{ fontSize: ts?.labelFontSize ?? 10 }}>
                    {ts?.label?.[locale] || ts?.label?.en || key[0].toUpperCase() + key.slice(1)}
                  </span>
                </button>
              );
            })}
          </div>
          {bannersAt('belowMainTabs')}
        </div>

        {/* Search Bar + Quick Filters + Campaign Headline Scene + Promo Cards */}
        <div className="rounded-b-3xl pb-3 text-white" style={{ background: tabBg }}>
          <div className="px-3 pt-2.5">
            <div
              className="flex items-center gap-2 px-3 text-[11px] shadow-sm"
              style={{
                background: studio.search?.backgroundColor || '#FFFFFF',
                color: studio.search?.placeholderColor || '#64748B',
                borderRadius: studio.search?.borderRadius ?? 12,
                height: studio.search?.height ?? 38,
                border: studio.search?.borderColor ? `1px solid ${studio.search.borderColor}` : undefined,
              }}
            >
              <MagnifyingGlass size={14} color={studio.search?.searchIconColor || '#0F766E'} />
              <span className="flex-1 truncate">{suggestions[searchIdx % suggestions.length]}</span>
              {studio.search?.decorationEmoji && <span>{studio.search.decorationEmoji}</span>}
              {studio.search?.showMic !== false && <span style={{ color: studio.search?.micIconColor || '#F56524' }}>🎤</span>}
              {studio.search?.showCamera !== false && <span style={{ color: studio.search?.cameraIconColor || '#64748B' }}>📷</span>}
            </div>
          </div>
          {bannersAt('belowSearchBar')}

          {/* Quick Filters */}
          <div className="mt-2 flex items-center justify-around px-2 text-[10px] font-bold">
            {(['all', 'deals', 'budget'] as const).map((k, idx) => {
              const qf = studio.quickFilters?.items?.[k];
              const active = idx === 0;
              return (
                <span key={k} className={cn('px-2.5 pb-1.5', active && studio.quickFilters?.indicatorStyle !== 'pill' && 'border-b-2')}
                  style={{
                    color: active ? (studio.quickFilters?.activeColor || season.accent) : (studio.quickFilters?.inactiveColor || '#FFFFFFCC'),
                    borderColor: studio.quickFilters?.indicatorColor || season.accent,
                    background: active && studio.quickFilters?.indicatorStyle === 'pill' ? (studio.quickFilters.activeBackground || season.tile) : undefined,
                    borderRadius: studio.quickFilters?.indicatorStyle === 'pill' ? 99 : undefined,
                  }}>
                  {qf?.emoji ? `${qf.emoji} ` : ''}{qf?.label?.[locale] || qf?.label?.en || (k === 'all' ? 'All' : k === 'deals' ? '30%+ OFF' : 'Under ₹299')}
                </span>
              );
            })}
            <span className="text-xs opacity-80">⚙</span>
          </div>
          {bannersAt('belowQuickFilters')}
          {bannersAt('campaignHeadline')}

          {/* INTERACTIVE DRAG-AND-DROP CAMPAIGN HEADLINE CANVAS */}
          <div
            ref={interactive ? sceneRef : undefined}
            onLostPointerCapture={interactive ? endDrag : undefined}
            onPointerMove={interactive ? handlePointerMove : undefined}
            onPointerUp={interactive ? endDrag : undefined}
            onPointerCancel={interactive ? endDrag : undefined}
            onClick={(e) => { if (interactive && e.target === e.currentTarget) onClearSelection(); }}
            className="relative mx-0 my-1 w-full select-none"
            style={{
              height: scaledHeight,
              background: scene.gradient?.colors?.length
                ? `linear-gradient(${scene.gradient.angle ?? 165}deg, ${scene.gradient.colors.join(', ')})`
                : scene.backgroundColor || 'transparent',
              borderRadius: scene.borderRadius ?? 0,
              overflow: scene.overflow === 'visible' ? 'visible' : 'hidden',
              backgroundImage: interactive && snapToGrid ? 'radial-gradient(rgba(255,255,255,0.16) 1px, transparent 1px)' : undefined,
              backgroundSize: interactive && snapToGrid ? '16px 16px' : undefined,
            }}
          >
            {scene.backgroundAssetId && (
              <div className="pointer-events-none absolute inset-0">
                <UIImagePreview assetId={scene.backgroundAssetId} height={scaledHeight} fit={scene.backgroundFit === 'contain' ? 'contain' : 'cover'} alt="Scene bg" />
              </div>
            )}

            {orderedLayers.map((layer) => {
              if (layer.hidden) return null;
              const isSelected = interactive && selectedIds.includes(layer.id);
              const kfX = Number(evaluateKeyframes(layer.keyframes, 'x', playheadMs, layer.x));
              const kfY = Number(evaluateKeyframes(layer.keyframes, 'y', playheadMs, layer.y));
              const kfW = Number(evaluateKeyframes(layer.keyframes, 'width', playheadMs, layer.width));
              const kfH = Number(evaluateKeyframes(layer.keyframes, 'height', playheadMs, layer.height));
              const kfScale = Number(evaluateKeyframes(layer.keyframes, 'scale', playheadMs, layer.scale ?? 1));
              const kfRot = Number(evaluateKeyframes(layer.keyframes, 'rotation', playheadMs, layer.rotation ?? 0));
              const kfOp = Number(evaluateKeyframes(layer.keyframes, 'opacity', playheadMs, layer.style?.opacity ?? 1));

              let tx = 0, ty = 0, sx = 1, sy = 1, rotAdd = 0, opMul = 1;
              if (layer.animations?.length) {
                for (const anim of layer.animations) {
                  if (anim.kind !== 'element' || anim.paused) continue;
                  const delay = anim.delayMs ?? 0;
                  const elapsed = playheadMs - delay;
                  if (elapsed < 0 && ['fadeIn', 'slideUp', 'slideDown', 'slideLeft', 'slideRight', 'pop', 'zoomIn', 'drop'].includes(anim.name)) {
                    opMul = 0; continue;
                  }
                  const dur = Math.max(100, anim.durationMs / Math.max(0.1, anim.speed ?? 1));
                  const p = elapsed < 0 ? 0 : anim.infinite || anim.loopCount === 0 ? ((elapsed % dur) / dur) : Math.min(1, elapsed / dur);
                  const d = evaluateElementPreset(anim.name, p, anim);
                  tx += d.translateX; ty += d.translateY; sx *= d.scaleX; sy *= d.scaleY; rotAdd += d.rotateDeg; opMul *= d.opacity;
                }
              }

              let pathPosX = kfX, pathPosY = kfY;
              if (layer.motionPath) {
                const prog = Number(evaluateKeyframes(layer.keyframes, 'pathProgress', playheadMs, (playheadMs / Math.max(600, scene.durationMs)) * (layer.motionPath.speed ?? 1)));
                const sample = sampleMotionPath(layer.motionPath, prog);
                pathPosX = sample.x - kfW / 2;
                pathPosY = sample.y - kfH / 2;
                if (layer.motionPath.followRotation) rotAdd += sample.angleDeg;
              }

              const st = layer.style ?? {};
              return (
                <div
                  key={layer.id}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => {
                    if (!interactive || layer.locked || layer.type === 'particles') return;
                    e.stopPropagation();
                    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                    onSelectLayer(layer.id, e.shiftKey || e.ctrlKey || e.metaKey);
                    setDrag({ kind: 'move', id: layer.id, startX: e.clientX, startY: e.clientY, origX: layer.x, origY: layer.y });
                  }}
                  style={{
                    position: 'absolute',
                    left: `${pathPosX}%`,
                    top: `${pathPosY}%`,
                    width: `${kfW}%`,
                    height: `${kfH}%`,
                    zIndex: layer.order + 1,
                    opacity: Math.max(0, Math.min(1, kfOp * opMul)),
                    transform: `translate(${tx}px, ${ty}px) scale(${kfScale * sx}, ${kfScale * sy}) rotate(${kfRot + rotAdd}deg)`,
                    borderRadius: st.borderRadius ?? 0,
                    backgroundColor: !['gradient', 'background', 'shape', 'particles'].includes(layer.type) ? st.backgroundColor : undefined,
                    border: st.borderWidth && !['shape', 'particles'].includes(layer.type) ? `${st.borderWidth}px ${st.borderStyle || 'solid'} ${st.borderColor || '#FFFFFF'}` : undefined,
                    boxShadow: st.shadow ? `${st.shadow.offsetX ?? 0}px ${st.shadow.offsetY ?? 4}px ${st.shadow.radius ?? 8}px ${st.shadow.color || '#000000'}66` : undefined,
                    cursor: interactive && !layer.locked ? 'move' : 'default',
                  }}
                  className={cn(isSelected && 'ring-2 ring-teal-400 ring-offset-1 ring-offset-transparent')}
                >
                  <LayerVisual layer={layer} locale={locale} playing={playing} playheadMs={playheadMs} />

                  {/* Resize & Rotate Handles */}
                  {isSelected && !layer.locked && (
                    <>
                      {['nw', 'ne', 'sw', 'se'].map((h) => (
                        <button
                          key={h}
                          type="button"
                          aria-label={`Resize ${h}`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            e.currentTarget.setPointerCapture(e.pointerId);
                            setDrag({ kind: 'resize', id: layer.id, handle: h, startX: e.clientX, startY: e.clientY, origX: layer.x, origY: layer.y, origW: layer.width, origH: layer.height });
                          }}
                          className={cn(
                            'absolute h-2.5 w-2.5 rounded-full border border-teal-700 bg-white shadow',
                            h === 'nw' && '-left-1.5 -top-1.5 cursor-nwse-resize',
                            h === 'ne' && '-right-1.5 -top-1.5 cursor-nesw-resize',
                            h === 'sw' && '-bottom-1.5 -left-1.5 cursor-nesw-resize',
                            h === 'se' && '-bottom-1.5 -right-1.5 cursor-nwse-resize',
                          )}
                        />
                      ))}
                      <button
                        type="button"
                        aria-label="Rotate layer"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          const box = e.currentTarget.parentElement!.getBoundingClientRect();
                          const cx = box.left + box.width / 2;
                          const cy = box.top + box.height / 2;
                          const startAngle = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
                          e.currentTarget.setPointerCapture(e.pointerId);
                          setDrag({ kind: 'rotate', id: layer.id, cx, cy, startAngle, origRot: layer.rotation ?? 0 });
                        }}
                        className="absolute -top-5 left-1/2 h-3 w-3 -translate-x-1/2 cursor-grab rounded-full border border-teal-700 bg-teal-300 shadow"
                      />
                    </>
                  )}
                </div>
              );
            })}

            {/* Smart Alignment Guides */}
            {guideX !== null && <div className="pointer-events-none absolute bottom-0 top-0 w-px bg-pink-400" style={{ left: `${guideX}%` }} />}
            {guideY !== null && <div className="pointer-events-none absolute left-0 right-0 h-px bg-pink-400" style={{ top: `${guideY}%` }} />}

            {/* Motion Path Interactive SVG Overlay */}
            {interactive && editingPath && primaryLayer && activePath && (
              <svg className="absolute inset-0 z-50 h-full w-full" viewBox={`0 0 ${deviceWidth} ${scaledHeight}`}>
                <path d={motionPathToSvgD(activePath, deviceWidth, scaledHeight)} fill="none" stroke="#2DD4BF" strokeWidth={2} strokeDasharray="5 4" />
                {activePath.points.map((pt, idx) => (
                  <g key={idx}>
                    <circle
                      cx={(pt.x / 100) * deviceWidth}
                      cy={(pt.y / 100) * scaledHeight}
                      r={6}
                      fill="#14B8A6"
                      stroke="#FFFFFF"
                      strokeWidth={2}
                      className="cursor-move"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        (e.currentTarget as SVGCircleElement).setPointerCapture(e.pointerId);
                        setDrag({ kind: 'pathPoint', index: idx, field: 'pt', startX: e.clientX, startY: e.clientY, origX: pt.x, origY: pt.y });
                      }}
                    />
                    {activePath.mode !== 'line' && activePath.mode !== 'circular' && idx < activePath.points.length - 1 && (
                      <circle
                        cx={((pt.cx1 ?? (pt.x + activePath.points[idx + 1].x) / 2) / 100) * deviceWidth}
                        cy={((pt.cy1 ?? Math.min(pt.y, activePath.points[idx + 1].y) - 18) / 100) * scaledHeight}
                        r={4.5}
                        fill="#FBBF24"
                        stroke="#0F172A"
                        strokeWidth={1.5}
                        className="cursor-move"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          (e.currentTarget as SVGCircleElement).setPointerCapture(e.pointerId);
                          setDrag({
                            kind: 'pathPoint', index: idx, field: 'c1', startX: e.clientX, startY: e.clientY,
                            origX: pt.cx1 ?? (pt.x + activePath.points[idx + 1].x) / 2,
                            origY: pt.cy1 ?? Math.min(pt.y, activePath.points[idx + 1].y) - 18,
                          });
                        }}
                      />
                    )}
                  </g>
                ))}
              </svg>
            )}

            {!scene.layers.length && !scene.backgroundAssetId && interactive && (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-white">
                <strong className="text-sm">Create your campaign</strong>
                <div className="flex gap-1 rounded-xl border border-white/20 bg-black/25 p-1">
                  {(['richText','assets','templates'] as const).map((item, i) =>
                    <button key={item} type="button" className="rounded-lg px-3 py-2 font-semibold hover:bg-white/20 focus-visible:ring-2" onClick={() => onQuickStart(item)}>
                      {['+ Text','Add media','Templates'][i]}
                    </button>)}
                </div>
              </div>
            )}
          </div>

          {/* Promo Cards Carousel */}
          {(promos.length > 0 || !tabStyle?.hideDefaultShortcuts) && (
            <div className="mt-2 flex gap-2 overflow-x-auto px-3 [scrollbar-width:thin]">
              {promos.map((card) => <PromoCardPreview key={card.id} card={card} locale={locale} />)}
              {!tabStyle?.hideDefaultShortcuts && DEFAULT_SHORTCUTS.map(([lbl, ico]) => (
                <div key={lbl} className="w-24 shrink-0 rounded-xl border border-white/15 p-2 text-[10px] font-bold" style={{ background: season.tile }}>
                  {lbl}<div className="mt-3 text-right text-lg">{ico}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {bannersAt('belowPromoCards')}
        {bannersAt('aboveTrending')}

        {/* Trending Near You */}
        <div className="px-3.5 py-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-extrabold" style={{ color: studio.sections?.trending?.headingColor || '#0F172A' }}>
              🔥 {studio.sections?.trending?.title?.[locale] || studio.sections?.trending?.title?.en || 'Trending Near You'}
            </span>
            <span className="text-[10px] font-bold" style={{ color: studio.sections?.trending?.viewAllColor || '#0F766E' }}>
              {studio.sections?.trending?.viewAllLabel?.[locale] || 'View All →'}
            </span>
          </div>
          <div className="flex gap-2 overflow-x-auto [scrollbar-width:thin]">
            {sampleOffers.map((offer) => (
              <div key={offer.id} className="w-28 shrink-0 rounded-xl border p-2 text-[10px]"
                style={{ background: studio.sections?.offerCard?.cardBackgroundColor || '#FFFFFF', borderColor: studio.sections?.offerCard?.cardBorderColor || '#E2E8F0' }}>
                <div className="mb-1.5 h-12 rounded-lg bg-gradient-to-br from-teal-100 to-cyan-50" />
                <p className="truncate font-bold text-slate-900">{offer.title}</p>
              </div>
            ))}
          </div>
        </div>

        {bannersAt('betweenOfferSections')}

        {/* Explore by Category */}
        <div className="px-3.5 py-2">
          <p className="mb-2 text-xs font-extrabold" style={{ color: studio.sections?.categories?.headingColor || '#0F172A' }}>
            {studio.sections?.categories?.title?.[locale] || studio.sections?.categories?.title?.en || 'Explore by category'}
          </p>
          <div className="flex justify-between text-center text-[9px] font-semibold text-slate-600">
            {[['🍕', 'Food'], ['💇', 'Salon'], ['🛍️', 'Retail'], ['🧰', 'Services']].map(([i, n]) => (
              <div key={n} className="w-14"><div className="mx-auto mb-1 flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-100 text-base">{i}</div>{n}</div>
            ))}
          </div>
        </div>

        {bannersAt('belowCategories')}
        {bannersAt('aboveBottomNav')}

        {/* Bottom Nav */}
        <div
          className="mt-2 flex items-center justify-around border-t py-2 text-[9px] font-bold"
          style={{
            background: studio.sections?.bottomNav?.backgroundColor || '#FFFFFF',
            borderColor: studio.sections?.bottomNav?.borderColor || '#E2E8F0',
            color: studio.sections?.bottomNav?.inactiveColor || '#475569',
          }}
        >
          <span style={{ color: studio.sections?.bottomNav?.activeColor || '#E11D74' }}>🏠 Home</span>
          <span>services</span>
          <span className="rounded-lg bg-olive-700 px-2 py-0.5 text-white" style={{ background: studio.sections?.bottomNav?.centerButtonColor || '#4E5840' }}>POST</span>
          <span>More</span>
          <span>Profile</span>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-muted/30 shadow-sm">
      {/* Canvas Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-card px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <DeviceMobile size={14} className="text-muted-foreground" />
          <select aria-label="Device width" value={deviceWidth} onChange={(e) => onDeviceWidthChange(Number(e.target.value))}
            className="h-7 rounded border bg-background px-1.5 text-[11px] font-medium">
            {STUDIO_DEVICE_WIDTHS.map((w) => <option key={w} value={w}>{w} px</option>)}
          </select>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Zoom out" onClick={() => onZoomChange(Math.max(0.3, Number((zoom - 0.1).toFixed(2))))}><MagnifyingGlassMinus size={13} /></Button>
          <span className="w-10 text-center text-[11px] font-semibold">{Math.round(zoom * 100)}%</span>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Zoom in" onClick={() => onZoomChange(Math.min(1.5, Number((zoom + 0.1).toFixed(2))))}><MagnifyingGlassPlus size={13} /></Button>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-[11px]" aria-pressed={!requestedZoom} onClick={() => onZoomChange(0)}>Fit</Button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <Button type="button" size="icon" variant={snapToGrid ? 'secondary' : 'ghost'} className="h-7 w-7" title="Snap to grid" onClick={onToggleSnap}><GridFour size={13} /></Button>
          <Button type="button" size="sm" variant={showSafeArea ? 'secondary' : 'ghost'} className="h-7 px-2 text-[10px]" onClick={onToggleSafeArea}>Safe Area</Button>
          <Button type="button" size="sm" variant={useRealData ? 'secondary' : 'ghost'} className="h-7 px-2 text-[10px]" onClick={() => setUseRealData((v) => !v)}>Real Data</Button>
          <Button type="button" size="sm" variant={playing ? 'default' : 'outline'} className="h-7 gap-1 px-2 text-[10px]" onClick={onTogglePlaying}>
            {playing ? <Pause size={11} weight="fill" /> : <Play size={11} weight="fill" />} {playing ? 'Pause' : 'Play'}
          </Button>
          <select aria-label="Preview language" value={locale} onChange={(e) => onLocaleChange(e.target.value === 'hi' ? 'hi' : 'en')}
            className="h-7 rounded border bg-background px-1.5 text-[10px] font-medium">
            <option value="en">EN</option><option value="hi">हिन्दी</option>
          </select>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Full-screen preview" onClick={() => setFullPreview(true)}><CornersOut size={13} /></Button>
        </div>
      </div>

      {/* Alignment bar when layers selected */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 border-b bg-card/70 px-3 py-1 text-[10px]">
          <span className="mr-1 font-semibold text-muted-foreground">{selectedIds.length} selected:</span>
          <Button type="button" size="icon" variant="ghost" className="h-6 w-6" title="Align left" onClick={() => onAlign('left')}><AlignLeft size={13} /></Button>
          <Button type="button" size="icon" variant="ghost" className="h-6 w-6" title="Align center horizontally" onClick={() => onAlign('centerH')}><AlignCenterHorizontal size={13} /></Button>
          <Button type="button" size="icon" variant="ghost" className="h-6 w-6" title="Align right" onClick={() => onAlign('right')}><AlignRight size={13} /></Button>
          <Button type="button" size="icon" variant="ghost" className="h-6 w-6" title="Align top" onClick={() => onAlign('top')}><AlignTop size={13} /></Button>
          <Button type="button" size="icon" variant="ghost" className="h-6 w-6" title="Align center vertically" onClick={() => onAlign('centerV')}><AlignCenterVertical size={13} /></Button>
          <Button type="button" size="icon" variant="ghost" className="h-6 w-6" title="Align bottom" onClick={() => onAlign('bottom')}><AlignBottom size={13} /></Button>
          {selectedIds.length >= 3 && (
            <>
              <div className="mx-1 h-4 w-px bg-border" />
              <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-[10px]" onClick={() => onDistribute('horizontal')}>Equal H</Button>
              <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-[10px]" onClick={() => onDistribute('vertical')}>Equal V</Button>
            </>
          )}
          {editingPath && <span className="ml-auto inline-flex items-center gap-1 rounded bg-teal-500/15 px-2 py-0.5 font-semibold text-teal-600 dark:text-teal-300"><Sparkle size={11} /> Drag teal/gold path handles</span>}
        </div>
      )}

      {/* Scrollable Stage */}
      <div ref={viewport} className="min-h-0 flex-1 overflow-auto p-3 sm:p-5" style={{backgroundImage:'radial-gradient(#94a3b84d 1px, transparent 1px)',backgroundSize:'16px 16px'}}>
        <div className="mx-auto" style={{ width: deviceWidth, zoom }}>
          {renderPhone(true)}
        </div>
      </div>

      {/* Full-Screen Preview Modal */}
      <Dialog open={fullPreview} onOpenChange={setFullPreview}>
        <DialogContent className="max-h-[95dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between">
              <span>Full-Screen Mobile Preview · {deviceWidth}px</span>
              <Button type="button" size="icon" variant="ghost" onClick={() => setFullPreview(false)}><X size={16} /></Button>
            </DialogTitle>
          </DialogHeader>
          <div className="py-4">{renderPhone(false)}</div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
