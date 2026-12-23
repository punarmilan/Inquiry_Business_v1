import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Archive, Folder, Info, MagnifyingGlass, Star, UploadSimple } from '@phosphor-icons/react';
import {
  archiveUIAsset,
  getUIAssetUsage,
  listUIAssets,
  uiError,
  updateUIAsset,
  uploadUIAsset,
  uploadUIImage,
  type UIAnimationAsset,
  type UIAssetUsage,
} from '@/api/ui';
import { compactUIAnimation, parseUIAnimation } from '../../../../../mobile/frontend/src/utils/uiAnimation';
import { sanitizeSvg } from '../../../../../mobile/frontend/src/utils/uiSvg';
import type { UIAssetMimeType } from '../../../../../mobile/frontend/src/types/dynamicUI';
import { UIImagePreview } from '@/components/hyperlocal/UIVisualAssets';
import { UIAnimationPreview } from '@/components/hyperlocal/UIAnimationPreview';
import { UIImageUpload } from '@/components/hyperlocal/UIImageUpload';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { fileToBase64, formatBytes } from './studioUtils';

export function StudioAssetLibrary({
  onAssetUploaded,
  onInsertAsset,
}: {
  onAssetUploaded: (asset: UIAnimationAsset) => void;
  onInsertAsset: (asset: UIAnimationAsset) => void;
}) {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [folderFilter, setFolderFilter] = useState('');
  const [kindFilter, setKindFilter] = useState<'' | 'image' | 'svg' | 'lottie'>('');
  const [favOnly, setFavOnly] = useState(false);
  const [uploadFolder, setUploadFolder] = useState('Festivals');
  const [uploadTags, setUploadTags] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [usageModal, setUsageModal] = useState<{ asset: UIAnimationAsset; usage: UIAssetUsage } | null>(null);
  const [renameTarget, setRenameTarget] = useState<UIAnimationAsset | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const query = useQuery({
    queryKey: ['studio', 'assets-lib', search, folderFilter, kindFilter, favOnly],
    queryFn: () => listUIAssets(1, {
      ...(search ? { search } : {}),
      ...(folderFilter ? { folder: folderFilter } : {}),
      ...(kindFilter ? { kind: kindFilter } : {}),
      ...(favOnly ? { favorite: true } : {}),
    }),
  });

  const assets = query.data?.data ?? [];
  const folders = [...new Set(assets.map((a) => a.folder).filter((x): x is string => Boolean(x)))];

  async function processFiles(files: FileList | File[]) {
    setBusy(true);
    setError('');
    const tags = uploadTags.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 12);
    let uploaded = 0;
    try {
      for (const file of Array.from(files)) {
        const lower = file.name.toLowerCase();
        const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'Asset';
        if (lower.endsWith('.json')) {
          const rawText = (await file.text()).replace(/^\uFEFF/, '');
          const compacted = compactUIAnimation(JSON.parse(rawText));
          const parsed = parseUIAnimation(compacted);
          const created = await uploadUIAsset(baseName, parsed, { folder: uploadFolder, tags });
          if (created.size > 200 * 1024) {
            toast.info(`Uploaded ${baseName} (${formatBytes(created.size)}). For smoothest mobile FPS, keep Lotties under 150 KB.`);
          } else if (file.size > created.size + 4096) {
            toast.info(`Auto-optimized ${baseName}: ${formatBytes(file.size)} → ${formatBytes(created.size)}`);
          }
          onAssetUploaded(created);
          uploaded += 1;
        } else if (lower.endsWith('.svg')) {
          const raw = await file.text();
          const clean = sanitizeSvg(raw);
          if (!clean) throw new Error(`SVG "${file.name}" rejected: unsafe or unsupported elements.`);
          const b64 = btoa(unescape(encodeURIComponent(clean.sanitized)));
          const created = await uploadUIImage(baseName, 'image/svg+xml', b64, undefined, { folder: uploadFolder, tags });
          onAssetUploaded(created);
          uploaded += 1;
        } else {
          let mime: UIAssetMimeType = 'image/png';
          if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) mime = 'image/jpeg';
          else if (lower.endsWith('.webp')) mime = 'image/webp';
          else if (lower.endsWith('.gif')) mime = 'image/gif';
          else if (!lower.endsWith('.png')) throw new Error(`Unsupported file "${file.name}". Use PNG, JPG, WebP, GIF, SVG or Lottie JSON.`);
          if (file.size > 2 * 1024 * 1024) throw new Error(`"${file.name}" exceeds 2 MB. Use Crop/Compress uploader for large photos.`);
          const b64 = await fileToBase64(file);
          const created = await uploadUIImage(baseName, mime, b64, undefined, { folder: uploadFolder, tags });
          onAssetUploaded(created);
          uploaded += 1;
        }
      }
      if (uploaded) toast.success(`Uploaded ${uploaded} asset${uploaded > 1 ? 's' : ''}`);
      await qc.invalidateQueries({ queryKey: ['studio', 'assets-lib'] });
    } catch (err) {
      setError(uiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleFavorite(asset: UIAnimationAsset) {
    try {
      await updateUIAsset(asset, asset.name, asset.enabled, { folder: asset.folder, tags: asset.tags, favorite: !asset.favorite });
      await qc.invalidateQueries({ queryKey: ['studio', 'assets-lib'] });
    } catch (err) { setError(uiError(err)); }
  }

  async function saveRename() {
    if (!renameTarget || !renameValue.trim()) return;
    try {
      await updateUIAsset(renameTarget, renameValue.trim(), renameTarget.enabled, { folder: renameTarget.folder, tags: renameTarget.tags, favorite: renameTarget.favorite });
      setRenameTarget(null);
      toast.success('Asset renamed');
      await qc.invalidateQueries({ queryKey: ['studio', 'assets-lib'] });
    } catch (err) { setError(uiError(err)); }
  }

  async function checkUsage(asset: UIAnimationAsset) {
    try {
      const usage = await getUIAssetUsage(asset._id);
      setUsageModal({ asset, usage });
    } catch (err) { setError(uiError(err)); }
  }

  async function archive(asset: UIAnimationAsset) {
    try {
      await archiveUIAsset(asset);
      toast.success('Asset archived');
      await qc.invalidateQueries({ queryKey: ['studio', 'assets-lib'] });
    } catch (err) { setError(uiError(err)); }
  }

  return (
    <div className="space-y-4">
      {/* Multi-upload dropzone */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => { e.preventDefault(); setDragActive(false); if (e.dataTransfer.files.length) void processFiles(e.dataTransfer.files); }}
        className={cn('rounded-xl border-2 border-dashed bg-card p-5 text-center transition-colors', dragActive ? 'border-primary bg-primary/5' : 'border-border')}
      >
        <UploadSimple size={28} className="mx-auto mb-2 text-primary" />
        <p className="text-sm font-semibold">Drag & drop images, cutouts, GIFs, WebP, safe SVG, or Lottie JSON</p>
        <p className="mt-0.5 text-xs text-muted-foreground">Transparent PNG preserved · Server-side signature, dimension, SVG XSS & Lottie safety checks</p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <Input className="h-8 w-36 text-xs" placeholder="Folder (e.g. Festivals)" value={uploadFolder} onChange={(e) => setUploadFolder(e.target.value)} />
          <Input className="h-8 w-44 text-xs" placeholder="Tags (comma-separated)" value={uploadTags} onChange={(e) => setUploadTags(e.target.value)} />
          <Button type="button" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
            {busy ? 'Uploading…' : 'Upload Files'}
          </Button>
          <input ref={inputRef} type="file" multiple className="hidden" accept=".png,.jpg,.jpeg,.webp,.gif,.svg,.json"
            onChange={(e) => { if (e.target.files?.length) void processFiles(e.target.files); e.target.value = ''; }} />
        </div>
        <div className="mx-auto mt-3 max-w-xs border-t pt-3">
          <UIImageUpload compact initialRatio={0} buttonLabel="Crop, resize & compress photo" onUploaded={(asset) => {
            onAssetUploaded(asset);
            void qc.invalidateQueries({ queryKey: ['studio', 'assets-lib'] });
          }} />
        </div>
        {error && <p role="alert" className="mt-2 text-xs font-medium text-destructive">{error}</p>}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
        <div className="relative flex-1 min-w-[200px]">
          <MagnifyingGlass size={14} className="absolute left-2.5 top-2.5 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search assets or tags…" className="h-9 pl-8 text-xs" />
        </div>
        <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value as any)} className="h-9 rounded-md border bg-background px-2 text-xs">
          <option value="">All types</option><option value="image">Images / WebP / GIF</option><option value="svg">SVG Vectors</option><option value="lottie">Lottie JSON</option>
        </select>
        <select value={folderFilter} onChange={(e) => setFolderFilter(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-xs">
          <option value="">All folders</option>
          {folders.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <Button type="button" size="sm" variant={favOnly ? 'default' : 'outline'} className="gap-1" onClick={() => setFavOnly((v) => !v)}>
          <Star size={14} weight={favOnly ? 'fill' : 'regular'} /> Favorites
        </Button>
      </div>

      {/* Grid */}
      {query.isLoading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Loading asset library…</p>
      ) : assets.length === 0 ? (
        <div className="rounded-xl border bg-card py-12 text-center text-sm text-muted-foreground">No matching assets yet. Upload artwork above.</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {assets.map((asset) => (
            <div key={asset._id} className="flex flex-col overflow-hidden rounded-xl border bg-card shadow-sm">
              <div className="relative h-32 bg-[linear-gradient(45deg,#e2e8f0_25%,transparent_25%),linear-gradient(-45deg,#e2e8f0_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#e2e8f0_75%),linear-gradient(-45deg,transparent_75%,#e2e8f0_75%)] bg-[length:14px_14px] bg-[position:0_0,0_7px,7px_-7px,-7px_0] dark:bg-slate-800">
                {asset.kind === 'lottie' || !asset.kind
                  ? <UIAnimationPreview assetId={asset._id} height={128} controls={false} autoPlay={false} />
                  : <UIImagePreview assetId={asset._id} height={128} fit="contain" alt={asset.name} />}
                <button type="button" aria-label="Toggle favorite" onClick={() => void toggleFavorite(asset)}
                  className="absolute right-2 top-2 rounded-full bg-background/85 p-1 shadow">
                  <Star size={14} weight={asset.favorite ? 'fill' : 'regular'} className={asset.favorite ? 'text-amber-400' : 'text-muted-foreground'} />
                </button>
                <span className="absolute left-2 top-2 rounded bg-slate-900/80 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                  {asset.kind === 'svg' ? 'SVG' : asset.kind === 'image' ? (asset.mimeType?.split('/')[1]?.toUpperCase() || 'IMG') : 'LOTTIE'}
                </span>
              </div>
              <div className="flex flex-1 flex-col gap-1.5 p-2.5 text-xs">
                <button type="button" className="truncate text-left font-semibold hover:text-primary" onClick={() => { setRenameTarget(asset); setRenameValue(asset.name); }}>
                  {asset.name}
                </button>
                <p className="text-[10px] text-muted-foreground">
                  {asset.width}×{asset.height} · {formatBytes(asset.size)}{asset.hasAlpha ? ' · Alpha' : ''}{asset.animated ? ' · Animated' : ''}
                </p>
                {asset.folder && <p className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"><Folder size={11} /> {asset.folder}</p>}
                <div className="mt-auto flex items-center gap-1 pt-1.5">
                  <Button type="button" size="sm" className="h-7 flex-1 text-[11px]" onClick={() => onInsertAsset(asset)}>Add to Canvas</Button>
                  <Button type="button" size="icon" variant="outline" className="h-7 w-7" title="Check usage" onClick={() => void checkUsage(asset)}><Info size={13} /></Button>
                  <Button type="button" size="icon" variant="outline" className="h-7 w-7 text-destructive" title="Archive unused asset" onClick={() => void archive(asset)}><Archive size={13} /></Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Rename Modal */}
      <Dialog open={Boolean(renameTarget)} onOpenChange={(o) => !o && setRenameTarget(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Rename asset</DialogTitle></DialogHeader>
          <Input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} maxLength={120} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRenameTarget(null)}>Cancel</Button>
            <Button onClick={() => void saveRename()}>Save</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Usage Modal */}
      <Dialog open={Boolean(usageModal)} onOpenChange={(o) => !o && setUsageModal(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Usage · {usageModal?.asset.name}</DialogTitle></DialogHeader>
          {usageModal && (
            <div className="space-y-2 text-xs">
              <p className={usageModal.usage.inUse ? 'font-semibold text-amber-600' : 'font-semibold text-emerald-600'}>
                {usageModal.usage.inUse ? 'Protected: referenced by active designs and cannot be deleted.' : 'Not referenced by any draft, release, campaign, or template.'}
              </p>
              <p>Drafts / Releases: {usageModal.usage.revisions.length}</p>
              <p>Campaigns: {usageModal.usage.campaigns.length}</p>
              <p>Templates: {usageModal.usage.templates.length}</p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
