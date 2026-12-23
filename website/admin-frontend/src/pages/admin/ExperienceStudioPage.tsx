import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CalendarBlank,
  ClockCounterClockwise,
  CloudArrowUp,
  FloppyDisk,
  FolderOpen,
  Layout,
  PaintBrush,
  SidebarSimple,
  Sparkle,
  SquaresFour,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import type { HomeFeed, UILocale, UIPage } from '../../../../../mobile/frontend/src/types/dynamicUI';
import type {
  StudioImageSequence,
  StudioLayer,
  StudioLayerType,
  StudioMotionPath,
  StudioParticleEffect,
  StudioScene,
  StudioTemplate,
  UIStudioConfig,
} from '../../../../../mobile/frontend/src/types/uiStudio';
import { campaigns } from '../../../../../mobile/frontend/src/screens/offers/campaignAnimation';
import { getParticleMeta } from '../../../../../mobile/frontend/src/utils/uiParticles';
import type { UIAnimationAsset } from '@/api/ui';
import { useUIWorkspace } from '@/hooks/useUIWorkspace';
import { Button } from '@/components/ui/button';
import { UnsavedChangesGuard } from '@/components/shared/UnsavedChangesGuard';
import { cn } from '@/lib/utils';
import {
  alignLayers,
  createStudioLayer,
  distributeLayers,
  emptyScene,
  ensureStudio,
  moveLayerZ,
  normalizeLayerOrder,
  reorderLayer,
  uid,
  updateStudioOnPage,
  updateTabScene,
} from '@/components/studio/studioUtils';
import { StudioLeftPanel } from '@/components/studio/StudioLeftPanel';
import { StudioCanvas } from '@/components/studio/StudioCanvas';
import { StudioRightPanel } from '@/components/studio/StudioRightPanel';
import { StudioTimeline } from '@/components/studio/StudioTimeline';
import { StudioAnimationTab } from '@/components/studio/StudioAnimationTab';
import { StudioAssetLibrary } from '@/components/studio/StudioAssetLibrary';
import { StudioTemplatesTab } from '@/components/studio/StudioTemplatesTab';
import { StudioCampaignsTab } from '@/components/studio/StudioCampaignsTab';
import { StudioVersionsTab } from '@/components/studio/StudioVersionsTab';

const STUDIO_TABS = [
  { id: 'design', label: 'Design Studio', icon: PaintBrush },
  { id: 'animations', label: 'Animations', icon: Sparkle },
  { id: 'assets', label: 'Asset Library', icon: FolderOpen },
  { id: 'templates', label: 'Templates', icon: SquaresFour },
  { id: 'campaigns', label: 'Campaigns & Schedule', icon: CalendarBlank },
  { id: 'versions', label: 'Versions & Rollback', icon: ClockCounterClockwise },
] as const;

type StudioTabId = typeof STUDIO_TABS[number]['id'];

