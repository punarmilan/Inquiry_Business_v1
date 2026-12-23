import { useEffect, useState } from 'react';
import { StudioTextPreview } from './StudioTextPreview';
import { CheckCircle, ArrowDown, ArrowUp, Pause, Play, Plus, Sparkle, Trash } from '@phosphor-icons/react';
import type {
  StudioAnimationSpec,
  StudioImageSequence,
  StudioLayer,
  StudioMotionPath,
  StudioParticleEffect,
  StudioScene,
} from '../../../../../mobile/frontend/src/types/uiStudio';
import { ELEMENT_ANIMATION_META, TEXT_ANIMATION_META, motionPathToSvgD, sampleMotionPath } from '../../../../../mobile/frontend/src/utils/uiMotion';
import { PARTICLE_EFFECT_META } from '../../../../../mobile/frontend/src/utils/uiParticles';
import type { UIAnimationAsset } from '@/api/ui';
import { UIImagePreview } from '@/components/hyperlocal/UIVisualAssets';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { uid } from './studioUtils';

function textOf(layer: StudioLayer) {
  return layer.buttonLabel?.en || layer.badgeText?.en || layer.text?.en || layer.name;
}

function TextSample({ layer, animation, locale }: {
  layer: StudioLayer; animation?: StudioAnimationSpec; locale: 'en' | 'hi';
}) {
  const [time, setTime] = useState(0);
  const [run, setRun] = useState(0);
  const duration = animation?.durationMs ?? 0;
  const delay = animation?.delayMs ?? 0;
  const loop = animation?.infinite;
  useEffect(() => {
    if (!duration) return;
    if (!run && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTime(delay + duration);
      return;
    }
    const start = performance.now();
    let frame = 0;
    function tick(now: number) {
      const ms = now - start;
      setTime(ms);
      if (loop || ms < delay + duration) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [duration, delay, loop, run]);
  const preset = TEXT_ANIMATION_META.find(item => item.id === animation?.name);
  return <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
    <div className="min-w-0 flex-1 text-xs" role="status">
      <div className="text-muted-foreground">Selected text</div>
      <div className="my-1 truncate text-sm font-bold">{textOf(layer)}</div>
      <span className="text-primary">{preset ? preset.label + ' · ' + duration + ' ms' : 'Choose a text animation'}</span>
    </div>
    <div aria-label="Text preview" className="h-16 w-full overflow-hidden rounded-lg bg-gradient-to-r from-slate-900 to-blue-900 sm:w-2/5">
      <StudioTextPreview layer={layer} locale={locale} playheadMs={time} />
    </div>
    <Button variant="outline" size="sm" disabled={!preset} onClick={() => setRun(r => r+1)}><Play />Replay</Button>
  </div>;
}

export function StudioAnimationTab({
  scene,
  locale,
  selectedLayer,
  assets,
  onSelectLayer,
  onUpdateLayer,
  onAddParticleLayer,
  onAddSequenceLayer,
  onJumpToCanvasPath,
}: {
  scene: StudioScene;
  locale: 'en' | 'hi';
  selectedLayer?: StudioLayer;
  assets: UIAnimationAsset[];
  onSelectLayer: (id: string) => void;
  onUpdateLayer: (id: string, patch: Partial<StudioLayer>) => void;
  onAddParticleLayer: (effect: StudioParticleEffect) => void;
  onAddSequenceLayer: (seq: StudioImageSequence) => void;
  onJumpToCanvasPath: () => void;
}) {
  const [section, setSection] = useState<'presets' | 'paths' | 'sequences' | 'particles'>('presets');
  const seqMode: StudioImageSequence['mode'] = 'frames';
  const seqFps = 6;
  const seqTransition: StudioImageSequence['transition'] = 'crossfade';
  const seqPingPong = false;
  const seqReverse = false;
  const [seqPlaying, setSeqPlaying] = useState(true);
  const [seqIdx, setSeqIdx] = useState(0);
  const [pathProgress, setPathProgress] = useState(0);

  const imageAssets = assets.filter((a) => a.kind === 'image' || a.kind === 'svg');
  const targetSeq = selectedLayer?.imageSequence;
  const seqFrames = targetSeq?.frames ?? [];
  const path = selectedLayer?.motionPath;

  useEffect(() => {
    if (section !== 'sequences' || !seqPlaying || seqFrames.length < 2) return;
    const ms = Math.max(80, Math.round(1000 / Math.max(0.5, targetSeq?.fps ?? seqFps)));
    const timer = window.setInterval(() => setSeqIdx((i) => (i + 1) % seqFrames.length), ms);
    return () => window.clearInterval(timer);
  }, [section, seqPlaying, seqFrames.length, targetSeq?.fps, seqFps]);

  useEffect(() => {
    if (section !== 'paths' || !path) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = ((now - start) / 2800) % 1;
      setPathProgress(p);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [section, path]);

  const [replay, setReplay] = useState(0);
  const canAnimateText = selectedLayer && ['text', 'button', 'discountLabel', 'offerBadge'].includes(selectedLayer.type);
  const current = selectedLayer?.animations?.find(a => a.kind === 'text' && !a.paused);
  const full = (selectedLayer?.animations?.length ?? 0) >= 6;
  const applyPreset = (kind: 'text' | 'element', name: string) => {
    if (!selectedLayer) return;
    const all = selectedLayer.animations ?? [];
    const existing = kind === 'text' ? all.filter(a => a.kind !== 'text') : all;
    if (kind === 'text') setReplay(r => r + 1);
    if (kind === 'text' && current?.name === name && all.length === existing.length + 1) return;
    if (kind === 'element' && existing.some(a => a.kind === kind && a.name === name && !a.paused)) return;
    if (existing.length >= 6) return;
    const anim: StudioAnimationSpec = {
      id: uid('anim'),
      kind,
      name,
      durationMs: kind === 'text' ? 1400 : 2200,
      delayMs: 0,
      speed: 1,
      intensity: 1,
      distance: 14,
      angle: 12,
      scaleAmount: 0.14,
      easing: 'easeInOut',
      infinite: ['float', 'breathe', 'bounce', 'pulse', 'rotate', 'spin', 'swing', 'wave', 'orbit', 'shine', 'charBounce', 'charWave', 'glow', 'shimmer', 'sparkle', 'gradientMove'].includes(name),
      trigger: 'onLoad',
    };
    onUpdateLayer(selectedLayer.id, { animations: [...existing, anim] });
  };

  const setPathMode = (mode: StudioMotionPath['mode']) => {
    if (!selectedLayer) return;
    const defaultPath: StudioMotionPath = mode === 'circular'
      ? { mode: 'circular', points: [{ x: 50, y: 50 }], radius: 22, loop: true, followRotation: false, speed: 1 }
      : mode === 'line'
        ? { mode: 'line', points: [{ x: 15, y: 80 }, { x: 85, y: 20 }], autoReverse: true, loop: true, speed: 1 }
        : mode === 'curved'
          ? { mode: 'curved', points: [{ x: 12, y: 78, cx1: 50, cy1: 12 }, { x: 88, y: 26 }], autoReverse: true, loop: true, followRotation: true, speed: 1 }
          : { mode: 'bezier', points: [{ x: 10, y: 75, cx1: 35, cy1: 10, cx2: 65, cy2: 95 }, { x: 90, y: 25 }], autoReverse: true, loop: true, followRotation: true, speed: 1 };
    onUpdateLayer(selectedLayer.id, { motionPath: defaultPath });
  };

  const dotSample = path ? sampleMotionPath(path, pathProgress) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3 shadow-sm">
        <div className="flex flex-wrap gap-1">
          {([
            ['presets', 'Animation Presets'],
            ['paths', 'Motion Path Editor'],
            ['sequences', 'Image Sequence Studio'],
            ['particles', 'Background & Particles (19)'],
          ] as const).map(([key, label]) => (
            <Button key={key} type="button" size="sm" variant={section === key ? 'default' : 'ghost'} onClick={() => setSection(key)}>
              {label}
            </Button>
          ))}
        </div>

        <label className="flex items-center gap-2 text-xs">
          <span className="font-medium text-muted-foreground">Target layer:</span>
          <select className="h-9 min-w-0 max-w-[48vw] rounded-md border border-primary bg-primary/10 px-2 text-xs font-semibold sm:max-w-80" value={selectedLayer?.id || ''} onChange={(e) => e.target.value && onSelectLayer(e.target.value)}>
            <option value="">Select layer…</option>
            {scene.layers.map((l) => <option key={l.id} value={l.id}>{textOf(l)} ({l.type}){l.name !== textOf(l) ? " · " + l.name : ""}</option>)}
          </select>
        </label>
      </div>

      {section === 'presets' && canAnimateText && selectedLayer && (
        <TextSample key={selectedLayer.id + ':' + current?.id + ':' + replay} layer={selectedLayer} animation={current} locale={locale} />
      )}
      {section === 'presets' && full && <p role="status" className="text-sm">Six effects on this layer. Remove one in Design Studio to add another.</p>}
      {section === 'presets' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
            <h3 className="text-sm font-semibold">Text Animations (21)</h3>
            <p className="text-xs text-muted-foreground">{canAnimateText ? 'Choose one text effect. Click the selected effect to replay it.' : 'Select a text, discount label, badge or button in Target layer.'}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {TEXT_ANIMATION_META.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={!canAnimateText || (full && !selectedLayer?.animations?.some(a => a.kind === 'text'))}
                  aria-pressed={current?.name === item.id}
                  onClick={() => applyPreset('text', item.id)}
                  className="rounded-lg border bg-background p-2.5 text-left text-xs transition-colors hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary/15 aria-pressed:ring-1 aria-pressed:ring-primary disabled:opacity-40"
                >
                  <span className="flex items-center justify-between gap-1 font-semibold">{item.label}
                    {(current?.name === item.id) && <CheckCircle className="shrink-0 text-primary" size={17} weight="fill" />}
                  </span>
                  <span className="text-[10px] capitalize text-muted-foreground">{item.group}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
            <h3 className="text-sm font-semibold">Image, Icon & Shape Animations (25)</h3>
            <p className="text-xs text-muted-foreground">Stack multiple compatible animations (e.g. Floating + Gentle Rotate) on any ordinary image.</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {ELEMENT_ANIMATION_META.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={!selectedLayer || full}
                  aria-pressed={selectedLayer?.animations?.some(a => a.kind === 'element' && a.name === item.id && !a.paused) ?? false}
                  onClick={() => applyPreset('element', item.id)}
                  className="rounded-lg border bg-background p-2.5 text-left text-xs transition-colors hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary/15 aria-pressed:ring-1 aria-pressed:ring-primary disabled:opacity-40"
                >
                  <span className="flex items-center justify-between gap-1 font-semibold">{item.label}
                    {(selectedLayer?.animations?.some(a => a.kind === 'element' && a.name === item.id && !a.paused) ?? false) && <CheckCircle className="shrink-0 text-primary" size={17} weight="fill" />}
                  </span>
                  <span className="text-[10px] capitalize text-muted-foreground">{item.group}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {section === 'paths' && (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <section className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
            <h3 className="text-sm font-semibold">Motion Path Modes</h3>
            <div className="grid grid-cols-2 gap-2">
              {(['line', 'curved', 'circular', 'bezier'] as const).map((m) => (
                <Button key={m} type="button" size="sm" variant={path?.mode === m ? 'default' : 'outline'} disabled={!selectedLayer} className="capitalize" onClick={() => setPathMode(m)}>
                  {m}
                </Button>
              ))}
            </div>
            {path && selectedLayer && (
              <div className="space-y-2 border-t pt-3 text-xs">
                <label className="block space-y-1">Speed ({path.speed ?? 1}×)<input type="range" min={0.2} max={3} step={0.1} value={path.speed ?? 1} onChange={(e) => onUpdateLayer(selectedLayer.id, { motionPath: { ...path, speed: Number(e.target.value) } })} className="w-full accent-primary" /></label>
                {path.mode === 'circular' && (
                  <label className="block space-y-1">Orbit radius ({path.radius ?? 22}%)<input type="range" min={5} max={45} value={path.radius ?? 22} onChange={(e) => onUpdateLayer(selectedLayer.id, { motionPath: { ...path, radius: Number(e.target.value) } })} className="w-full accent-primary" /></label>
                )}
                <div className="flex flex-wrap gap-3 pt-1">
                  <label className="flex items-center gap-1"><input type="checkbox" checked={Boolean(path.loop)} onChange={(e) => onUpdateLayer(selectedLayer.id, { motionPath: { ...path, loop: e.target.checked } })} /> Loop</label>
                  <label className="flex items-center gap-1"><input type="checkbox" checked={Boolean(path.autoReverse)} onChange={(e) => onUpdateLayer(selectedLayer.id, { motionPath: { ...path, autoReverse: e.target.checked } })} /> Auto-reverse</label>
                  <label className="flex items-center gap-1"><input type="checkbox" checked={Boolean(path.followRotation)} onChange={(e) => onUpdateLayer(selectedLayer.id, { motionPath: { ...path, followRotation: e.target.checked } })} /> Follow tangent</label>
                </div>
                <div className="flex gap-2 pt-2">
                  <Button type="button" size="sm" variant="default" className="flex-1 gap-1" onClick={onJumpToCanvasPath}><Sparkle size={12} /> Edit on Canvas</Button>
                  <Button type="button" size="sm" variant="outline" className="text-destructive" onClick={() => onUpdateLayer(selectedLayer.id, { motionPath: undefined })}><Trash size={12} /></Button>
                </div>
              </div>
            )}
          </section>

          <section className="rounded-xl border bg-slate-950 p-4 shadow-sm">
            <p className="mb-2 text-xs text-slate-300">Live Path Preview {selectedLayer ? `· ${selectedLayer.name}` : '· Select a layer first'}</p>
            <svg viewBox="0 0 360 180" className="h-64 w-full rounded-lg border border-slate-800 bg-slate-900">
              {path && (
                <>
                  <path d={motionPathToSvgD(path, 360, 180)} fill="none" stroke="#2DD4BF" strokeWidth={2.5} strokeDasharray="6 5" />
                  {path.points.map((pt, i) => (
                    <circle key={i} cx={(pt.x / 100) * 360} cy={(pt.y / 100) * 180} r={5} fill="#FFFFFF" stroke="#0F766E" strokeWidth={2} />
                  ))}
                  {dotSample && (
                    <g transform={`translate(${(dotSample.x / 100) * 360}, ${(dotSample.y / 100) * 180}) rotate(${path.followRotation ? dotSample.angleDeg : 0})`}>
                      <rect x={-12} y={-12} width={24} height={24} rx={6} fill="#FFD166" />
                      <text textAnchor="middle" dominantBaseline="central" fontSize={12}>🎁</text>
                    </g>
                  )}
                </>
              )}
            </svg>
          </section>
        </div>
      )}

      {section === 'sequences' && (
        <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
          <section className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Custom Image Sequence Frames ({seqFrames.length}/24)</h3>
              {!targetSeq && (
                <Button type="button" size="sm" onClick={() => {
                  const first = imageAssets[0];
                  if (!first) return;
                  onAddSequenceLayer({
                    mode: seqMode, fps: seqFps, speed: 1, loop: true, reverse: seqReverse, pingPong: seqPingPong,
                    transition: seqTransition, transitionMs: 240, autoPlay: true, transparentBg: true,
                    frames: [{ id: uid('fr'), assetId: first._id, durationMs: 600, label: first.name }],
                  });
                }} disabled={!imageAssets.length}>
                  <Plus size={14} /> Create Sequence Layer
                </Button>
              )}
            </div>

            {selectedLayer && targetSeq ? (
              <>
                <div className="grid gap-2 sm:grid-cols-4 text-xs">
                  <label className="space-y-1">Mode<select className="h-8 w-full rounded border bg-background px-2" value={targetSeq.mode} onChange={(e) => onUpdateLayer(selectedLayer.id, { imageSequence: { ...targetSeq, mode: e.target.value as any } })}>
                    <option value="frames">Frame-by-frame</option><option value="slideshow">Slideshow</option>
                  </select></label>
                  <label className="space-y-1">FPS<Input className="h-8" type="number" min={0.5} max={24} step={0.5} value={targetSeq.fps ?? 6} onChange={(e) => onUpdateLayer(selectedLayer.id, { imageSequence: { ...targetSeq, fps: Number(e.target.value) } })} /></label>
                  <label className="space-y-1">Transition<select className="h-8 w-full rounded border bg-background px-2" value={targetSeq.transition || 'instant'} onChange={(e) => onUpdateLayer(selectedLayer.id, { imageSequence: { ...targetSeq, transition: e.target.value as any } })}>
                    <option value="instant">Instant</option><option value="crossfade">Crossfade</option><option value="slide">Slide</option><option value="zoom">Zoom</option>
                  </select></label>
                  <label className="space-y-1">Speed<Input className="h-8" type="number" min={0.25} max={4} step={0.25} value={targetSeq.speed ?? 1} onChange={(e) => onUpdateLayer(selectedLayer.id, { imageSequence: { ...targetSeq, speed: Number(e.target.value) } })} /></label>
                </div>
                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={targetSeq.loop !== false} onChange={(e) => onUpdateLayer(selectedLayer.id, { imageSequence: { ...targetSeq, loop: e.target.checked } })} /> Loop</label>
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={Boolean(targetSeq.reverse)} onChange={(e) => onUpdateLayer(selectedLayer.id, { imageSequence: { ...targetSeq, reverse: e.target.checked } })} /> Reverse</label>
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={Boolean(targetSeq.pingPong)} onChange={(e) => onUpdateLayer(selectedLayer.id, { imageSequence: { ...targetSeq, pingPong: e.target.checked } })} /> Ping-pong</label>
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={Boolean(targetSeq.transparentBg)} onChange={(e) => onUpdateLayer(selectedLayer.id, { imageSequence: { ...targetSeq, transparentBg: e.target.checked } })} /> Transparent bg</label>
                </div>

                <div className="space-y-2">
                  {seqFrames.map((f, i) => (
                    <div key={f.id} className="flex items-center gap-2 rounded-lg border p-2">
                      <span className="w-5 text-center text-xs font-bold text-muted-foreground">{i + 1}</span>
                      <div className="h-10 w-12 shrink-0 overflow-hidden rounded bg-muted"><UIImagePreview assetId={f.assetId} height={40} fit="contain" alt={f.label || `Frame ${i + 1}`} /></div>
                      <span className="min-w-0 flex-1 truncate text-xs font-medium">{f.label || f.assetId.slice(-6)}</span>
                      <Input className="h-7 w-20 text-xs" type="number" step={100} min={50} max={10000} value={f.durationMs ?? 600} title="Frame duration (ms)"
                        onChange={(e) => onUpdateLayer(selectedLayer.id, { imageSequence: { ...targetSeq, frames: seqFrames.map((fr) => (fr.id === f.id ? { ...fr, durationMs: Number(e.target.value) } : fr)) } })} />
                      <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={i === 0} onClick={() => {
                        const next = [...seqFrames]; [next[i - 1], next[i]] = [next[i], next[i - 1]];
                        onUpdateLayer(selectedLayer.id, { imageSequence: { ...targetSeq, frames: next } });
                      }}><ArrowUp size={12} /></Button>
                      <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={i >= seqFrames.length - 1} onClick={() => {
                        const next = [...seqFrames]; [next[i + 1], next[i]] = [next[i], next[i + 1]];
                        onUpdateLayer(selectedLayer.id, { imageSequence: { ...targetSeq, frames: next } });
                      }}><ArrowDown size={12} /></Button>
                      <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => onUpdateLayer(selectedLayer.id, { imageSequence: { ...targetSeq, frames: seqFrames.filter((fr) => fr.id !== f.id) } })}><Trash size={12} /></Button>
                    </div>
                  ))}
                </div>

                {seqFrames.length < 24 && (
                  <label className="block text-xs">
                    <span className="font-medium text-muted-foreground">Append frame from Asset Library</span>
                    <select className="mt-1 h-9 w-full rounded border bg-background px-2" defaultValue="" onChange={(e) => {
                      const asset = imageAssets.find((a) => a._id === e.target.value);
                      if (!asset) return;
                      onUpdateLayer(selectedLayer.id, { imageSequence: { ...targetSeq, frames: [...seqFrames, { id: uid('fr'), assetId: asset._id, durationMs: 600, label: asset.name }] } });
                      e.target.value = '';
                    }}>
                      <option value="">Choose an uploaded image…</option>
                      {imageAssets.map((a) => <option key={a._id} value={a._id}>{a.name} ({a.width}×{a.height})</option>)}
                    </select>
                  </label>
                )}
              </>
            ) : (
              <p className="py-6 text-center text-xs text-muted-foreground">Upload images in Asset Library, then create a sequence layer to build frame-by-frame or slideshow animations without After Effects.</p>
            )}
          </section>

          <section className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Sequence Preview</h3>
              <Button type="button" size="sm" variant="outline" onClick={() => setSeqPlaying((v) => !v)}>
                {seqPlaying ? <Pause size={12} /> : <Play size={12} />} {seqPlaying ? 'Pause' : 'Play'}
              </Button>
            </div>
            <div className="flex h-48 items-center justify-center overflow-hidden rounded-xl border bg-slate-900">
              {seqFrames[seqIdx % Math.max(1, seqFrames.length)] ? (
                <UIImagePreview assetId={seqFrames[seqIdx % seqFrames.length].assetId} height={180} fit="contain" alt="Sequence frame" />
              ) : (
                <span className="text-xs text-slate-400">No frames added</span>
              )}
            </div>
          </section>
        </div>
      )}

      {section === 'particles' && (
        <section className="rounded-xl border bg-card p-4 shadow-sm">
          <h3 className="mb-1 text-sm font-semibold">All 19 Background & Particle Effects</h3>
          <p className="mb-3 text-xs text-muted-foreground">Click any effect to add it as an independent non-blocking layer in the active campaign scene.</p>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {PARTICLE_EFFECT_META.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onAddParticleLayer(m.id)}
                className="flex flex-col items-start gap-1 rounded-xl border bg-background p-3 text-left transition-all hover:border-primary hover:bg-accent/40"
              >
                <div className="flex w-full items-center justify-between">
                  <span className="text-xl">{m.emoji}</span>
                  <span className="h-3 w-3 rounded-full border" style={{ backgroundColor: m.defaultColor }} />
                </div>
                <span className="text-xs font-semibold">{m.label}</span>
                <span className="text-[10px] capitalize text-muted-foreground">{m.category} · {m.defaultCount} pts</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
