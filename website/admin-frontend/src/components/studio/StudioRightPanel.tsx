import { StudioColorField } from './StudioColorField';
import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash, Sparkle, Sliders, Stack } from '@phosphor-icons/react';
import type { HomeFeed } from '../../../../../mobile/frontend/src/types/dynamicUI';
import {
  STUDIO_BANNER_PLACEMENTS,
  STUDIO_EASINGS,
  STUDIO_ELEMENT_ANIMATIONS,
  STUDIO_TRIGGERS,
  type StudioAction,
  type StudioAnimationSpec,
  type StudioBanner,
  type StudioBannerPlacement,
  type StudioEasing,
  type StudioRichSpan,
  type StudioLayer,
  type StudioPromoCard,
  type StudioScene,
  type StudioShapeKind,
  type StudioTrigger,
  type UIStudioConfig,
} from '../../../../../mobile/frontend/src/types/uiStudio';
import { ELEMENT_ANIMATION_META, TEXT_ANIMATION_META } from '../../../../../mobile/frontend/src/utils/uiMotion';
import { PARTICLE_EFFECT_META } from '../../../../../mobile/frontend/src/utils/uiParticles';
import { isSafeSvg } from '../../../../../mobile/frontend/src/utils/uiSvg';
import type { UIAnimationAsset } from '@/api/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { uid } from './studioUtils';

