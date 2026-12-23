import { useState } from 'react';
import { GitDiff, QrCode } from '@phosphor-icons/react';
import type { UIWorkspace } from '@/hooks/useUIWorkspace';
import { getUIConfig, type UIRelease } from '@/api/ui';
import { UIReleaseControls } from '@/components/hyperlocal/UIReleaseControls';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export function StudioVersionsTab({ workspace }: { workspace: UIWorkspace }) {
  const [autosaveNote, setAutosaveNote] = useState(true);
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [diffText, setDiffText] = useState<string | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  async function runCompare() {
    const relA = workspace.releases.find((r) => r._id === compareA);
    const relB = workspace.releases.find((r) => r._id === compareB);
    if (!relA || !relB) return;
    setDiffLoading(true);
    try {
      const fetchHome = async (rel: UIRelease) => {
        const revId = rel.pageRevisionIds?.offersHome;
        return revId ? (await getUIConfig(revId)).config : null;
      };
      const [a, b] = await Promise.all([fetchHome(relA), fetchHome(relB)]);
      const summary: string[] = [];
      summary.push(`Comparing Gen ${relA.generation} → Gen ${relB.generation}`);
      summary.push(`Reasons: "${relA.reason}" → "${relB.reason}"`);
      const strA = JSON.stringify(a, null, 2).split('\n');
      const strB = JSON.stringify(b, null, 2).split('\n');
      summary.push(`Config size: ${JSON.stringify(a).length} B → ${JSON.stringify(b).length} B`);
      let changed = 0;
      const maxLen = Math.max(strA.length, strB.length);
      for (let i = 0; i < maxLen && changed < 40; i += 1) {
        if (strA[i] !== strB[i]) {
          summary.push(`L${i + 1}: - ${strA[i] ?? '(empty)'}`);
          summary.push(`L${i + 1}: + ${strB[i] ?? '(empty)'}`);
          changed += 1;
        }
      }
      if (!changed) summary.push('No differences detected in offersHome configuration.');
      setDiffText(summary.join('\n'));
    } finally {
      setDiffLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-xs shadow-sm">
        <label className="flex items-center gap-2 font-medium">
          <input type="checkbox" checked={autosaveNote} onChange={(e) => setAutosaveNote(e.target.checked)} />
          Autosave indicator active in Design Studio toolbar
        </label>
        <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setQrOpen(true)}>
          <QrCode size={14} /> Preview on Test Device
        </Button>
      </div>

      <UIReleaseControls workspace={workspace} />

      {/* Version Diff Comparison */}
      <section className="space-y-3 rounded-xl border bg-card p-5 text-xs shadow-sm">
        <div className="flex items-center gap-2">
          <GitDiff size={16} className="text-primary" />
          <h3 className="text-sm font-bold">Compare Release Versions</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={compareA} onChange={(e) => setCompareA(e.target.value)} className="h-9 rounded-md border bg-background px-2">
            <option value="">Select base generation…</option>
            {workspace.releases.map((r) => <option key={r._id} value={r._id}>Gen {r.generation} · {r.reason.slice(0, 40)}</option>)}
          </select>
          <span className="text-muted-foreground">vs</span>
          <select value={compareB} onChange={(e) => setCompareB(e.target.value)} className="h-9 rounded-md border bg-background px-2">
            <option value="">Select target generation…</option>
            {workspace.releases.map((r) => <option key={r._id} value={r._id}>Gen {r.generation} · {r.reason.slice(0, 40)}</option>)}
          </select>
          <Button type="button" size="sm" disabled={!compareA || !compareB || diffLoading} onClick={() => void runCompare()}>
            {diffLoading ? 'Comparing…' : 'Compare'}
          </Button>
        </div>
        {diffText && (
          <pre className="max-h-72 overflow-auto rounded-lg border bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-emerald-300">
            {diffText}
          </pre>
        )}
      </section>

      <Dialog open={qrOpen} onOpenChange={setQrOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Preview on Test Mobile Device</DialogTitle></DialogHeader>
          <div className="space-y-2 text-xs text-muted-foreground">
            <p>1. Save your draft or schedule it for your test city in <strong>Campaigns & Schedule</strong>.</p>
            <p>2. Open the InquiryExperts app on your test device using the local/staging API endpoint.</p>
            <p>3. Pull down to refresh on the Home screen — the app calls <code className="rounded bg-muted px-1">/ui/runtime?rendererVersion=8&amp;campaignVersion=1</code> and renders the active design immediately.</p>
            <p>4. Drafts remain strictly private until published or activated inside a scheduled campaign.</p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
