import { useState } from 'react';
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowDown,
  ArrowLineDown,
  ArrowLineUp,
  ArrowUp,
  Copy,
  Eye,
  EyeSlash,
  FolderPlus,
  Image as ImageIcon,
  Lock,
  LockOpen,
  MagnifyingGlass,
  MagicWand,
  Plus,
  Shapes,
  Sparkle,
  Stack,
  Sticker,
  Tag,
  TextT,
  Trash,
  UploadSimple,
  ClipboardText,
  FilmStrip,
  Gradient,
  Square,
  CursorClick,
  Percent,
  Layout,
  DotsSixVertical,
  BoundingBox,
  PencilSimple,
  Code,
} from '@phosphor-icons/react';
import type { StudioLayer, StudioLayerType, StudioShapeKind } from '../../../../../mobile/frontend/src/types/uiStudio';
import { PARTICLE_EFFECT_META } from '../../../../../mobile/frontend/src/utils/uiParticles';
import { STUDIO_VECTOR_ART } from '../../../../../mobile/frontend/src/utils/uiTemplates';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type ElementItem = {
  type: StudioLayerType;
  label: string;
  group: 'Text & Badges' | 'Media & Art' | 'Shapes & Decor' | 'Motion & Effects';
  icon: typeof TextT;
  extra?: Partial<StudioLayer>;
};

const ELEMENT_CATALOG: ElementItem[] = [
  { type: 'text', label: 'Text', group: 'Text & Badges', icon: TextT },
  { type: 'richText', label: 'Rich text', group: 'Text & Badges', icon: TextT },
  { type: 'offerBadge', label: 'Offer badge', group: 'Text & Badges', icon: Tag },
  { type: 'discountLabel', label: 'Discount label', group: 'Text & Badges', icon: Percent },
  { type: 'button', label: 'Button', group: 'Text & Badges', icon: CursorClick },
  { type: 'promoCard', label: 'Promo card', group: 'Text & Badges', icon: Layout },
  { type: 'banner', label: 'Banner', group: 'Text & Badges', icon: Square },
  { type: 'image', label: 'Custom image', group: 'Media & Art', icon: ImageIcon },
  { type: 'productImage', label: 'Product image', group: 'Media & Art', icon: ImageIcon },
  { type: 'animatedImage', label: 'GIF / WebP', group: 'Media & Art', icon: FilmStrip },
  { type: 'lottie', label: 'Lottie JSON', group: 'Media & Art', icon: Sparkle },
  { type: 'imageSequence', label: 'Image seq.', group: 'Media & Art', icon: FilmStrip },
  { type: 'svg', label: 'SVG graphic', group: 'Media & Art', icon: Code },
  { type: 'icon', label: 'Icon', group: 'Shapes & Decor', icon: Sparkle },
  { type: 'shape', label: 'Shape', group: 'Shapes & Decor', icon: Shapes },
  { type: 'sticker', label: 'Sticker', group: 'Shapes & Decor', icon: Sticker },
  { type: 'decorative', label: 'Decor art', group: 'Shapes & Decor', icon: MagicWand },
  { type: 'background', label: 'Background', group: 'Shapes & Decor', icon: Square },
  { type: 'gradient', label: 'Gradient', group: 'Shapes & Decor', icon: Gradient },
  { type: 'particles', label: 'Particles', group: 'Motion & Effects', icon: Sparkle },
  { type: 'group', label: 'Group', group: 'Motion & Effects', icon: BoundingBox },
];

const QUICK_SHAPES: Array<{ shape: StudioShapeKind; label: string }> = [
  { shape: 'roundedRect', label: 'Card' }, { shape: 'circle', label: 'Circle' },
  { shape: 'pill', label: 'Pill' }, { shape: 'star', label: 'Star' },
  { shape: 'heart', label: 'Heart' }, { shape: 'burst', label: 'Burst' },
  { shape: 'diamond', label: 'Diamond' }, { shape: 'ribbon', label: 'Ribbon' },
];

