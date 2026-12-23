import { useRef, useState } from 'react';
import { Diamond, Pause, Play, Plus, SkipBack, Trash } from '@phosphor-icons/react';
import {
  STUDIO_EASINGS,
  type StudioEasing,
  type StudioKeyframe,
  type StudioKeyframeProperty,
  type StudioLayer,
  type StudioScene,
} from '../../../../../mobile/frontend/src/types/uiStudio';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { uid } from './studioUtils';

const KF_PROPS: StudioKeyframeProperty[] = ['x', 'y', 'scale', 'rotation', 'opacity', 'width', 'height', 'color', 'pathProgress'];

export function StudioTimeline({
  scene,
  selectedLayerId,
  playing,
  playheadMs,
  onTogglePlaying,
  onSeek,
  onSelectLayer,
  onUpdateLayer,
}: {
  scene: StudioScene;
  selectedLayerId?: string;
  playing: boolean;
  playheadMs: number;
  onTogglePlaying: () => void;
  onSeek: (ms: number) => void;
  onSelectLayer: (id: string) => void;
  onUpdateLayer: (id: string, patch: Partial<StudioLayer>) => void;
}) {
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [kfProp, setKfProp] = useState<StudioKeyframeProperty>('opacity');
  const [kfEasing, setKfEasing] = useState<StudioEasing>('easeInOut');
  const [dragTrack, setDragTrack] = useState<{ id: string; mode: 'move' | 'start' | 'end'; startX: number; origStart: number; origEnd: number } | null>(null);
  const rulerRef = useRef<HTMLDivElement>(null);

  const durationMs = Math.max(1000, scene.durationMs);
  const sorted = [...scene.layers].sort((a, b) => b.order - a.order);
  const selectedLayer = scene.layers.find((l) => l.id === selectedLayerId);
  const trackWidthPx = Math.round(640 * timelineZoom);

  const ticks: number[] = [];
  const stepMs = durationMs <= 4000 ? 500 : 1000;
  for (let t = 0; t <= durationMs; t += stepMs) ticks.push(t);

  const pct = (ms: number) => `${Math.max(0, Math.min(100, (ms / durationMs) * 100))}%`;

  const seekFromEvent = (clientX: number) => {
    if (!rulerRef.current) return;
    const rect = rulerRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    onSeek(Math.round((ratio * durationMs) / 50) * 50);
  };

  const addKeyframe = () => {
    if (!selectedLayer) return;
    const defaultVal = kfProp === 'opacity' ? (selectedLayer.style?.opacity ?? 1)
      : kfProp === 'scale' ? (selectedLayer.scale ?? 1)
        : kfProp === 'rotation' ? (selectedLayer.rotation ?? 0)
          : kfProp === 'color' ? (selectedLayer.style?.color ?? '#FFD966')
            : kfProp === 'pathProgress' ? (playheadMs / durationMs)
              : selectedLayer[kfProp];
    const kf: StudioKeyframe = { id: uid('kf'), property: kfProp, timeMs: Math.round(playheadMs), value: defaultVal, easing: kfEasing };
    onUpdateLayer(selectedLayer.id, { keyframes: [...(selectedLayer.keyframes ?? []), kf] });
  };

  const duplicateKf = (kf: StudioKeyframe) => {
    if (!selectedLayer) return;
    const copy: StudioKeyframe = { ...kf, id: uid('kf'), timeMs: Math.min(durationMs, kf.timeMs + 400) };
    onUpdateLayer(selectedLayer.id, { keyframes: [...(selectedLayer.keyframes ?? []), copy] });
  };

  const deleteKf = (kfId: string) => {
    if (!selectedLayer) return;
    onUpdateLayer(selectedLayer.id, { keyframes: (selectedLayer.keyframes ?? []).filter((k) => k.id !== kfId) });
  };

  return (
    <div className="rounded-xl border bg-card text-xs shadow-sm">
      {/* Transport & Keyframe Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5">
        <div className="flex items-center gap-1.5">
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Restart" onClick={() => onSeek(0)}><SkipBack size={13} /></Button>
          <Button type="button" size="sm" variant={playing ? 'default' : 'outline'} className="h-7 gap-1 px-2.5 text-[11px]" onClick={onTogglePlaying}>
            {playing ? <Pause size={11} weight="fill" /> : <Play size={11} weight="fill" />} {playing ? 'Pause' : 'Play'}
          </Button>
          <span className="ml-1 font-mono text-[11px] font-semibold tabular-nums text-foreground">
            {(playheadMs / 1000).toFixed(2)}s <span className="text-muted-foreground">/ {(durationMs / 1000).toFixed(1)}s</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select aria-label="Keyframe property" value={kfProp} onChange={(e) => setKfProp(e.target.value as StudioKeyframeProperty)} className="h-7 rounded border bg-background px-1.5 text-[10px]">
            {KF_PROPS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select aria-label="Keyframe easing" value={kfEasing} onChange={(e) => setKfEasing(e.target.value as StudioEasing)} className="h-7 rounded border bg-background px-1.5 text-[10px]">
            {STUDIO_EASINGS.map((es) => <option key={es} value={es}>{es}</option>)}
          </select>
          <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-[10px]" disabled={!selectedLayer} onClick={addKeyframe}>
            <Diamond size={11} className="text-primary" /> Add Keyframe
          </Button>
          <label className="ml-2 flex items-center gap-1 text-[10px] text-muted-foreground">
            Zoom
            <input type="range" min={0.75} max={2.5} step={0.25} value={timelineZoom} onChange={(e) => setTimelineZoom(Number(e.target.value))} className="w-16 accent-primary" />
          </label>
        </div>
      </div>

      {/* Tracks & Ruler */}
      <div className="flex max-h-44 overflow-auto">
        <div className="w-40 shrink-0 border-r bg-muted/20">
          <div className="flex h-6 items-center border-b px-2 text-[10px] font-bold uppercase text-muted-foreground">Layer Track</div>
          {sorted.map((layer) => (
            <button
              key={layer.id}
              type="button"
              onClick={() => onSelectLayer(layer.id)}
              className={cn('flex h-7 w-full items-center justify-between truncate border-b px-2 text-left text-[11px]',
                layer.id === selectedLayerId ? 'bg-primary/15 font-semibold text-primary' : 'hover:bg-muted/60')}
            >
              <span className="truncate">{layer.text?.en || layer.name}</span>
              <span className="text-[9px] text-muted-foreground">{layer.keyframes?.length || 0}◆</span>
            </button>
          ))}
        </div>

        <div
          className="relative flex-1 overflow-x-auto"
          onPointerMove={(e) => {
            if (!dragTrack || !rulerRef.current) return;
            const rect = rulerRef.current.getBoundingClientRect();
            const dMs = Math.round((((e.clientX - dragTrack.startX) / Math.max(1, rect.width)) * durationMs) / 50) * 50;
            if (dragTrack.mode === 'move') {
              const span = dragTrack.origEnd - dragTrack.origStart;
              const start = Math.max(0, Math.min(durationMs - span, dragTrack.origStart + dMs));
              onUpdateLayer(dragTrack.id, { trackStartMs: start, trackEndMs: start + span });
            } else if (dragTrack.mode === 'start') {
              const start = Math.max(0, Math.min(dragTrack.origEnd - 200, dragTrack.origStart + dMs));
              onUpdateLayer(dragTrack.id, { trackStartMs: start });
            } else {
              const end = Math.min(durationMs, Math.max(dragTrack.origStart + 200, dragTrack.origEnd + dMs));
              onUpdateLayer(dragTrack.id, { trackEndMs: end });
            }
          }}
          onPointerUp={() => setDragTrack(null)}
        >
          <div style={{ minWidth: trackWidthPx }} className="relative">
            {/* Time Ruler */}
            <div ref={rulerRef} onPointerDown={(e) => seekFromEvent(e.clientX)} className="relative h-6 cursor-ew-resize border-b bg-muted/30">
              {ticks.map((t) => (
                <div key={t} className="absolute top-0 bottom-0 border-l border-border/80 pl-1 text-[9px] text-muted-foreground" style={{ left: pct(t) }}>
                  {(t / 1000).toFixed(t % 1000 ? 1 : 0)}s
                </div>
              ))}
            </div>

            {/* Playhead line */}
            <div className="pointer-events-none absolute bottom-0 top-0 z-20 w-0.5 bg-primary" style={{ left: pct(playheadMs) }}>
              <div className="-ml-1 h-2.5 w-2.5 rounded-full bg-primary" />
            </div>

            {/* Layer bars */}
            {sorted.map((layer) => {
              const start = layer.trackStartMs ?? 0;
              const end = layer.trackEndMs ?? durationMs;
              return (
                <div key={layer.id} className={cn('relative h-7 border-b', layer.id === selectedLayerId && 'bg-primary/5')}>
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectLayer(layer.id);
                      setDragTrack({ id: layer.id, mode: 'move', startX: e.clientX, origStart: start, origEnd: end });
                    }}
                    className={cn(
                      'absolute top-1 bottom-1 flex items-center rounded px-1.5 text-[9px] font-semibold cursor-grab select-none',
                      layer.id === selectedLayerId ? 'bg-primary/35 text-foreground ring-1 ring-primary' : 'bg-teal-500/20 text-foreground/80',
                    )}
                    style={{ left: pct(start), width: `calc(${pct(Math.max(200, end - start))})` }}
                  >
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDragTrack({ id: layer.id, mode: 'start', startX: e.clientX, origStart: start, origEnd: end });
                      }}
                      className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize rounded-l bg-primary/60"
                    />
                    <span className="truncate">{layer.animations?.map((a) => a.name).join(', ') || layer.type}</span>
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDragTrack({ id: layer.id, mode: 'end', startX: e.clientX, origStart: start, origEnd: end });
                      }}
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize rounded-r bg-primary/60"
                    />
                  </div>
                  {(layer.keyframes ?? []).map((kf) => (
                    <button
                      key={kf.id}
                      type="button"
                      title={`${kf.property}: ${kf.value} @ ${(kf.timeMs / 1000).toFixed(2)}s`}
                      onClick={() => { onSelectLayer(layer.id); onSeek(kf.timeMs); }}
                      className="absolute top-1/2 z-10 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-slate-900 bg-amber-400 hover:scale-125"
                      style={{ left: pct(kf.timeMs) }}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Selected Layer Keyframe Inspector */}
      {selectedLayer && (selectedLayer.keyframes?.length ?? 0) > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t bg-muted/20 px-3 py-1.5">
          <span className="text-[10px] font-bold text-muted-foreground">Keyframes ({selectedLayer.name}):</span>
          {[...(selectedLayer.keyframes ?? [])].sort((a, b) => a.timeMs - b.timeMs).map((kf) => (
            <div key={kf.id} className="inline-flex items-center gap-1 rounded border bg-background px-1.5 py-0.5 text-[10px]">
              <span className="font-semibold text-primary">{kf.property}</span>
              <span className="text-muted-foreground">@{(kf.timeMs / 1000).toFixed(1)}s</span>
              <Input
                className="h-5 w-14 px-1 text-[10px]"
                value={String(kf.value)}
                onChange={(e) => {
                  const val = kf.property === 'color' ? e.target.value : Number(e.target.value);
                  onUpdateLayer(selectedLayer.id, { keyframes: (selectedLayer.keyframes ?? []).map((item) => (item.id === kf.id ? { ...item, value: val } : item)) });
                }}
              />
              <button type="button" title="Duplicate keyframe" onClick={() => duplicateKf(kf)} className="text-muted-foreground hover:text-primary"><Plus size={10} /></button>
              <button type="button" title="Delete keyframe" onClick={() => deleteKf(kf.id)} className="text-muted-foreground hover:text-destructive"><Trash size={10} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