function localDateTime(iso?: string) {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function RichTextEditor({ spans, change }: { spans: StudioRichSpan[]; change: (spans: StudioRichSpan[]) => void }) {
  return <section className="space-y-2 border-t pt-3">
    <div className="flex items-center justify-between">
      <h3 className="font-semibold">Rich text · {spans.length}/24</h3>
      <Button size="sm" variant="outline" disabled={spans.length >= 24} onClick={() => change([...spans, {text:' New text'}])}><Plus />Add part</Button>
    </div>
    {spans.map((span, i) => {
      const patch = (values: Partial<StudioRichSpan>) => change(spans.map((s, j) => i === j ? {...s, ...values} : s));
      const move = (offset: number) => {
        const next = [...spans];
        next.splice(i, 1);
        next.splice(i + offset, 0, span);
        change(next);
      };
      return <fieldset key={i} className="min-w-0 space-y-2 rounded-lg border bg-muted/30 p-2">
        <div className="flex items-center gap-2">
          <label className="mr-auto" htmlFor={'part-' + i}>Part {i + 1}</label>
          <button aria-label={'Move up ' + (i+1)} disabled={!i} onClick={() => move(-1)}><ArrowUp /></button>
          <button aria-label={'Move down ' + (i+1)} disabled={i === spans.length - 1} onClick={() => move(1)}><ArrowDown /></button>
          <button aria-label={'Delete part ' + (i+1)} onClick={() => change(spans.filter((_, j) => i !== j))}><Trash /></button>
        </div>
        <Input id={'part-' + i} maxLength={120} value={span.text} onChange={e => patch({text:e.target.value})} />
        <div className="flex flex-wrap items-center gap-1">
          <StudioColorField compact label="Text color" value={span.color ?? '#ffffff'} onChange={hex => patch({color:hex})} />
          <input aria-label="Font size" className="h-7 w-14 rounded border bg-card px-1" placeholder="Auto" type="number" min={8} max={96} value={span.size ?? ''} onChange={e => patch({size:e.target.value ? +e.target.value : undefined})} />
          {(['bold','italic'] as const).map(key => <button key={key} aria-label={key} aria-pressed={!!span[key]} className={cn('h-7 w-7 rounded border', span[key] && 'bg-primary text-primary-foreground', key === 'bold' ? 'font-bold' : 'italic')} onClick={() => patch({[key]: !span[key]})}>{key === 'bold' ? 'B' : 'I'}</button>)}
          <label className="flex items-center gap-1"><input type="checkbox" checked={!!span.highlight} onChange={e => patch({highlight:e.target.checked ? '#0F766E' : undefined})}/>Highlight</label>
          {span.highlight && <StudioColorField compact label="Highlight color" value={span.highlight} onChange={hex => patch({highlight:hex})} />}
        </div>
      </fieldset>;
    })}
  </section>;
}

const labelCls = 'block space-y-1 text-[11px] font-medium text-muted-foreground';
const selectCls = 'h-8 w-full rounded-md border bg-background px-2 text-xs text-foreground';
const inputCls = 'h-8 text-xs text-foreground';

const PLACEMENT_LABELS: Record<StudioBannerPlacement, string> = {
  belowLocationHeader: 'Below location header',
  belowMainTabs: 'Below main tabs',
  belowSearchBar: 'Below search bar',
  belowQuickFilters: 'Below quick filters',
  campaignHeadline: 'Campaign headline area',
  belowPromoCards: 'Below promo cards',
  aboveTrending: 'Above trending offers',
  betweenOfferSections: 'Between offer sections',
  belowCategories: 'Below categories',
  aboveBottomNav: 'Above bottom nav',
};

function ActionEditor({ action, onChange }: { action?: StudioAction; onChange: (next: StudioAction) => void }) {
  const current = action ?? { type: 'none' };
  return (
    <div className="space-y-2 rounded-lg border bg-muted/30 p-2">
      <label className={labelCls}>
        Click action
        <select
          className={selectCls}
          value={current.type}
          onChange={(e) => {
            const type = e.target.value as StudioAction['type'];
            switch (type) {
              case 'openOffer': onChange({ type, offerId: '000000000000000000000001' }); break;
              case 'openBusiness': onChange({ type, businessId: '000000000000000000000001' }); break;
              case 'openCategory': onChange({ type, category: 'Food' }); break;
              case 'openSearch': onChange({ type, query: '' }); break;
              case 'openTab': onChange({ type, tab: 'all' }); break;
              case 'applyFilter': onChange({ type, quickFilter: 'deals' }); break;
              case 'applyCoupon': onChange({ type, code: 'SAVE20' }); break;
              case 'openUrl': onChange({ type, url: 'https://inquiry.business' }); break;
              case 'openCampaign': onChange({ type, campaignIdentifier: 'festive-sale' }); break;
              default: onChange({ type } as StudioAction);
            }
          }}
        >
          <option value="none">None</option>
          <option value="openAllOffers">Explore all offers</option>
          <option value="openOffer">Open specific offer</option>
          <option value="openBusiness">Open business</option>
          <option value="openService">Open services</option>
          <option value="openCategory">Open category</option>
          <option value="openSearch">Open search</option>
          <option value="openTab">Switch tab</option>
          <option value="openSavedOffers">Open saved offers</option>
          <option value="openWallet">Open wallet</option>
          <option value="openProfile">Open profile</option>
          <option value="applyFilter">Apply quick filter</option>
          <option value="applyCoupon">Apply coupon code</option>
          <option value="openUrl">Open approved URL</option>
          <option value="openCampaign">Open campaign</option>
          <option value="openCreatePost">Create post</option>
          <option value="openEvents">Local events</option>
        </select>
      </label>
      {current.type === 'openOffer' && (
        <label className={labelCls}>Offer ID<Input className={inputCls} value={current.offerId} onChange={(e) => onChange({ type: 'openOffer', offerId: e.target.value })} /></label>
      )}
      {current.type === 'openBusiness' && (
        <label className={labelCls}>Business ID<Input className={inputCls} value={current.businessId} onChange={(e) => onChange({ type: 'openBusiness', businessId: e.target.value })} /></label>
      )}
      {current.type === 'openCategory' && (
        <label className={labelCls}>Category<Input className={inputCls} value={current.category} onChange={(e) => onChange({ type: 'openCategory', category: e.target.value })} /></label>
      )}
      {current.type === 'openSearch' && (
        <label className={labelCls}>Prefill search query<Input className={inputCls} value={current.query || ''} onChange={(e) => onChange({ type: 'openSearch', query: e.target.value })} /></label>
      )}
      {current.type === 'openTab' && (
        <label className={labelCls}>Target tab<select className={selectCls} value={current.tab} onChange={(e) => onChange({ type: 'openTab', tab: e.target.value as any })}>
          <option value="all">All</option><option value="popular">Popular</option><option value="offers">Offers</option><option value="nearby">Nearby</option>
          <option value="servicesTab">Services</option><option value="postTab">Post</option><option value="moreTab">More</option><option value="profileTab">Profile</option>
        </select></label>
      )}
      {current.type === 'applyFilter' && (
        <label className={labelCls}>Quick filter<select className={selectCls} value={current.quickFilter || 'all'} onChange={(e) => onChange({ ...current, quickFilter: e.target.value as any })}>
          <option value="all">All</option><option value="deals">30%+ OFF</option><option value="budget">Under ₹299</option>
        </select></label>
      )}
      {current.type === 'applyCoupon' && (
        <label className={labelCls}>Coupon code<Input className={inputCls} value={current.code} maxLength={24} onChange={(e) => onChange({ type: 'applyCoupon', code: e.target.value.toUpperCase() })} /></label>
      )}
      {current.type === 'openUrl' && (
        <label className={labelCls}>HTTPS URL<Input className={inputCls} type="url" value={current.url} onChange={(e) => onChange({ type: 'openUrl', url: e.target.value })} /></label>
      )}
      {current.type === 'openCampaign' && (
        <label className={labelCls}>Campaign slug<Input className={inputCls} value={current.campaignIdentifier} onChange={(e) => onChange({ type: 'openCampaign', campaignIdentifier: e.target.value })} /></label>
      )}
    </div>
  );
}

export function StudioRightPanel({
  layer,
  studio,
  scene,
  feed,
  assets,
  deviceWidth,
  onUpdateLayer,
  onUpdateScene,
  onUpdateStudio,
  onOpenPathEditor,
  onOpenAssetUpload,
}: {
  layer: StudioLayer | undefined;
  studio: UIStudioConfig;
  scene: StudioScene;
  feed: HomeFeed;
  assets: UIAnimationAsset[];
  deviceWidth: number;
  onUpdateLayer: (id: string, patch: Partial<StudioLayer>) => void;
  onUpdateScene: (patch: Partial<StudioScene>) => void;
  onUpdateStudio: (updater: (draft: UIStudioConfig) => void) => void;
  onOpenPathEditor: () => void;
  onOpenAssetUpload: () => void;
}) {
  const [mode, setMode] = useState<'layer' | 'home'>(layer ? 'layer' : 'home');
  const [homeTab, setHomeTab] = useState<'scene' | 'header' | 'tabs' | 'search' | 'filters' | 'promos' | 'banners' | 'sections'>('scene');
  const [selectedPromoIdx, setSelectedPromoIdx] = useState(0);
  const [selectedBannerIdx, setSelectedBannerIdx] = useState(0);
  const [svgErr, setSvgErr] = useState('');

  const tabConfig = studio.tabs?.[feed] ?? {};
  const promos = tabConfig.promoCards ?? [];
  const banners = tabConfig.banners ?? [];
  const activePromo = promos[selectedPromoIdx] ?? promos[0];
  const activeBanner = banners[selectedBannerIdx] ?? banners[0];
  const imageAssets = assets.filter((a) => a.kind === 'image' || a.kind === 'svg');
  const lottieAssets = assets.filter((a) => a.kind === 'lottie' || !a.kind);

  const patchTab = (patch: Partial<typeof tabConfig>) => onUpdateStudio((s) => {
    s.tabs ||= {};
    s.tabs[feed] = { ...(s.tabs[feed] ?? {}), ...patch };
  });

  const patchStyle = (patch: Partial<NonNullable<StudioLayer['style']>>) => {
    if (!layer) return;
    onUpdateLayer(layer.id, { style: { ...(layer.style ?? {}), ...patch } });
  };

  const addAnim = (kind: 'text' | 'element') => {
    if (!layer) return;
    const list = layer.animations ?? [];
    if (list.length >= 6) return;
    const anim: StudioAnimationSpec = {
      id: uid('anim'),
      kind,
      name: kind === 'text' ? 'letterByLetter' : 'float',
      durationMs: 1400,
      delayMs: 0,
      speed: 1,
      intensity: 1,
      distance: 12,
      angle: 10,
      scaleAmount: 0.14,
      easing: 'easeInOut',
      infinite: kind === 'element',
      trigger: 'onLoad',
    };
    onUpdateLayer(layer.id, { animations: [...list, anim] });
  };

  const updateAnim = (animId: string, patch: Partial<StudioAnimationSpec>) => {
    if (!layer) return;
    onUpdateLayer(layer.id, { animations: (layer.animations ?? []).map((a) => (a.id === animId ? { ...a, ...patch } : a)) });
  };

  const showingLayer = mode === 'layer' && layer;

  return (
    <aside className="flex h-full min-h-0 flex-col rounded-xl border bg-card text-xs shadow-sm">
      <div className="flex gap-1 border-b p-1" role="tablist" aria-label="Properties inspector mode">
        <button type="button" role="tab" aria-selected={mode === 'layer'} onClick={() => setMode('layer')}
          className={cn('flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 font-semibold',
            mode === 'layer' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted')}>
          <Sliders size={13} /> Layer
        </button>
        <button type="button" role="tab" aria-selected={mode === 'home'} onClick={() => setMode('home')}
          className={cn('flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 font-semibold',
            mode === 'home' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted')}>
          <Stack size={13} /> Home Sections
        </button>
      </div>

      {showingLayer ? (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
          <div className="flex items-center justify-between border-b pb-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-bold">{layer.name}</p>
              <p className="text-[10px] text-muted-foreground">{layer.type} · {Math.round((layer.width / 100) * deviceWidth)}×{Math.round((layer.height / 100) * scene.height)} px</p>
            </div>
            <label className="flex items-center gap-1 text-[10px]">
              <input type="checkbox" checked={!layer.hidden} onChange={(e) => onUpdateLayer(layer.id, { hidden: !e.target.checked })} /> Visible
            </label>
          </div>

          {/* Transform */}
          <section className="space-y-2">
            <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Transform (Normalized %)</h3>
            <div className="grid grid-cols-2 gap-2">
              {([['x', 'X %'], ['y', 'Y %'], ['width', 'Width %'], ['height', 'Height %']] as const).map(([field, lbl]) => (
                <label key={field} className={labelCls}>
                  {lbl}
                  <Input className={inputCls} type="number" step={0.5} value={layer[field]}
                    onChange={(e) => onUpdateLayer(layer.id, { [field]: Number(e.target.value) })} />
                </label>
              ))}
              <label className={labelCls}>Rotation (°)<Input className={inputCls} type="number" min={-360} max={360} value={layer.rotation ?? 0} onChange={(e) => onUpdateLayer(layer.id, { rotation: Number(e.target.value) })} /></label>
              <label className={labelCls}>Scale<Input className={inputCls} type="number" min={0.1} max={5} step={0.05} value={layer.scale ?? 1} onChange={(e) => onUpdateLayer(layer.id, { scale: Number(e.target.value) })} /></label>
            </div>
            <label className={labelCls}>
              Opacity · {Math.round((layer.style?.opacity ?? 1) * 100)}%
              <input type="range" className="w-full accent-primary" min={0} max={1} step={0.02} value={layer.style?.opacity ?? 1} onChange={(e) => patchStyle({ opacity: Number(e.target.value) })} />
            </label>
          </section>

          {layer.type === 'richText' && <RichTextEditor spans={layer.richSpans ?? []} change={richSpans => onUpdateLayer(layer.id, {richSpans})} />}
          {(['text', 'button', 'offerBadge', 'discountLabel', 'banner', 'promoCard'].includes(layer.type)) && (
            <section className="space-y-2 border-t pt-3">
              <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Copy & Typography</h3>
              <label className={labelCls}>Text (English)
                <Input className={inputCls}
                  value={layer.type === 'button' ? layer.buttonLabel?.en || '' : layer.type === 'offerBadge' ? layer.badgeText?.en || '' : layer.text?.en || ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (layer.type === 'button') onUpdateLayer(layer.id, { buttonLabel: { en: v, hi: layer.buttonLabel?.hi } });
                    else if (layer.type === 'offerBadge') onUpdateLayer(layer.id, { badgeText: { en: v, hi: layer.badgeText?.hi } });
                    else onUpdateLayer(layer.id, { text: { en: v, hi: layer.text?.hi } });
                  }} />
              </label>
              <label className={labelCls}>Text (Hindi)
                <Input className={inputCls}
                  value={layer.type === 'button' ? layer.buttonLabel?.hi || '' : layer.type === 'offerBadge' ? layer.badgeText?.hi || '' : layer.text?.hi || ''}
                  onChange={(e) => {
                    const hi = e.target.value || undefined;
                    if (layer.type === 'button') onUpdateLayer(layer.id, { buttonLabel: { en: layer.buttonLabel?.en || 'Explore', ...(hi ? { hi } : {}) } });
                    else if (layer.type === 'offerBadge') onUpdateLayer(layer.id, { badgeText: { en: layer.badgeText?.en || 'DEAL', ...(hi ? { hi } : {}) } });
                    else onUpdateLayer(layer.id, { text: { en: layer.text?.en || 'Title', ...(hi ? { hi } : {}) } });
                  }} />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <StudioColorField label="Text color" value={layer.style?.color || '#FFFFFF'} onChange={hex => patchStyle({ color: hex })} />
                <label className={labelCls}>Font size<Input className={inputCls} type="number" min={8} max={72} value={layer.style?.fontSize ?? 16} onChange={(e) => patchStyle({ fontSize: Number(e.target.value) })} /></label>
                <label className={labelCls}>Weight<select className={selectCls} value={layer.style?.fontWeight ?? '700'} onChange={(e) => patchStyle({ fontWeight: e.target.value as any })}>
                  {['400', '500', '600', '700', '800', '900'].map((w) => <option key={w} value={w}>{w}</option>)}
                </select></label>
                <label className={labelCls}>Align<select className={selectCls} value={layer.style?.textAlign ?? 'center'} onChange={(e) => patchStyle({ textAlign: e.target.value as any })}>
                  <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
                </select></label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className={labelCls}>Font<select className={selectCls} value={layer.style?.fontFamily ?? 'default'} onChange={(e) => patchStyle({ fontFamily: e.target.value as any })}>
                  <option value="default">Default Sans</option><option value="serif">Serif</option><option value="monospace">Monospace</option>
                </select></label>
                <label className={labelCls}>Letter spacing<Input className={inputCls} type="number" step={0.5} min={-2} max={12} value={layer.style?.letterSpacing ?? 0} onChange={(e) => patchStyle({ letterSpacing: Number(e.target.value) })} /></label>
              </div>
            </section>
          )}

          {['image', 'animatedImage', 'productImage', 'lottie', 'decorative'].includes(layer.type) && (
            <section className="space-y-2 border-t pt-3">
              <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Media Source</h3>
              <label className={labelCls}>
                {layer.type === 'lottie' ? 'Lottie Asset' : 'Image / SVG / GIF / WebP'}
                <select className={selectCls} value={layer.assetId || ''} onChange={(e) => onUpdateLayer(layer.id, { assetId: e.target.value || undefined })}>
                  <option value="">Select asset…</option>
                  {(layer.type === 'lottie' ? lottieAssets : imageAssets).map((a) => (
                    <option key={a._id} value={a._id}>{a.name} ({a.width}×{a.height})</option>
                  ))}
                </select>
              </label>
              <Button type="button" size="sm" variant="outline" className="h-7 w-full text-[11px]" onClick={onOpenAssetUpload}>Upload new asset</Button>
              {layer.type !== 'lottie' && (
                <label className={labelCls}>Image fit
                  <select className={selectCls} value={layer.fit || 'contain'} onChange={(e) => onUpdateLayer(layer.id, { fit: e.target.value as any })}>
                    <option value="contain">Contain (keep transparent cutout)</option><option value="cover">Cover</option><option value="fill">Stretch</option>
                  </select>
                </label>
              )}
              {layer.type === 'lottie' && (
                <div className="grid grid-cols-2 gap-2">
                  <label className={labelCls}>Speed<Input className={inputCls} type="number" step={0.25} min={0.25} max={3} value={layer.lottieSpeed ?? 1} onChange={(e) => onUpdateLayer(layer.id, { lottieSpeed: Number(e.target.value) })} /></label>
                  <label className={labelCls}>Loops (0=∞)<Input className={inputCls} type="number" min={0} max={20} value={layer.lottieLoopCount ?? 0} onChange={(e) => onUpdateLayer(layer.id, { lottieLoopCount: Number(e.target.value) })} /></label>
                </div>
              )}
            </section>
          )}

          {layer.type === 'shape' && (
            <section className="space-y-2 border-t pt-3">
              <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Shape</h3>
              <select className={selectCls} value={layer.shape || 'roundedRect'} onChange={(e) => onUpdateLayer(layer.id, { shape: e.target.value as StudioShapeKind })}>
                {['rect', 'roundedRect', 'circle', 'ellipse', 'pill', 'star', 'heart', 'triangle', 'diamond', 'burst', 'ribbon', 'line', 'ring'].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </section>
          )}

          {layer.type === 'svg' && (
            <section className="space-y-2 border-t pt-3">
              <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Sanitized SVG Markup</h3>
              <textarea
                rows={4}
                className="w-full rounded-md border bg-background p-2 font-mono text-[10px]"
                value={layer.svg || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (isSafeSvg(val)) { setSvgErr(''); onUpdateLayer(layer.id, { svg: val }); }
                  else setSvgErr('SVG rejected: only safe vector primitives without scripts/links/handlers are allowed.');
                }}
              />
              {svgErr && <p className="text-[10px] text-destructive">{svgErr}</p>}
            </section>
          )}

          {layer.type === 'particles' && layer.particles && (
            <section className="space-y-2 border-t pt-3">
              <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Particle Effect</h3>
              <label className={labelCls}>Effect
                <select className={selectCls} value={layer.particles.effect} onChange={(e) => onUpdateLayer(layer.id, { particles: { ...layer.particles!, effect: e.target.value as any } })}>
                  {PARTICLE_EFFECT_META.map((m) => <option key={m.id} value={m.id}>{m.emoji} {m.label}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className={labelCls}>Count ({layer.particles.count ?? 24})<input type="range" min={1} max={60} value={layer.particles.count ?? 24} onChange={(e) => onUpdateLayer(layer.id, { particles: { ...layer.particles!, count: Number(e.target.value) } })} className="w-full accent-primary" /></label>
                <label className={labelCls}>Speed<Input className={inputCls} type="number" step={0.1} min={0.2} max={3} value={layer.particles.speed ?? 1} onChange={(e) => onUpdateLayer(layer.id, { particles: { ...layer.particles!, speed: Number(e.target.value) } })} /></label>
                <StudioColorField label="Primary" value={layer.particles.color || '#FFFFFF'} onChange={hex => onUpdateLayer(layer.id, { particles: { ...layer.particles!, color: hex } })} />
                <StudioColorField label="Secondary" value={layer.particles.secondaryColor || '#FFD166'} onChange={hex => onUpdateLayer(layer.id, { particles: { ...layer.particles!, secondaryColor: hex } })} />
              </div>
            </section>
          )}

          {/* Style: Background, Gradient, Border, Shadow */}
          <section className="space-y-2 border-t pt-3">
            <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Appearance</h3>
            <div className="grid grid-cols-2 gap-2">
              <StudioColorField label="Fill color" value={layer.style?.backgroundColor && layer.style.backgroundColor.startsWith('#') ? layer.style.backgroundColor : '#0B4F3F'} onChange={hex => patchStyle({ backgroundColor: hex })} />
              <label className={labelCls}>Radius<Input className={inputCls} type="number" min={0} max={200} value={layer.style?.borderRadius ?? 0} onChange={(e) => patchStyle({ borderRadius: Number(e.target.value) })} /></label>
              <label className={labelCls}>Border width<Input className={inputCls} type="number" min={0} max={16} value={layer.style?.borderWidth ?? 0} onChange={(e) => patchStyle({ borderWidth: Number(e.target.value) })} /></label>
              <StudioColorField label="Border color" value={layer.style?.borderColor || '#FFFFFF'} onChange={hex => patchStyle({ borderColor: hex })} />
              <StudioColorField label="Grad Start" value={layer.style?.gradient?.colors?.[0] || '#0B4F3F'} onChange={hex => patchStyle({ gradient: { type: 'linear', angle: layer.style?.gradient?.angle ?? 165, colors: [hex, layer.style?.gradient?.colors?.[1] || '#062D27'] } })} />
              <StudioColorField label="Grad End" value={layer.style?.gradient?.colors?.[1] || '#062D27'} onChange={hex => patchStyle({ gradient: { type: 'linear', angle: layer.style?.gradient?.angle ?? 165, colors: [layer.style?.gradient?.colors?.[0] || '#0B4F3F', hex] } })} />
            </div>
            <label className="flex items-center gap-2 text-[11px]">
              <input type="checkbox" checked={Boolean(layer.style?.shadow)} onChange={(e) => patchStyle({ shadow: e.target.checked ? { color: '#000000', opacity: 0.25, radius: 10, offsetX: 0, offsetY: 4 } : undefined })} /> Drop shadow
            </label>
          </section>

          {/* Animations */}
          <section className="space-y-2 border-t pt-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Animations ({layer.animations?.length ?? 0}/6)</h3>
              <div className="flex gap-1">
                {['text', 'discountLabel', 'offerBadge', 'button'].includes(layer.type) && !layer.animations?.some(a => a.kind === 'text') && (
                  <Button type="button" size="sm" variant="outline" className="h-6 px-1.5 text-[10px]" onClick={() => addAnim('text')}>+ Text</Button>
                )}
                <Button type="button" size="sm" variant="outline" className="h-6 px-1.5 text-[10px]" onClick={() => addAnim('element')}>+ Motion</Button>
              </div>
            </div>
            {(layer.animations ?? []).map((anim) => (
              <div key={anim.id} className="space-y-1.5 rounded-lg border bg-muted/30 p-2">
                <div className="flex items-center justify-between gap-1">
                  <select className={cn(selectCls, 'h-7 flex-1 text-[11px]')} value={anim.name} onChange={(e) => updateAnim(anim.id, { name: e.target.value })}>
                    {(anim.kind === 'text' ? TEXT_ANIMATION_META : ELEMENT_ANIMATION_META).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                  <Button type="button" size="icon" variant="ghost" className="h-6 w-6 text-destructive" onClick={() => onUpdateLayer(layer.id, { animations: (layer.animations ?? []).filter((a) => a.id !== anim.id) })}><Trash size={11} /></Button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <label className={labelCls}>Duration ms<Input className="h-7 text-[11px]" type="number" step={100} min={100} max={30000} value={anim.durationMs} onChange={(e) => updateAnim(anim.id, { durationMs: Number(e.target.value) })} /></label>
                  <label className={labelCls}>Delay ms<Input className="h-7 text-[11px]" type="number" step={100} min={0} max={30000} value={anim.delayMs ?? 0} onChange={(e) => updateAnim(anim.id, { delayMs: Number(e.target.value) })} /></label>
                  <label className={labelCls}>Easing<select className={cn(selectCls, 'h-7 text-[11px]')} value={anim.easing ?? 'easeInOut'} onChange={(e) => updateAnim(anim.id, { easing: e.target.value as StudioEasing })}>{STUDIO_EASINGS.map((es) => <option key={es} value={es}>{es}</option>)}</select></label>
                  <label className={labelCls}>Trigger<select className={cn(selectCls, 'h-7 text-[11px]')} value={anim.trigger ?? 'onLoad'} onChange={(e) => updateAnim(anim.id, { trigger: e.target.value as StudioTrigger })}>{STUDIO_TRIGGERS.map((tr) => <option key={tr} value={tr}>{tr}</option>)}</select></label>
                </div>
                <div className="flex items-center justify-between pt-0.5 text-[10px]">
                  <label className="flex items-center gap-1"><input type="checkbox" checked={Boolean(anim.infinite)} onChange={(e) => updateAnim(anim.id, { infinite: e.target.checked })} /> Loop</label>
                  <label className="flex items-center gap-1"><input type="checkbox" checked={Boolean(anim.reverse)} onChange={(e) => updateAnim(anim.id, { reverse: e.target.checked })} /> Reverse</label>
                  <label className="flex items-center gap-1"><input type="checkbox" checked={Boolean(anim.alternate)} onChange={(e) => updateAnim(anim.id, { alternate: e.target.checked })} /> Alt</label>
                </div>
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" className="h-7 w-full gap-1 text-[11px]" onClick={onOpenPathEditor}>
              <Sparkle size={12} /> Edit Motion Path on Canvas
            </Button>
          </section>

          {/* Click Action */}
          <section className="space-y-2 border-t pt-3">
            <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Interactivity</h3>
            <label className="flex items-center gap-2 text-[11px]">
              <input type="checkbox" checked={Boolean(layer.interactive)} onChange={(e) => onUpdateLayer(layer.id, { interactive: e.target.checked, pointerEventsNone: !e.target.checked })} /> Enable tap action
            </label>
            <ActionEditor action={layer.action} onChange={(action) => onUpdateLayer(layer.id, { action, interactive: action.type !== 'none', pointerEventsNone: action.type === 'none' })} />
            <label className={labelCls}>Accessibility label<Input className={inputCls} value={layer.accessibilityLabel || ''} onChange={(e) => onUpdateLayer(layer.id, { accessibilityLabel: e.target.value || undefined })} /></label>
          </section>

          {/* Responsive */}
          <section className="space-y-2 border-t pt-3">
            <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Responsive Behavior</h3>
            <label className="flex items-center gap-2 text-[11px]">
              <input type="checkbox" checked={Boolean(layer.visibility?.hideWhenReducedMotion)} onChange={(e) => onUpdateLayer(layer.id, { visibility: { ...(layer.visibility ?? {}), hideWhenReducedMotion: e.target.checked } })} /> Hide when reduced motion enabled
            </label>
          </section>
        </div>
      ) : mode === 'layer' ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-muted-foreground">
          <p className="font-medium">Select a layer on the canvas</p>
          <p className="mt-1 text-[11px]">Or switch to <strong>Home Sections</strong> to customize header, tabs, search bar, promo cards & banners.</p>
          <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => setMode('home')}>Customize Home Sections</Button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap gap-1 border-b p-2">
            {(['scene', 'header', 'tabs', 'search', 'filters', 'promos', 'banners', 'sections'] as const).map((t) => (
              <button key={t} type="button" onClick={() => setHomeTab(t)}
                className={cn('rounded px-2 py-1 text-[10px] font-semibold capitalize', homeTab === t ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground')}>
                {t}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            {homeTab === 'scene' && (
              <>
                <label className={labelCls}>Scene height ({scene.height} px)<input type="range" min={80} max={380} step={5} value={scene.height} onChange={(e) => onUpdateScene({ height: Number(e.target.value) })} className="w-full accent-primary" /></label>
                <label className={labelCls}>Timeline duration (ms)<Input className={inputCls} type="number" step={500} min={1000} max={30000} value={scene.durationMs} onChange={(e) => onUpdateScene({ durationMs: Number(e.target.value) })} /></label>
                <div className="grid grid-cols-2 gap-2">
                  <StudioColorField label="Grad Start" value={scene.gradient?.colors?.[0] || '#0B4F3F'} onChange={hex => onUpdateScene({ gradient: { type: 'linear', angle: scene.gradient?.angle ?? 165, colors: [hex, scene.gradient?.colors?.[1] || '#062D27'] } })} />
                  <StudioColorField label="Grad End" value={scene.gradient?.colors?.[1] || '#062D27'} onChange={hex => onUpdateScene({ gradient: { type: 'linear', angle: scene.gradient?.angle ?? 165, colors: [scene.gradient?.colors?.[0] || '#0B4F3F', hex] } })} />
                </div>
                <label className={labelCls}>Background image<select className={selectCls} value={scene.backgroundAssetId || ''} onChange={(e) => onUpdateScene({ backgroundAssetId: e.target.value || undefined })}>
                  <option value="">None</option>{imageAssets.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
                </select></label>
              </>
            )}

            {homeTab === 'header' && (
              <>
                <label className={labelCls}>Header height ({studio.header?.height ?? 50} px)<input type="range" min={40} max={120} value={studio.header?.height ?? 50} onChange={(e) => onUpdateStudio((s) => { s.header = { ...(s.header ?? {}), height: Number(e.target.value) }; })} className="w-full accent-primary" /></label>
                <div className="grid grid-cols-2 gap-2">
                  <StudioColorField label="Bg Color" value={studio.header?.backgroundColor || '#06262F'} onChange={hex => onUpdateStudio((s) => { s.header = { ...(s.header ?? {}), backgroundColor: hex }; })} />
                  <StudioColorField label="Location text" value={studio.header?.textColor || '#FFFFFF'} onChange={hex => onUpdateStudio((s) => { s.header = { ...(s.header ?? {}), textColor: hex }; })} />
                  <StudioColorField label="Pin color" value={studio.header?.locationIconColor || '#FFD966'} onChange={hex => onUpdateStudio((s) => { s.header = { ...(s.header ?? {}), locationIconColor: hex }; })} />
                  <StudioColorField label="Menu icon" value={studio.header?.menuIconColor || '#FFFFFF'} onChange={hex => onUpdateStudio((s) => { s.header = { ...(s.header ?? {}), menuIconColor: hex }; })} />
                </div>
                <label className={labelCls}>Festive emoji<Input className={inputCls} maxLength={8} value={studio.header?.festiveArtworkEmoji || ''} onChange={(e) => onUpdateStudio((s) => { s.header = { ...(s.header ?? {}), festiveArtworkEmoji: e.target.value || undefined }; })} /></label>
                <label className={labelCls}>Header particles<select className={selectCls} value={studio.header?.particleEffect || ''} onChange={(e) => onUpdateStudio((s) => { s.header = { ...(s.header ?? {}), particleEffect: (e.target.value || undefined) as any }; })}>
                  <option value="">None</option>{PARTICLE_EFFECT_META.map((m) => <option key={m.id} value={m.id}>{m.emoji} {m.label}</option>)}
                </select></label>
                <label className={labelCls}>Header bg image<select className={selectCls} value={studio.header?.backgroundAssetId || ''} onChange={(e) => onUpdateStudio((s) => { s.header = { ...(s.header ?? {}), backgroundAssetId: e.target.value || undefined }; })}>
                  <option value="">None</option>{imageAssets.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
                </select></label>
              </>
            )}

            {homeTab === 'tabs' && (
              <>
                <p className="text-[11px] font-semibold">Active Tab: <span className="capitalize text-primary">{feed}</span></p>
                <div className="grid grid-cols-2 gap-2">
                  <label className={labelCls}>Label (EN)<Input className={inputCls} value={tabConfig.label?.en || ''} onChange={(e) => patchTab({ label: { en: e.target.value || feed, hi: tabConfig.label?.hi } })} /></label>
                  <label className={labelCls}>Label (HI)<Input className={inputCls} value={tabConfig.label?.hi || ''} onChange={(e) => patchTab({ label: { en: tabConfig.label?.en || feed, hi: e.target.value || undefined } })} /></label>
                  <label className={labelCls}>Emoji icon<Input className={inputCls} maxLength={8} value={tabConfig.emoji || ''} onChange={(e) => patchTab({ emoji: e.target.value || undefined })} /></label>
                  <label className={labelCls}>Icon size<Input className={inputCls} type="number" min={16} max={44} value={tabConfig.iconSize ?? 27} onChange={(e) => patchTab({ iconSize: Number(e.target.value) })} /></label>
                </div>
                <label className={labelCls}>Uploaded tab icon (PNG/WebP/SVG)<select className={selectCls} value={tabConfig.iconAssetId || ''} onChange={(e) => patchTab({ iconAssetId: e.target.value || undefined })}>
                  <option value="">Use emoji/default</option>{imageAssets.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
                </select></label>
                <label className={labelCls}>Animated Lottie icon<select className={selectCls} value={tabConfig.lottieAssetId || ''} onChange={(e) => patchTab({ lottieAssetId: e.target.value || undefined })}>
                  <option value="">None</option>{lottieAssets.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
                </select></label>
                <div className="grid grid-cols-2 gap-2">
                  <label className={labelCls}>Shape<select className={selectCls} value={tabConfig.shape || 'folder'} onChange={(e) => patchTab({ shape: e.target.value as any })}>
                    <option value="folder">Folder</option><option value="pill">Pill</option><option value="rounded">Rounded</option><option value="underline">Underline</option><option value="card">Card</option>
                  </select></label>
                  <label className={labelCls}>Selection anim<select className={selectCls} value={tabConfig.selectionAnimation || 'bounce'} onChange={(e) => patchTab({ selectionAnimation: e.target.value as any })}>
                    <option value="none">None</option><option value="bounce">Bounce</option><option value="pulse">Pulse</option><option value="scale">Scale</option><option value="wiggle">Wiggle</option><option value="pop">Pop</option>
                  </select></label>
                  <StudioColorField label="Tab theme bg" value={tabConfig.backgroundThemeColor || '#0B4F3F'} onChange={hex => patchTab({ backgroundThemeColor: hex })} />
                  <StudioColorField label="Indicator color" value={tabConfig.activeIndicatorColor || '#FFD966'} onChange={hex => patchTab({ activeIndicatorColor: hex })} />
                </div>
                <label className="flex items-center gap-2 text-[11px]"><input type="checkbox" checked={Boolean(tabConfig.hideDefaultShortcuts)} onChange={(e) => patchTab({ hideDefaultShortcuts: e.target.checked })} /> Hide default shortcut cards</label>
              </>
            )}

            {homeTab === 'search' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <StudioColorField label="Bg Color" value={studio.search?.backgroundColor || '#FFFFFF'} onChange={hex => onUpdateStudio((s) => { s.search = { ...(s.search ?? {}), backgroundColor: hex }; })} />
                  <label className={labelCls}>Border Radius<Input className={inputCls} type="number" min={0} max={32} value={studio.search?.borderRadius ?? 12} onChange={(e) => onUpdateStudio((s) => { s.search = { ...(s.search ?? {}), borderRadius: Number(e.target.value) }; })} /></label>
                  <label className={labelCls}>Animation<select className={selectCls} value={studio.search?.placeholderAnimation || 'slide'} onChange={(e) => onUpdateStudio((s) => { s.search = { ...(s.search ?? {}), placeholderAnimation: e.target.value as any }; })}>
                    <option value="slide">Slide</option><option value="fade">Fade</option><option value="typewriter">Typewriter</option><option value="static">Static</option>
                  </select></label>
                  <label className={labelCls}>Interval ms<Input className={inputCls} type="number" step={200} min={1000} max={15000} value={studio.search?.rotationIntervalMs ?? 3200} onChange={(e) => onUpdateStudio((s) => { s.search = { ...(s.search ?? {}), rotationIntervalMs: Number(e.target.value) }; })} /></label>
                </div>
                <label className={labelCls}>Suggestions (one per line)
                  <textarea rows={5} className="w-full rounded-md border bg-background p-2 text-xs"
                    value={(studio.search?.suggestions ?? []).join('\n')}
                    onChange={(e) => onUpdateStudio((s) => {
                      s.search = { ...(s.search ?? {}), suggestions: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 12) };
                    })} />
                </label>
                <div className="flex gap-3 text-[11px]">
                  <label className="flex items-center gap-1"><input type="checkbox" checked={studio.search?.showMic !== false} onChange={(e) => onUpdateStudio((s) => { s.search = { ...(s.search ?? {}), showMic: e.target.checked }; })} /> Mic</label>
                  <label className="flex items-center gap-1"><input type="checkbox" checked={studio.search?.showCamera !== false} onChange={(e) => onUpdateStudio((s) => { s.search = { ...(s.search ?? {}), showCamera: e.target.checked }; })} /> Camera</label>
                </div>
                <label className={labelCls}>Festive emoji<Input className={inputCls} maxLength={8} value={studio.search?.decorationEmoji || ''} onChange={(e) => onUpdateStudio((s) => { s.search = { ...(s.search ?? {}), decorationEmoji: e.target.value || undefined }; })} /></label>
              </>
            )}

            {homeTab === 'filters' && (
              <>
                {(['all', 'deals', 'budget'] as const).map((k) => {
                  const item = studio.quickFilters?.items?.[k] ?? {};
                  return (
                    <div key={k} className="grid grid-cols-[56px_1fr] gap-2 rounded-lg border p-2">
                      <label className={labelCls}>Emoji<Input className={inputCls} maxLength={6} value={item.emoji || ''} onChange={(e) => onUpdateStudio((s) => {
                        s.quickFilters = { ...(s.quickFilters ?? {}), items: { ...(s.quickFilters?.items ?? {}), [k]: { ...item, emoji: e.target.value || undefined } } };
                      })} /></label>
                      <label className={labelCls}>{k === 'all' ? 'All label' : k === 'deals' ? '30%+ OFF label' : 'Under ₹299 label'}
                        <Input className={inputCls} value={item.label?.en || ''} placeholder={k === 'all' ? 'All' : k === 'deals' ? '30%+ OFF' : 'Under ₹299'} onChange={(e) => onUpdateStudio((s) => {
                          s.quickFilters = { ...(s.quickFilters ?? {}), items: { ...(s.quickFilters?.items ?? {}), [k]: { ...item, label: e.target.value ? { en: e.target.value } : undefined } } };
                        })} />
                      </label>
                    </div>
                  );
                })}
                <div className="grid grid-cols-2 gap-2">
                  <StudioColorField label="Active color" value={studio.quickFilters?.activeColor || '#FFD966'} onChange={hex => onUpdateStudio((s) => { s.quickFilters = { ...(s.quickFilters ?? {}), activeColor: hex }; })} />
                  <label className={labelCls}>Indicator<select className={selectCls} value={studio.quickFilters?.indicatorStyle || 'underline'} onChange={(e) => onUpdateStudio((s) => { s.quickFilters = { ...(s.quickFilters ?? {}), indicatorStyle: e.target.value as any }; })}>
                    <option value="underline">Underline</option><option value="pill">Pill</option><option value="border">Border</option>
                  </select></label>
                </div>
              </>
            )}

            {homeTab === 'promos' && (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Promo Cards ({promos.length}/10)</span>
                  <Button type="button" size="sm" className="h-7 gap-1 px-2 text-[11px]" disabled={promos.length >= 10} onClick={() => {
                    const card: StudioPromoCard = {
                      id: uid('promo'), title: { en: 'Special Offer' }, discountBadge: { en: '30% OFF' }, price: '₹199', ctaLabel: { en: 'Shop' },
                      gradient: { type: 'linear', colors: ['#157A60', '#0B4F3F'], angle: 135 }, textColor: '#FFFFFF', borderRadius: 16, width: 122, height: 112, pressAnimation: 'scale',
                    };
                    patchTab({ promoCards: [...promos, card] });
                    setSelectedPromoIdx(promos.length);
                  }}><Plus size={12} /> Add</Button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className={labelCls}>Layout<select className={selectCls} value={tabConfig.promoLayout || 'horizontal'} onChange={(e) => patchTab({ promoLayout: e.target.value as any })}>
                    <option value="horizontal">Horizontal scroll</option><option value="carousel">Carousel</option><option value="grid">Grid</option>
                  </select></label>
                  <label className="flex items-center gap-1.5 pt-4 text-[11px]"><input type="checkbox" checked={Boolean(tabConfig.promoAutoPlay)} onChange={(e) => patchTab({ promoAutoPlay: e.target.checked })} /> Autoplay</label>
                </div>
                {promos.length > 0 && (
                  <div className="flex gap-1">
                    <select className={cn(selectCls, 'flex-1')} value={selectedPromoIdx} onChange={(e) => setSelectedPromoIdx(Number(e.target.value))}>
                      {promos.map((c, i) => <option key={c.id} value={i}>{i + 1}. {c.title.en}</option>)}
                    </select>
                    <Button type="button" size="icon" variant="outline" className="h-8 w-8" disabled={selectedPromoIdx === 0} onClick={() => {
                      const next = [...promos]; [next[selectedPromoIdx - 1], next[selectedPromoIdx]] = [next[selectedPromoIdx], next[selectedPromoIdx - 1]];
                      patchTab({ promoCards: next }); setSelectedPromoIdx(selectedPromoIdx - 1);
                    }}><ArrowUp size={12} /></Button>
                    <Button type="button" size="icon" variant="outline" className="h-8 w-8" disabled={selectedPromoIdx >= promos.length - 1} onClick={() => {
                      const next = [...promos]; [next[selectedPromoIdx + 1], next[selectedPromoIdx]] = [next[selectedPromoIdx], next[selectedPromoIdx + 1]];
                      patchTab({ promoCards: next }); setSelectedPromoIdx(selectedPromoIdx + 1);
                    }}><ArrowDown size={12} /></Button>
                    <Button type="button" size="icon" variant="outline" className="h-8 w-8 text-destructive" onClick={() => {
                      patchTab({ promoCards: promos.filter((_, i) => i !== selectedPromoIdx) }); setSelectedPromoIdx(0);
                    }}><Trash size={12} /></Button>
                  </div>
                )}
                {activePromo && (() => {
                  const updateP = (p: Partial<StudioPromoCard>) => patchTab({ promoCards: promos.map((c, i) => (i === selectedPromoIdx ? { ...c, ...p } : c)) });
                  return (
                    <div className="space-y-2 rounded-lg border p-2.5">
                      <label className={labelCls}>Title<Input className={inputCls} value={activePromo.title.en} onChange={(e) => updateP({ title: { en: e.target.value } })} /></label>
                      <div className="grid grid-cols-2 gap-2">
                        <label className={labelCls}>Badge<Input className={inputCls} value={activePromo.discountBadge?.en || ''} onChange={(e) => updateP({ discountBadge: e.target.value ? { en: e.target.value } : undefined })} /></label>
                        <label className={labelCls}>Price<Input className={inputCls} value={activePromo.price || ''} onChange={(e) => updateP({ price: e.target.value || undefined })} /></label>
                        <label className={labelCls}>CTA Label<Input className={inputCls} value={activePromo.ctaLabel?.en || ''} onChange={(e) => updateP({ ctaLabel: e.target.value ? { en: e.target.value } : undefined })} /></label>
                        <label className={labelCls}>Animation<select className={selectCls} value={activePromo.continuousAnimation || ''} onChange={(e) => updateP({ continuousAnimation: (e.target.value || undefined) as any })}>
                          <option value="">None</option>{STUDIO_ELEMENT_ANIMATIONS.map((a) => <option key={a} value={a}>{a}</option>)}
                        </select></label>
                      </div>
                      <label className={labelCls}>Product image<select className={selectCls} value={activePromo.imageAssetId || ''} onChange={(e) => updateP({ imageAssetId: e.target.value || undefined })}>
                        <option value="">None</option>{imageAssets.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
                      </select></label>
                      <label className={labelCls}>Cutout PNG<select className={selectCls} value={activePromo.cutoutAssetId || ''} onChange={(e) => updateP({ cutoutAssetId: e.target.value || undefined })}>
                        <option value="">None</option>{imageAssets.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
                      </select></label>
                      <ActionEditor action={activePromo.action} onChange={(action) => updateP({ action })} />
                    </div>
                  );
                })()}
              </>
            )}

            {homeTab === 'banners' && (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Banners ({banners.length}/8)</span>
                  <Button type="button" size="sm" className="h-7 gap-1 px-2 text-[11px]" disabled={banners.length >= 8} onClick={() => {
                    const b: StudioBanner = {
                      id: uid('banner'), name: 'Discount Banner', placement: 'aboveTrending', kind: 'discount', height: 86, borderRadius: 16,
                      gradient: { type: 'linear', colors: ['#0F766E', '#06262F'], angle: 110 }, textColor: '#FFFFFF',
                      title: { en: 'Festive Deal Drop' }, subtitle: { en: 'Save up to 50% nearby' }, discountText: { en: '50% OFF' }, ctaLabel: { en: 'Claim' },
                      action: { type: 'openAllOffers' },
                    };
                    patchTab({ banners: [...banners, b] });
                    setSelectedBannerIdx(banners.length);
                  }}><Plus size={12} /> Add</Button>
                </div>
                {banners.length > 0 && (
                  <div className="flex gap-1">
                    <select className={cn(selectCls, 'flex-1')} value={selectedBannerIdx} onChange={(e) => setSelectedBannerIdx(Number(e.target.value))}>
                      {banners.map((b, i) => <option key={b.id} value={i}>{i + 1}. {b.name}</option>)}
                    </select>
                    <Button type="button" size="icon" variant="outline" className="h-8 w-8 text-destructive" onClick={() => {
                      patchTab({ banners: banners.filter((_, i) => i !== selectedBannerIdx) }); setSelectedBannerIdx(0);
                    }}><Trash size={12} /></Button>
                  </div>
                )}
                {activeBanner && (() => {
                  const updateB = (p: Partial<StudioBanner>) => patchTab({ banners: banners.map((b, i) => (i === selectedBannerIdx ? { ...b, ...p } : b)) });
                  return (
                    <div className="space-y-2 rounded-lg border p-2.5">
                      <label className={labelCls}>Name<Input className={inputCls} value={activeBanner.name} onChange={(e) => updateB({ name: e.target.value })} /></label>
                      <label className={labelCls}>Placement<select className={selectCls} value={activeBanner.placement} onChange={(e) => updateB({ placement: e.target.value as StudioBannerPlacement })}>
                        {STUDIO_BANNER_PLACEMENTS.map((pl) => <option key={pl} value={pl}>{PLACEMENT_LABELS[pl]}</option>)}
                      </select></label>
                      <label className={labelCls}>Banner type<select className={selectCls} value={activeBanner.kind} onChange={(e) => updateB({ kind: e.target.value as StudioBanner['kind'] })}>
                        {['static', 'animated', 'carousel', 'lottie', 'layered', 'coupon', 'discount', 'countdown'].map((k) => <option key={k} value={k}>{k}</option>)}
                      </select></label>
                      <label className={labelCls}>Title<Input className={inputCls} value={activeBanner.title?.en || ''} onChange={(e) => updateB({ title: { en: e.target.value } })} /></label>
                      <label className={labelCls}>Subtitle<Input className={inputCls} value={activeBanner.subtitle?.en || ''} onChange={(e) => updateB({ subtitle: e.target.value ? { en: e.target.value } : undefined })} /></label>
                      {activeBanner.kind === 'coupon' && <label className={labelCls}>Coupon code<Input className={inputCls} value={activeBanner.couponCode || ''} onChange={(e) => updateB({ couponCode: e.target.value.toUpperCase() || undefined })} /></label>}
                      {activeBanner.kind === 'countdown' && <>
                        <label className={labelCls}>Ends at · {Intl.DateTimeFormat().resolvedOptions().timeZone}
                          <Input className={inputCls} type="datetime-local" value={localDateTime(activeBanner.countdownEndsAt)}
                            onChange={e => updateB({countdownEndsAt: e.target.value ? new Date(e.target.value).toISOString() : undefined})} />
                        </label>
                        {(['en','hi'] as const).map(lang => <label key={lang} className={labelCls}>Expired message ({lang})
                          <Input className={inputCls} maxLength={120} placeholder="Ended" value={activeBanner.countdownExpiredText?.[lang] ?? ''}
                            onChange={e => {
                              const message = {en:'', ...activeBanner.countdownExpiredText, [lang]:e.target.value};
                              updateB({countdownExpiredText: message.en || message.hi ? {...message, en:message.en || 'Ended'} : undefined});
                            }} />
                        </label>)}
                      </>}
                      <label className={labelCls}>Banner image<select className={selectCls} value={activeBanner.assetId || ''} onChange={(e) => updateB({ assetId: e.target.value || undefined })}>
                        <option value="">None</option>{imageAssets.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
                      </select></label>
                      <ActionEditor action={activeBanner.action} onChange={(action) => updateB({ action })} />
                    </div>
                  );
                })()}
              </>
            )}

            {homeTab === 'sections' && (
              <>
                <h4 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Section Headings</h4>
                <label className={labelCls}>Trending title<Input className={inputCls} value={studio.sections?.trending?.title?.en || ''} placeholder="Trending Near You" onChange={(e) => onUpdateStudio((s) => { s.sections = { ...(s.sections ?? {}), trending: { ...(s.sections?.trending ?? {}), title: e.target.value ? { en: e.target.value } : undefined } }; })} /></label>
                <label className={labelCls}>Categories title<Input className={inputCls} value={studio.sections?.categories?.title?.en || ''} placeholder="Explore by category" onChange={(e) => onUpdateStudio((s) => { s.sections = { ...(s.sections ?? {}), categories: { ...(s.sections?.categories ?? {}), title: e.target.value ? { en: e.target.value } : undefined } }; })} /></label>
                <label className={labelCls}>Empty state title<Input className={inputCls} value={studio.sections?.emptyStateTitle?.en || ''} placeholder="No nearby offers yet" onChange={(e) => onUpdateStudio((s) => { s.sections = { ...(s.sections ?? {}), emptyStateTitle: e.target.value ? { en: e.target.value } : undefined }; })} /></label>
                <h4 className="border-t pt-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Bottom Nav & Refresh</h4>
                <div className="grid grid-cols-2 gap-2">
                  <StudioColorField label="Nav bg" value={studio.sections?.bottomNav?.backgroundColor || '#FFFFFF'} onChange={hex => onUpdateStudio((s) => { s.sections = { ...(s.sections ?? {}), bottomNav: { ...(s.sections?.bottomNav ?? {}), backgroundColor: hex } }; })} />
                  <StudioColorField label="Nav active" value={studio.sections?.bottomNav?.activeColor || '#E11D74'} onChange={hex => onUpdateStudio((s) => { s.sections = { ...(s.sections ?? {}), bottomNav: { ...(s.sections?.bottomNav ?? {}), activeColor: hex } }; })} />
                  <StudioColorField label="Refresh tint" value={studio.sections?.refreshTintColor || '#118F91'} onChange={hex => onUpdateStudio((s) => { s.sections = { ...(s.sections ?? {}), refreshTintColor: hex }; })} />
                  <StudioColorField label="Offer card bg" value={studio.sections?.offerCard?.cardBackgroundColor || '#FFFFFF'} onChange={hex => onUpdateStudio((s) => { s.sections = { ...(s.sections ?? {}), offerCard: { ...(s.sections?.offerCard ?? {}), cardBackgroundColor: hex } }; })} />
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
