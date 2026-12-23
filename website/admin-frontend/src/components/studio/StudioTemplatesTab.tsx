import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowCounterClockwise, Copy, DownloadSimple, Eye, FloppyDisk, Trash, UploadSimple } from '@phosphor-icons/react';
import { BUILT_IN_TEMPLATES } from '../../../../../mobile/frontend/src/utils/uiTemplates';
import { isValidStudioConfig } from '../../../../../mobile/frontend/src/utils/uiStudioValidator';
import type { HomeFeed } from '../../../../../mobile/frontend/src/types/dynamicUI';
import type { StudioTemplate, UIStudioConfig } from '../../../../../mobile/frontend/src/types/uiStudio';
import { createUITemplate, deleteUITemplate, listUITemplates, uiError } from '@/api/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { WebParticles, WebSafeSvg } from './StudioSvgRender';

const CATEGORIES = ['all', 'festival', 'sale', 'seasonal', 'minimal', 'luxury', 'custom'] as const;

export function StudioTemplatesTab({
  currentStudio,
  feed,
  onApplyTemplate,
  onRestoreDefault,
}: {
  currentStudio: UIStudioConfig;
  feed: HomeFeed;
  onApplyTemplate: (template: StudioTemplate, mode: 'full' | 'sceneOnly') => void;
  onRestoreDefault: () => void;
}) {
  const qc = useQueryClient();
  const importRef = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<typeof CATEGORIES[number]>('all');
  const [preview, setPreview] = useState<StudioTemplate | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveDesc, setSaveDesc] = useState('');
  const [saveCategory, setSaveCategory] = useState<StudioTemplate['category']>('custom');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const customQuery = useQuery({
    queryKey: ['studio', 'templates'],
    queryFn: listUITemplates,
  });

  const customTemplates: StudioTemplate[] = (customQuery.data ?? []).map((row) => ({
    id: row._id,
    name: row.name,
    description: row.description,
    category: row.category,
    accentColor: row.accentColor,
    previewGradient: row.previewGradient,
    emoji: row.emoji,
    badge: row.badge,
    builtIn: false,
    studio: row.studio,
    feedColors: row.feedColors,
    createdAt: row.createdAt,
  }));

  const allTemplates = [...customTemplates, ...BUILT_IN_TEMPLATES];
  const visible = category === 'all' ? allTemplates : allTemplates.filter((t) => t.category === category);

  async function saveCurrentAsTemplate() {
    if (!saveName.trim()) return;
    setBusy(true);
    setError('');
    try {
      const grad = currentStudio.tabs?.[feed]?.backgroundGradient?.colors;
      await createUITemplate({
        name: saveName.trim(),
        description: saveDesc.trim() || `Saved from ${feed} tab`,
        category: saveCategory,
        accentColor: currentStudio.tabs?.[feed]?.activeIndicatorColor || '#FFD966',
        previewGradient: [grad?.[0] || '#06262F', grad?.[1] || '#117477'],
        emoji: currentStudio.header?.festiveArtworkEmoji || '✨',
        badge: 'Custom',
        studio: currentStudio,
      });
      toast.success('Custom template saved to database');
      setSaveOpen(false);
      setSaveName('');
      setSaveDesc('');
      await qc.invalidateQueries({ queryKey: ['studio', 'templates'] });
    } catch (err) {
      setError(uiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function duplicateTemplate(tpl: StudioTemplate) {
    setBusy(true);
    setError('');
    try {
      await createUITemplate({
        name: `${tpl.name} Copy`.slice(0, 80),
        description: tpl.description,
        category: tpl.category,
        accentColor: tpl.accentColor,
        previewGradient: tpl.previewGradient,
        emoji: tpl.emoji || '✨',
        badge: 'Custom',
        studio: tpl.studio,
        feedColors: tpl.feedColors,
      });
      toast.success('Template duplicated');
      await qc.invalidateQueries({ queryKey: ['studio', 'templates'] });
    } catch (err) {
      setError(uiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeCustom(tpl: StudioTemplate) {
    try {
      await deleteUITemplate(tpl.id);
      toast.success('Template removed');
      await qc.invalidateQueries({ queryKey: ['studio', 'templates'] });
    } catch (err) { setError(uiError(err)); }
  }

  function exportTemplate(tpl: StudioTemplate) {
    const blob = new Blob([JSON.stringify({ name: tpl.name, description: tpl.description, category: tpl.category, accentColor: tpl.accentColor, previewGradient: tpl.previewGradient, emoji: tpl.emoji, studio: tpl.studio }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tpl.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.template.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function importTemplate(file: File) {
    setError('');
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed?.name || !isValidStudioConfig(parsed.studio)) {
        throw new Error('Invalid template JSON: schema or safety validation failed.');
      }
      await createUITemplate({
        name: String(parsed.name).slice(0, 80),
        description: String(parsed.description || '').slice(0, 300),
        category: CATEGORIES.includes(parsed.category) && parsed.category !== 'all' ? parsed.category : 'custom',
        accentColor: /^#[0-9a-f]{6}$/i.test(parsed.accentColor) ? parsed.accentColor : '#118F91',
        previewGradient: Array.isArray(parsed.previewGradient) && parsed.previewGradient.length === 2 ? parsed.previewGradient : ['#062126', '#117477'],
        emoji: String(parsed.emoji || '✨').slice(0, 12),
        badge: 'Imported',
        studio: parsed.studio,
      });
      toast.success('Validated template imported');
      await qc.invalidateQueries({ queryKey: ['studio', 'templates'] });
    } catch (err) {
      setError(uiError(err));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3 shadow-sm">
        <div className="flex flex-wrap gap-1">
          {CATEGORIES.map((c) => (
            <button key={c} type="button" onClick={() => setCategory(c)}
              className={cn('rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition-colors',
                category === c ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted')}>
              {c}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setSaveOpen(true)}><FloppyDisk size={14} /> Save Current</Button>
          <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => importRef.current?.click()}><UploadSimple size={14} /> Import JSON</Button>
          <input ref={importRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importTemplate(f); e.target.value = ''; }} />
          <Button type="button" size="sm" variant="ghost" className="gap-1.5 text-muted-foreground" onClick={onRestoreDefault}><ArrowCounterClockwise size={14} /> Restore Default</Button>
        </div>
      </div>

      {error && <p role="alert" className="text-xs font-medium text-destructive">{error}</p>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {visible.map((tpl) => {
          const tplScene = tpl.studio.tabs?.all?.scene;
          const leftArt = tplScene?.layers.find((l) => l.type === 'svg' && l.x < 30);
          const rightArt = tplScene?.layers.find((l) => l.type === 'svg' && l.x > 60);
          const headline = tplScene?.layers.find((l) => l.type === 'text');
          const particle = tplScene?.layers.find((l) => l.type === 'particles');
          return (
            <div key={tpl.id} className="group flex flex-col overflow-hidden rounded-2xl border bg-card shadow-sm transition-shadow hover:shadow-md">
              <div className="relative h-36 overflow-hidden p-3 text-white" style={{ background: `linear-gradient(135deg, ${tpl.previewGradient[0]}, ${tpl.previewGradient[1]})` }}>
                {particle?.particles && <WebParticles config={{ ...particle.particles, count: 14 }} playing={false} />}
                {leftArt?.svg && <div className="pointer-events-none absolute bottom-1 left-1 h-20 w-16"><WebSafeSvg svg={leftArt.svg} /></div>}
                {rightArt?.svg && <div className="pointer-events-none absolute bottom-1 right-1 h-20 w-16"><WebSafeSvg svg={rightArt.svg} /></div>}
                <div className="relative z-10 flex h-full flex-col items-center justify-center text-center">
                  <span className="text-xs uppercase tracking-widest opacity-80">{tpl.emoji}</span>
                  <p className="mt-1 text-base font-black tracking-tight" style={{ color: tpl.accentColor }}>{headline?.text?.en || tpl.name}</p>
                </div>
                {tpl.badge && <span className="absolute right-2 top-2 rounded-full bg-black/50 px-2 py-0.5 text-[10px] font-bold">{tpl.badge}</span>}
              </div>

              <div className="flex flex-1 flex-col gap-2 p-3 text-xs">
                <div>
                  <h3 className="font-bold">{tpl.name}</h3>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">{tpl.description}</p>
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-2">
                  <Button type="button" size="sm" className="h-7 flex-1 text-[11px]" onClick={() => onApplyTemplate(tpl, 'full')}>Apply</Button>
                  <Button type="button" size="icon" variant="outline" className="h-7 w-7" title="Preview" onClick={() => setPreview(tpl)}><Eye size={13} /></Button>
                  <Button type="button" size="icon" variant="outline" className="h-7 w-7" title="Duplicate as custom" disabled={busy} onClick={() => void duplicateTemplate(tpl)}><Copy size={13} /></Button>
                  <Button type="button" size="icon" variant="outline" className="h-7 w-7" title="Export JSON" onClick={() => exportTemplate(tpl)}><DownloadSimple size={13} /></Button>
                  {!tpl.builtIn && <Button type="button" size="icon" variant="outline" className="h-7 w-7 text-destructive" title="Delete custom template" onClick={() => void removeCustom(tpl)}><Trash size={13} /></Button>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Preview Modal */}
      <Dialog open={Boolean(preview)} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{preview?.emoji} {preview?.name}</DialogTitle></DialogHeader>
          {preview && (
            <div className="space-y-4">
              <div className="relative h-48 overflow-hidden rounded-2xl text-white" style={{ background: `linear-gradient(135deg, ${preview.previewGradient[0]}, ${preview.previewGradient[1]})` }}>
                {preview.studio.tabs?.all?.scene?.layers.map((layer) => {
                  if (layer.type === 'particles' && layer.particles) return <WebParticles key={layer.id} config={layer.particles} playing />;
                  if (layer.type === 'svg' && layer.svg) return <div key={layer.id} style={{ position: 'absolute', left: `${layer.x}%`, top: `${layer.y}%`, width: `${layer.width}%`, height: `${layer.height}%` }}><WebSafeSvg svg={layer.svg} /></div>;
                  if (layer.type === 'text' || layer.type === 'discountLabel') {
                    return (
                      <div key={layer.id} className="flex items-center justify-center text-center font-black"
                        style={{ position: 'absolute', left: `${layer.x}%`, top: `${layer.y}%`, width: `${layer.width}%`, height: `${layer.height}%`, color: layer.style?.color, fontSize: layer.style?.fontSize, backgroundColor: layer.style?.backgroundColor, borderRadius: layer.style?.borderRadius }}>
                        {layer.text?.en}
                      </div>
                    );
                  }
                  return null;
                })}
              </div>
              <p className="text-xs text-muted-foreground">{preview.description}</p>
              <div className="flex gap-2">
                <Button className="flex-1" onClick={() => { onApplyTemplate(preview, 'full'); setPreview(null); }}>Apply Full Template</Button>
                <Button variant="outline" className="flex-1" onClick={() => { onApplyTemplate(preview, 'sceneOnly'); setPreview(null); }}>Apply Headline Scene to "{feed}"</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Save Custom Modal */}
      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Save Current Design as Custom Template</DialogTitle></DialogHeader>
          <div className="space-y-3 text-xs">
            <label className="block space-y-1 font-medium">Template name<Input value={saveName} onChange={(e) => setSaveName(e.target.value)} maxLength={80} placeholder="Monsoon Weekend Special" /></label>
            <label className="block space-y-1 font-medium">Description<Input value={saveDesc} onChange={(e) => setSaveDesc(e.target.value)} maxLength={300} placeholder="Animated teal layout with rain & discount banner" /></label>
            <label className="block space-y-1 font-medium">Category
              <select className="h-9 w-full rounded-md border bg-background px-2" value={saveCategory} onChange={(e) => setSaveCategory(e.target.value as any)}>
                {CATEGORIES.filter((c) => c !== 'all').map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setSaveOpen(false)}>Cancel</Button>
            <Button disabled={busy || !saveName.trim()} onClick={() => void saveCurrentAsTemplate()}>Save Template</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