const QUICK_STICKERS = ['🎄', '🎁', '🎅', '⭐', '🪔', '🎆', '🎨', '💖', '🔥', '⚡', '🎉', '🍕', '🏷️', '👑', '❄️', '🌙'];

const VECTOR_STICKERS = [
  { label: 'Tree', key: 'christmasTree' as const },
  { label: 'Gift', key: 'giftBox' as const },
  { label: 'Diya', key: 'diya' as const },
  { label: 'Lantern', key: 'lantern' as const },
  { label: 'Stars', key: 'starCluster' as const },
  { label: 'Santa Hat', key: 'santaHat' as const },
  { label: 'Crown', key: 'crown' as const },
  { label: 'Diamond', key: 'diamond' as const },
  { label: 'Holi', key: 'holiSplash' as const },
  { label: 'Moon', key: 'crescentMoon' as const },
  { label: 'Tag', key: 'priceTag' as const },
  { label: 'Mandala', key: 'mandala' as const },
];

export function StudioLeftPanel({
  layers,
  selectedIds,
  canUndo,
  canRedo,
  hasClipboard,
  onSelect,
  onAddElement,
  onOpenAssetUpload,
  onReorder,
  onRename,
  onDuplicate,
  onDelete,
  onToggleHidden,
  onToggleLock,
  onMoveZ,
  onGroup,
  onUngroup,
  onCopy,
  onPaste,
  onUndo,
  onRedo,
}: {
  layers: StudioLayer[];
  selectedIds: string[];
  canUndo: boolean;
  canRedo: boolean;
  hasClipboard: boolean;
  onSelect: (id: string, additive: boolean) => void;
  onAddElement: (type: StudioLayerType, extra?: Partial<StudioLayer>) => void;
  onOpenAssetUpload: () => void;
  onReorder: (fromId: string, toId: string) => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onToggleHidden: (id: string) => void;
  onToggleLock: (id: string) => void;
  onMoveZ: (id: string, op: 'forward' | 'backward' | 'front' | 'back') => void;
  onGroup: () => void;
  onUngroup: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onUndo: () => void;
  onRedo: () => void;
}) {
  const [pane, setPane] = useState<'elements' | 'layers'>('elements');
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);

  const sortedDesc = [...layers].sort((a, b) => b.order - a.order);
  const filteredElements = ELEMENT_CATALOG.filter((e) => !query.trim() || e.label.toLowerCase().includes(query.toLowerCase()));
  const groups = ['Text & Badges', 'Media & Art', 'Shapes & Decor', 'Motion & Effects'] as const;
  const activeLayer = layers.find((l) => l.id === selectedIds[0]);

  return (
    <aside className="flex h-full min-h-0 flex-col rounded-xl border bg-card text-xs shadow-sm">
      <div className="flex border-b p-1 gap-1" role="tablist" aria-label="Editor left panel">
        <button type="button" role="tab" aria-selected={pane === 'elements'} onClick={() => setPane('elements')}
          className={cn('flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition-colors',
            pane === 'elements' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted')}>
          <Plus size={14} weight="bold" /> Elements
        </button>
        <button type="button" role="tab" aria-selected={pane === 'layers'} onClick={() => setPane('layers')}
          className={cn('flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition-colors',
            pane === 'layers' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted')}>
          <Stack size={14} weight="bold" /> Layers ({layers.length})
        </button>
      </div>

      {pane === 'elements' ? (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
          <div className="relative">
            <MagnifyingGlass size={13} className="absolute left-2.5 top-2.5 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search elements…" className="h-8 pl-7 text-xs" />
          </div>

          <Button type="button" variant="outline" size="sm" className="h-8 w-full gap-1.5 border-dashed border-primary/50 text-xs text-primary" onClick={onOpenAssetUpload}>
            <UploadSimple size={14} /> Upload PNG / WebP / GIF / SVG / Lottie
          </Button>

          {groups.map((group) => {
            const items = filteredElements.filter((e) => e.group === group);
            if (!items.length) return null;
            return (
              <section key={group} className="space-y-1.5">
                <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{group}</h3>
                <div className="grid grid-cols-2 gap-1.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button key={item.type} type="button" onClick={() => { onAddElement(item.type, item.extra); setPane('layers'); }}
                        className="flex items-center gap-1.5 rounded-lg border bg-background px-2 py-2 text-left font-medium transition-colors hover:border-primary hover:bg-accent/50">
                        <Icon size={14} className="shrink-0 text-primary" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}

          <section className="space-y-1.5">
            <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Vector Artwork</h3>
            <div className="grid grid-cols-3 gap-1.5">
              {VECTOR_STICKERS.map((art) => (
                <button key={art.key} type="button"
                  onClick={() => { onAddElement('svg', { name: art.label, svg: STUDIO_VECTOR_ART[art.key], width: 22, height: 64 }); setPane('layers'); }}
                  className="rounded-lg border bg-background px-1.5 py-1.5 text-center text-[10px] font-medium hover:border-primary hover:bg-accent/50">
                  {art.label}
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Quick Shapes</h3>
            <div className="grid grid-cols-4 gap-1">
              {QUICK_SHAPES.map((s) => (
                <button key={s.shape} type="button"
                  onClick={() => { onAddElement('shape', { name: s.label, shape: s.shape }); setPane('layers'); }}
                  className="rounded border bg-background px-1 py-1.5 text-[10px] hover:border-primary hover:bg-accent/50">
                  {s.label}
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Festive Stickers</h3>
            <div className="grid grid-cols-8 gap-1">
              {QUICK_STICKERS.map((emoji) => (
                <button key={emoji} type="button" aria-label={`Add sticker ${emoji}`}
                  onClick={() => { onAddElement('sticker', { name: `Sticker ${emoji}`, emoji }); setPane('layers'); }}
                  className="flex h-7 items-center justify-center rounded border bg-background text-sm hover:border-primary hover:bg-accent/50">
                  {emoji}
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Particles & Effects</h3>
            <div className="grid grid-cols-2 gap-1">
              {PARTICLE_EFFECT_META.map((p) => (
                <button key={p.id} type="button"
                  onClick={() => { onAddElement('particles', { name: p.label, particles: { effect: p.id, count: p.defaultCount, speed: 1, color: p.defaultColor, secondaryColor: p.defaultSecondary, opacity: 0.85 } }); setPane('layers'); }}
                  className="flex items-center gap-1 rounded border bg-background px-2 py-1.5 text-left text-[10px] font-medium hover:border-primary hover:bg-accent/50">
                  <span>{p.emoji}</span>
                  <span className="truncate">{p.label}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-0.5 border-b p-2">
            <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={onUndo}><ArrowCounterClockwise size={13} /></Button>
            <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Redo (Ctrl+Y)" disabled={!canRedo} onClick={onRedo}><ArrowClockwise size={13} /></Button>
            <div className="mx-0.5 h-4 w-px bg-border" />
            <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Copy (Ctrl+C)" disabled={!selectedIds.length} onClick={onCopy}><Copy size={13} /></Button>
            <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Paste (Ctrl+V)" disabled={!hasClipboard} onClick={onPaste}><ClipboardText size={13} /></Button>
            <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Duplicate (Ctrl+D)" disabled={!selectedIds.length} onClick={onDuplicate}><Plus size={13} /></Button>
            <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Group selected" disabled={selectedIds.length < 2} onClick={onGroup}><FolderPlus size={13} /></Button>
            <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Ungroup" disabled={!activeLayer || activeLayer.type !== 'group'} onClick={onUngroup}><BoundingBox size={13} /></Button>
            <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-destructive hover:text-destructive" title="Delete (Del)" disabled={!selectedIds.length} onClick={onDelete}><Trash size={13} /></Button>
          </div>

          {activeLayer && (
            <div className="flex items-center justify-between border-b bg-muted/40 px-2 py-1">
              <span className="text-[10px] font-semibold text-muted-foreground">Order</span>
              <div className="flex gap-0.5">
                <Button type="button" size="icon" variant="ghost" className="h-6 w-6" title="Bring to front" onClick={() => onMoveZ(activeLayer.id, 'front')}><ArrowLineUp size={12} /></Button>
                <Button type="button" size="icon" variant="ghost" className="h-6 w-6" title="Bring forward" onClick={() => onMoveZ(activeLayer.id, 'forward')}><ArrowUp size={12} /></Button>
                <Button type="button" size="icon" variant="ghost" className="h-6 w-6" title="Send backward" onClick={() => onMoveZ(activeLayer.id, 'backward')}><ArrowDown size={12} /></Button>
                <Button type="button" size="icon" variant="ghost" className="h-6 w-6" title="Send to back" onClick={() => onMoveZ(activeLayer.id, 'back')}><ArrowLineDown size={12} /></Button>
              </div>
            </div>
          )}

          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
            {sortedDesc.length === 0 ? (
              <div className="py-10 text-center text-muted-foreground">
                <p>No layers yet.</p>
                <Button type="button" size="sm" variant="link" onClick={() => setPane('elements')}>Add an element</Button>
              </div>
            ) : (
              sortedDesc.map((layer) => {
                const selected = selectedIds.includes(layer.id);
                return (
                  <div
                    key={layer.id}
                    draggable={!layer.locked}
                    onDragStart={() => setDragId(layer.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => { if (dragId && dragId !== layer.id) onReorder(dragId, layer.id); setDragId(null); }}
                    onClick={(e) => onSelect(layer.id, e.shiftKey || e.ctrlKey || e.metaKey)}
                    className={cn(
                      'group flex items-center gap-1.5 rounded-lg border px-1.5 py-1.5 transition-colors cursor-pointer select-none',
                      selected ? 'border-primary bg-primary/15 ring-1 ring-primary' : 'border-transparent hover:bg-muted/70',
                      layer.parentId && 'ml-4',
                      layer.hidden && 'opacity-50',
                    )}
                  >
                    <DotsSixVertical size={12} className="shrink-0 text-muted-foreground/60 cursor-grab" />
                    <div className="min-w-0 flex-1">
                      {editingId === layer.id ? (
                        <Input
                          autoFocus
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onBlur={() => { if (editingName.trim()) onRename(layer.id, editingName.trim()); setEditingId(null); }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') { if (editingName.trim()) onRename(layer.id, editingName.trim()); setEditingId(null); }
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="h-6 px-1 text-[11px]"
                        />
                      ) : (
                        <div className="flex items-center gap-1">
                          <span className="truncate font-medium">{layer.text?.en || layer.name}</span>
                          {layer.animations?.length ? <span className="rounded bg-primary/15 px-1 text-[9px] font-bold text-primary">{layer.animations.length}a</span> : null}
                        </div>
                      )}
                      <span className="block text-[9.5px] text-muted-foreground">{layer.text?.en && layer.text.en !== layer.name ? layer.name + ' · ' : ''}{layer.type}</span>
                    </div>
                    <button type="button" title="Rename" className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-foreground"
                      onClick={(e) => { e.stopPropagation(); setEditingId(layer.id); setEditingName(layer.name); }}>
                      <PencilSimple size={12} />
                    </button>
                    <button type="button" title={layer.hidden ? 'Show layer' : 'Hide layer'} onClick={(e) => { e.stopPropagation(); onToggleHidden(layer.id); }} className="text-muted-foreground hover:text-foreground">
                      {layer.hidden ? <EyeSlash size={13} /> : <Eye size={13} />}
                    </button>
                    <button type="button" title={layer.locked ? 'Unlock layer' : 'Lock layer'} onClick={(e) => { e.stopPropagation(); onToggleLock(layer.id); }} className={cn('hover:text-foreground', layer.locked ? 'text-amber-500' : 'text-muted-foreground')}>
                      {layer.locked ? <Lock size={13} /> : <LockOpen size={13} />}
                    </button>
                  </div>
                );
              })
            )}
          </div>
          <p className="border-t px-3 py-1.5 text-[10px] text-muted-foreground">Tip: Shift+Click to multi-select. Drag rows to reorder z-stack.</p>
        </div>
      )}
    </aside>
  );
}