export function ExperienceStudioPage() {
  const workspace = useUIWorkspace('page', 'offersHome');
  const [activeTab, setActiveTab] = useState<StudioTabId>('design');
  const [feed, setFeed] = useState<HomeFeed>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [historyPast, setHistoryPast] = useState<UIPage[]>([]);
  const [historyFuture, setHistoryFuture] = useState<UIPage[]>([]);
  const [clipboard, setClipboard] = useState<StudioLayer[]>([]);
  const [deviceWidth, setDeviceWidth] = useState(390);
  const [zoom, setZoom] = useState(0); // Zero tracks available canvas width.
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [showSafeArea, setShowSafeArea] = useState(true);
  const [focused, setFocused] = useState(false);
  const [showLeft, setShowLeft] = useState(true);
  const [showRight, setShowRight] = useState(true);
  const [playing, setPlaying] = useState(true);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [locale, setLocale] = useState<UILocale>('en');
  const [editingPath, setEditingPath] = useState(false);
  const [autosave, setAutosave] = useState(false);
  const [assetList, setAssetList] = useState<UIAnimationAsset[]>([]);

  const page = workspace.config.kind === 'page' ? workspace.config : null;
  const studio = page ? ensureStudio(page) : null;
  const activeScene: StudioScene = studio?.tabs?.[feed]?.scene ?? emptyScene(150);
  const selectedLayer = activeScene.layers.find((l) => l.id === selectedIds[0]);

  // Keep synced asset objects from workspace dictionary + uploads
  useEffect(() => {
    const merged: UIAnimationAsset[] = Object.values(workspace.assets).map((meta) => ({
      ...meta,
      _id: meta.id,
      name: `${meta.kind === 'svg' ? 'SVG' : meta.kind === 'image' ? 'Image' : 'Lottie'} ${meta.id.slice(-4)}`,
      enabled: true,
      archived: false,
      assetVersion: 1,
    }));
    setAssetList((prev) => {
      const byId = new Map<string, UIAnimationAsset>();
      for (const a of merged) byId.set(a._id, a);
      for (const a of prev) byId.set(a._id, a);
      return [...byId.values()];
    });
  }, [workspace.assets]);

  const gesture = useRef<'idle' | 'start' | 'recorded'>('idle');
  const readPlayhead = useEffectEvent(() => playheadMs);
  const saveLatest = useEffectEvent(() => { void workspace.save(); });
  const togglePlayback = useCallback(() => {
    if (!playing && playheadMs >= activeScene.durationMs) setPlayheadMs(0);
    setPlaying(!playing);
  }, [playing, playheadMs, activeScene.durationMs]);
  // Timeline playback RAF loop
  const lastFrameRef = useRef<number | null>(null);
  useEffect(() => {
    if (!playing || activeTab !== 'design') {
      lastFrameRef.current = null;
      return;
    }
    let raf = 0;
    const dur = Math.max(1000, activeScene.durationMs);
    let elapsed = Math.min(readPlayhead(), dur);
    const loop = (now: number) => {
      if (lastFrameRef.current !== null) {
        const dt = now - lastFrameRef.current;
        elapsed += dt;
        if (elapsed >= dur && activeScene.loop === false) {
          setPlayheadMs(dur);
          setPlaying(false);
          return;
        }
        elapsed %= dur;
        setPlayheadMs(elapsed);
      }
      lastFrameRef.current = now;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); lastFrameRef.current = null; };
  }, [playing, activeTab, feed, activeScene.durationMs, activeScene.loop]);

  const commitPage = useCallback((nextPage: UIPage, recordHistory = true) => {
    if (!page) return;
    if (recordHistory && gesture.current !== 'recorded') {
      if (gesture.current === 'start') gesture.current = 'recorded';
      setHistoryPast((past) => [...past.slice(-49), page]);
      setHistoryFuture([]);
    }
    workspace.setConfig(nextPage);
  }, [page, workspace]);

  const undo = useCallback(() => {
    if (!historyPast.length || !page) return;
    const prev = historyPast[historyPast.length - 1];
    setHistoryPast((p) => p.slice(0, -1));
    setHistoryFuture((f) => [page, ...f.slice(0, 49)]);
    workspace.setConfig(prev);
  }, [historyPast, page, workspace]);

  const redo = useCallback(() => {
    if (!historyFuture.length || !page) return;
    const next = historyFuture[0];
    setHistoryFuture((f) => f.slice(1));
    setHistoryPast((p) => [...p.slice(-49), page]);
    workspace.setConfig(next);
  }, [historyFuture, page, workspace]);

  const mutateScene = useCallback((updater: (scene: StudioScene) => void) => {
    if (!page) return;
    commitPage(updateTabScene(page, feed, (scene) => updater(scene)));
  }, [page, feed, commitPage]);

  const mutateStudio = useCallback((updater: (draft: UIStudioConfig) => void) => {
    if (!page) return;
    commitPage(updateStudioOnPage(page, updater));
  }, [page, commitPage]);

  const updateLayer = useCallback((id: string, patch: Partial<StudioLayer>) => {
    mutateScene((scene) => {
      scene.layers = scene.layers.map((l) => (l.id === id ? { ...l, ...patch } : l));
    });
  }, [mutateScene]);

  const addElement = useCallback((type: StudioLayerType, extra: Partial<StudioLayer> = {}) => {
    if (!page) return;
    const layer = createStudioLayer(type, activeScene.layers.length, extra);
    mutateScene((scene) => {
      if (scene.layers.length >= 40) { toast.error('Maximum 40 layers per scene'); return; }
      scene.layers = normalizeLayerOrder([...scene.layers, layer]);
    });
    setSelectedIds([layer.id]);
  }, [page, activeScene.layers.length, mutateScene]);

  const duplicateSelected = useCallback(() => {
    if (!selectedIds.length) return;
    const newIds: string[] = [];
    mutateScene((scene) => {
      const copies = scene.layers
        .filter((l) => selectedIds.includes(l.id))
        .map((l) => {
          const copyId = uid(l.type);
          newIds.push(copyId);
          return { ...structuredClone(l), id: copyId, name: `${l.name} copy`.slice(0, 80), x: Math.min(90, l.x + 3), y: Math.min(90, l.y + 3) };
        });
      scene.layers = normalizeLayerOrder([...scene.layers, ...copies].slice(0, 40));
    });
    if (newIds.length) setSelectedIds(newIds);
  }, [selectedIds, mutateScene]);

  const deleteSelected = useCallback(() => {
    if (!selectedIds.length) return;
    mutateScene((scene) => {
      scene.layers = normalizeLayerOrder(scene.layers.filter((l) => !selectedIds.includes(l.id) && !selectedIds.includes(l.parentId || '')));
    });
    setSelectedIds([]);
  }, [selectedIds, mutateScene]);

  const copySelected = useCallback(() => {
    setClipboard(activeScene.layers.filter((l) => selectedIds.includes(l.id)).map((l) => structuredClone(l)));
    if (selectedIds.length) toast.success(`Copied ${selectedIds.length} layer(s)`);
  }, [activeScene.layers, selectedIds]);

  const pasteClipboard = useCallback(() => {
    if (!clipboard.length) return;
    const newIds: string[] = [];
    mutateScene((scene) => {
      const pasted = clipboard.map((l) => {
        const copyId = uid(l.type);
        newIds.push(copyId);
        return { ...structuredClone(l), id: copyId, name: `${l.name} copy`.slice(0, 80), x: Math.min(90, l.x + 4), y: Math.min(90, l.y + 4) };
      });
      scene.layers = normalizeLayerOrder([...scene.layers, ...pasted].slice(0, 40));
    });
    setSelectedIds(newIds);
  }, [clipboard, mutateScene]);

  // Autosave (persists to MongoDB via workspace.save() when enabled and draft exists)
  useEffect(() => {
    if (!autosave || !workspace.hasUnsavedChanges || workspace.busy || !workspace.ready) return;
    const timer = window.setTimeout(() => saveLatest(), 6000);
    return () => window.clearTimeout(timer);
  }, [autosave, workspace.hasUnsavedChanges, workspace.busy, workspace.ready, workspace.config]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || activeTab !== 'design') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') { copySelected(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') { pasteClipboard(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { deleteSelected(); }
      else if (e.key === ' ' && tag !== 'BUTTON') { e.preventDefault(); togglePlayback(); }
      else if (e.key === 'Escape') { setSelectedIds([]); setEditingPath(false); }
      else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) && selectedIds.length) {
        e.preventDefault();
        const step = e.shiftKey ? 5 : 1;
        mutateScene((scene) => {
          scene.layers = scene.layers.map((l) => {
            if (!selectedIds.includes(l.id) || l.locked) return l;
            return {
              ...l,
              x: e.key === 'ArrowLeft' ? l.x - step : e.key === 'ArrowRight' ? l.x + step : l.x,
              y: e.key === 'ArrowUp' ? l.y - step : e.key === 'ArrowDown' ? l.y + step : l.y,
            };
          });
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTab, togglePlayback, undo, redo, copySelected, pasteClipboard, duplicateSelected, deleteSelected, selectedIds, mutateScene]);

  const applyTemplate = (tpl: StudioTemplate, mode: 'full' | 'sceneOnly') => {
    if (!page) return;
    if (mode === 'sceneOnly') {
      const tplScene = tpl.studio.tabs?.all?.scene;
      if (tplScene) {
        mutateStudio((s) => {
          s.tabs ||= {};
          s.tabs[feed] = { ...(s.tabs[feed] ?? {}), scene: structuredClone(tplScene) };
        });
        toast.success(`Applied "${tpl.name}" scene to ${feed} tab`);
      }
    } else {
      const next = structuredClone(page);
      next.studio = structuredClone(tpl.studio);
      next.rendererVersion = 8;
      commitPage(next);
      toast.success(`Applied "${tpl.name}" template`);
    }
    setActiveTab('design');
  };

  const restoreDefault = () => {
    if (!page) return;
    const next = structuredClone(page);
    delete next.studio;
    next.rendererVersion = 7;
    commitPage(next);
    toast.success('Restored default home design');
  };

  const handleInsertAsset = (asset: UIAnimationAsset) => {
    workspace.registerAsset(asset);
    setAssetList((prev) => [asset, ...prev.filter((a) => a._id !== asset._id)]);
    const lottie = asset.kind === 'lottie' || !asset.kind;
    const wideBanner = lottie && asset.width >= 2 * asset.height;
    addElement(lottie ? 'lottie' : 'image', {
      name: asset.name,
      assetId: asset._id,
      ...(wideBanner ? { x: 0, y: 0, width: 100, height: 100 } : { width: 34, height: 58 }),
      fit: 'contain',
    });
    setActiveTab('design');
  };

  if (!page || !studio) return null;

  return (
    <div data-studio-focus={focused} className="space-y-3">
      <UnsavedChangesGuard when={Boolean(workspace.hasUnsavedChanges)} />

      {/* Sticky Studio Header & Toolbar */}
      <div style={{top: focused ? 0 : 72}} className="xl:sticky z-30 rounded-xl border bg-card/95 px-4 py-2.5 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <h1 className="text-lg font-bold tracking-tight leading-none">Experience Studio</h1>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {workspace.hasUnsavedChanges ? '● Unsaved changes' : workspace.draft ? `Draft v${workspace.draft.draftVersion} saved` : 'Ready'}
                {workspace.head ? ` · Live Gen ${workspace.head.generation}` : ''}
                {studio.activeTemplateName ? ` · ${studio.activeTemplateName}` : ''}
              </p>
            </div>
            {/* Quick Home Tab Switcher */}
            {(activeTab === 'design' || activeTab === 'animations') && (
              <div className="flex gap-0.5 rounded-lg bg-muted p-0.5" role="group" aria-label="Editing home tab">
                {(['all', 'popular', 'offers', 'nearby'] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={feed === key}
                    onClick={() => { setFeed(key); setPlayheadMs(0); setSelectedIds([]); setEditingPath(false); }}
                    className={cn('rounded-md px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors',
                      feed === key ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')}
                  >
                    {studio.tabs?.[key]?.emoji || campaigns[key].art} {key}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant={focused ? 'secondary' : 'ghost'} size="sm" className="h-8 text-xs" aria-pressed={focused} onClick={() => setFocused(v => !v)}>
              <Layout size={15} />{focused ? 'Exit focus' : 'Focus mode'}
            </Button>
            {activeTab === 'design' && (
              <>
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8" title="Toggle left panel" onClick={() => setShowLeft((v) => !v)}><SidebarSimple size={15} /></Button>
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8" title="Undo (Ctrl+Z)" disabled={!historyPast.length} onClick={undo}><ArrowCounterClockwise size={15} /></Button>
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8" title="Redo (Ctrl+Y)" disabled={!historyFuture.length} onClick={redo}><ArrowClockwise size={15} /></Button>
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8" title="Toggle right panel" onClick={() => setShowRight((v) => !v)}><Layout size={15} /></Button>
                <label className="mx-1 flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                  <input type="checkbox" checked={autosave} onChange={(e) => setAutosave(e.target.checked)} /> Autosave
                </label>
              </>
            )}
            <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs" disabled={workspace.busy || !workspace.ready} onClick={() => void workspace.save()}>
              <FloppyDisk size={14} /> Save draft
            </Button>
            <Button type="button" size="sm" className="h-8 gap-1.5 text-xs" disabled={workspace.busy || !workspace.ready} onClick={() => void workspace.publish('Published from Experience Studio')}>
              <CloudArrowUp size={14} /> {workspace.busy ? 'Working…' : 'Publish'}
            </Button>
          </div>
        </div>

        {/* 6 Internal Navigation Tabs */}
        <div className="mt-2.5 flex flex-wrap gap-1 border-t pt-2" role="tablist" aria-label="Experience Studio sections">
          {STUDIO_TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              onClick={() => {
                if (id === 'design' && activeTab === 'animations') {
                  setPlayheadMs(0);
                  setPlaying(true);
                }
                setActiveTab(id);
              }}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                activeTab === id ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <Icon size={14} weight={activeTab === id ? 'fill' : 'regular'} /> {label}
            </button>
          ))}
        </div>

        {workspace.error && <p role="alert" className="mt-2 rounded-md bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive">{workspace.error}</p>}
      </div>

      {/* Main Content */}
      {!workspace.ready ? (
        <div className="flex flex-col items-center justify-center rounded-xl border bg-card py-20 text-sm text-muted-foreground">
          {workspace.busy ? 'Loading Experience Studio workspace…' : <Button onClick={workspace.reload}>Retry loading</Button>}
        </div>
      ) : activeTab === 'design' ? (
        <div className="space-y-3">
          <div className={cn(
            'grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 xl:min-h-[620px] xl:h-[calc(100dvh-260px)] max-xl:[&>aside]:max-h-80 max-xl:[&>div]:h-[680px]',
            showLeft && showRight && 'xl:grid-cols-[260px_minmax(0,1fr)_310px]',
            showLeft && !showRight && 'xl:grid-cols-[260px_minmax(0,1fr)]',
            !showLeft && showRight && 'xl:grid-cols-[minmax(0,1fr)_310px]',
            !showLeft && !showRight && 'xl:grid-cols-1',
          )}>
            {showLeft && (
              <StudioLeftPanel
                layers={activeScene.layers}
                selectedIds={selectedIds}
                canUndo={historyPast.length > 0}
                canRedo={historyFuture.length > 0}
                hasClipboard={clipboard.length > 0}
                onSelect={(id, additive) => setSelectedIds((prev) => additive ? (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]) : [id])}
                onAddElement={addElement}
                onOpenAssetUpload={() => setActiveTab('assets')}
                onReorder={(fromId, toId) => mutateScene((s) => { s.layers = reorderLayer(s.layers, fromId, toId); })}
                onRename={(id, name) => updateLayer(id, { name })}
                onDuplicate={duplicateSelected}
                onDelete={deleteSelected}
                onToggleHidden={(id) => mutateScene((s) => { s.layers = s.layers.map((l) => (l.id === id ? { ...l, hidden: !l.hidden } : l)); })}
                onToggleLock={(id) => mutateScene((s) => { s.layers = s.layers.map((l) => (l.id === id ? { ...l, locked: !l.locked } : l)); })}
                onMoveZ={(id, op) => mutateScene((s) => { s.layers = moveLayerZ(s.layers, id, op); })}
                onGroup={() => {
                  if (selectedIds.length < 2) return;
                  const gid = uid('group');
                  mutateScene((s) => {
                    const groupLayer = createStudioLayer('group', s.layers.length, { id: gid, name: 'Group' });
                    s.layers = normalizeLayerOrder([...s.layers.map((l) => (selectedIds.includes(l.id) ? { ...l, parentId: gid } : l)), groupLayer]);
                  });
                  setSelectedIds([gid]);
                }}
                onUngroup={() => {
                  const target = activeScene.layers.find((l) => l.id === selectedIds[0] && l.type === 'group');
                  if (!target) return;
                  mutateScene((s) => {
                    s.layers = normalizeLayerOrder(s.layers.filter((l) => l.id !== target.id).map((l) => (l.parentId === target.id ? { ...l, parentId: undefined } : l)));
                  });
                  setSelectedIds([]);
                }}
                onCopy={copySelected}
                onPaste={pasteClipboard}
                onUndo={undo}
                onRedo={redo}
              />
            )}

            <StudioCanvas
              studio={studio}
              scene={activeScene}
              feed={feed}
              feedColor={page.feedTabs?.[feed]?.color}
              selectedIds={selectedIds}
              deviceWidth={deviceWidth}
              zoom={zoom}
              snapToGrid={snapToGrid}
              showSafeArea={showSafeArea}
              playing={playing}
              playheadMs={playheadMs}
              locale={locale}
              editingPath={editingPath}
              onSelectFeed={(next) => { setFeed(next); setPlayheadMs(0); setSelectedIds([]); setEditingPath(false); }}
              onSelectLayer={(id, additive) => setSelectedIds((prev) => additive ? (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]) : [id])}
              onClearSelection={() => { setSelectedIds([]); setEditingPath(false); }}
              onUpdateLayer={updateLayer}
              onUpdateMotionPath={(id, path: StudioMotionPath) => updateLayer(id, { motionPath: path })}
              onAlign={(mode) => mutateScene((s) => { s.layers = alignLayers(s.layers, selectedIds, mode); })}
              onDistribute={(axis) => mutateScene((s) => { s.layers = distributeLayers(s.layers, selectedIds, axis); })}
              onDeviceWidthChange={setDeviceWidth}
              onZoomChange={setZoom}
              onQuickStart={item => {
                if (item === 'templates' || item === 'assets') setActiveTab(item);
                else { setShowRight(true); addElement(item); }
              }}
              onGestureChange={active => { if (!active) gesture.current = 'idle'; else if (gesture.current === 'idle') gesture.current = 'start'; }}
              onToggleSnap={() => setSnapToGrid((v) => !v)}
              onToggleSafeArea={() => setShowSafeArea((v) => !v)}
              onTogglePlaying={() => togglePlayback()}
              onLocaleChange={setLocale}
            />

            {showRight && (
              <StudioRightPanel
                key={selectedLayer?.id || 'home'}
                layer={selectedLayer}
                studio={studio}
                scene={activeScene}
                feed={feed}
                assets={assetList}
                deviceWidth={deviceWidth}
                onUpdateLayer={updateLayer}
                onUpdateScene={(patch) => mutateScene((s) => Object.assign(s, patch))}
                onUpdateStudio={mutateStudio}
                onOpenPathEditor={() => {
                  if (!selectedLayer) return;
                  if (!selectedLayer.motionPath) {
                    updateLayer(selectedLayer.id, {
                      motionPath: { mode: 'curved', points: [{ x: 15, y: 78, cx1: 50, cy1: 15 }, { x: 85, y: 24 }], autoReverse: true, loop: true, followRotation: false, speed: 1 },
                    });
                  }
                  setEditingPath(true);
                  toast.info('Drag teal/gold handles on canvas to edit motion path');
                }}
                onOpenAssetUpload={() => setActiveTab('assets')}
              />
            )}
          </div>

          <StudioTimeline
            scene={activeScene}
            selectedLayerId={selectedIds[0]}
            playing={playing}
            playheadMs={playheadMs}
            onTogglePlaying={() => togglePlayback()}
            onSeek={(ms) => { setPlaying(false); setPlayheadMs(ms); }}
            onSelectLayer={(id) => setSelectedIds([id])}
            onUpdateLayer={updateLayer}
          />
        </div>
      ) : activeTab === 'animations' ? (
        <StudioAnimationTab
          locale={locale}
          scene={activeScene}
          selectedLayer={selectedLayer}
          assets={assetList}
          onSelectLayer={(id) => setSelectedIds([id])}
          onUpdateLayer={updateLayer}
          onAddParticleLayer={(effect: StudioParticleEffect) => {
            const meta = getParticleMeta(effect);
            addElement('particles', {
              name: meta.label, x: 0, y: 0, width: 100, height: 100,
              particles: { effect, count: meta.defaultCount, speed: 1, color: meta.defaultColor, secondaryColor: meta.defaultSecondary, opacity: 0.85 },
            });
            setActiveTab('design');
          }}
          onAddSequenceLayer={(seq: StudioImageSequence) => {
            addElement('imageSequence', { name: 'Image Sequence', imageSequence: seq, width: 40, height: 64 });
            setActiveTab('design');
          }}
          onJumpToCanvasPath={() => { setEditingPath(true); setActiveTab('design'); }}
        />
      ) : activeTab === 'assets' ? (
        <StudioAssetLibrary
          onAssetUploaded={(asset) => {
            workspace.registerAsset(asset);
            setAssetList((prev) => [asset, ...prev.filter((a) => a._id !== asset._id)]);
          }}
          onInsertAsset={handleInsertAsset}
        />
      ) : activeTab === 'templates' ? (
        <StudioTemplatesTab
          currentStudio={studio}
          feed={feed}
          onApplyTemplate={applyTemplate}
          onRestoreDefault={restoreDefault}
        />
      ) : activeTab === 'campaigns' ? (
        <StudioCampaignsTab workspace={workspace} visible={activeTab === 'campaigns'} />
      ) : (
        <StudioVersionsTab workspace={workspace} />
      )}
    </div>
  );
}
