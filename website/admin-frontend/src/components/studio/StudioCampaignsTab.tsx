import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, Pause, Play, RocketLaunch, Warning } from '@phosphor-icons/react';
import { listCities } from '@/api/hyperlocal';
import {
  duplicateUICampaign,
  listUICampaigns,
  pauseUICampaign,
  previewUICampaign,
  saveUICampaign,
  uiError,
  type UICampaign,
  type UICampaignInput,
} from '@/api/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import type { UIWorkspace } from '@/hooks/useUIWorkspace';
import { campaignInstant, campaignLocalTime } from '@/utils/uiCampaignPresets';
import { cn } from '@/lib/utils';

const STATUS_BADGE: Record<UICampaign['status'], string> = {
  active: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  scheduled: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
  paused: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  draft: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  expired: 'bg-muted text-muted-foreground',
  disabled: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
};

const TIMEZONES = ['Asia/Kolkata', 'UTC', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York'];

export function StudioCampaignsTab({ workspace, visible }: { workspace: UIWorkspace; visible: boolean }) {
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [conflicts, setConflicts] = useState<Array<{ id: string; name: string; priority: number }>>([]);
  const [stopping, setStopping] = useState<UICampaign | null>(null);
  const [platforms, setPlatforms] = useState<Array<'android' | 'ios'>>([]);
  const [targetTabs, setTargetTabs] = useState<Array<'all' | 'popular' | 'offers' | 'nearby'>>([]);
  const [timezone, setTimezone] = useState('Asia/Kolkata');

  const cities = useQuery({ queryKey: ['studio', 'cities'], enabled: visible, queryFn: listCities });
  const campaigns = useQuery({ queryKey: ['studio', 'campaigns', page], enabled: visible, queryFn: () => listUICampaigns(page), refetchInterval: 60_000 });
  const { head, draft, hasUnsavedChanges } = workspace;
  const savedHome = draft?.config.kind === 'page' ? draft.config : null;

  function buildInput(form: HTMLFormElement, activateNow = false): UICampaignInput {
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    const city = String(fd.get('city') || 'all');
    const startsAt = activateNow ? new Date().toISOString() : campaignInstant(String(fd.get('start')));
    const endsAt = campaignInstant(String(fd.get('end')));
    if (!startsAt || !endsAt || Date.parse(endsAt) <= Date.parse(startsAt) || Date.parse(endsAt) <= Date.now()) {
      throw new Error('Choose an end time after start and in the future.');
    }
    return {
      identifier: `home-${crypto.randomUUID().slice(0, 12)}`,
      name,
      description: String(fd.get('description') || '').trim(),
      festival: (String(fd.get('festival') || 'custom') as UICampaignInput['festival']),
      releaseId: head!._id,
      homePage: savedHome!,
      animationAssetId: null,
      startsAt,
      endsAt,
      timezone,
      cityIds: city === 'all' ? [] : [city],
      targetTabs,
      platforms,
      minAppVersion: String(fd.get('minAppVersion') || '').trim(),
      priority: Number(fd.get('priority') || 10),
      state: 'scheduled',
      enabled: true,
      paused: false,
      reason: `Schedule campaign: ${name}`,
    };
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>, activateNow = false) {
    event.preventDefault();
    if (!head || !savedHome || hasUnsavedChanges || saving) return;
    setSaving(true);
    setError('');
    setConflicts([]);
    try {
      const form = event.currentTarget;
      const input = buildInput(form, activateNow);
      const preview = await previewUICampaign(input);
      if (preview.conflicts.some((c) => c.priority === input.priority)) {
        setConflicts(preview.conflicts);
        throw new Error('Overlapping campaign has the exact same priority. Raise or lower priority to resolve.');
      }
      await saveUICampaign(null, input);
      form.reset();
      toast.success(activateNow ? 'Campaign activated immediately' : 'Campaign scheduled');
      if (page === 1) await campaigns.refetch();
      else setPage(1);
    } catch (err) {
      setError(uiError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handlePauseToggle(row: UICampaign) {
    setSaving(true);
    setError('');
    try {
      await pauseUICampaign(row._id, !row.paused, row.version, row.paused ? 'Resumed from studio' : 'Paused from studio');
      toast.success(row.paused ? 'Campaign resumed' : 'Campaign paused');
      await campaigns.refetch();
    } catch (err) { setError(uiError(err)); }
    finally { setSaving(false); }
  }

  async function handleDuplicate(row: UICampaign) {
    setSaving(true);
    setError('');
    try {
      await duplicateUICampaign(row._id);
      toast.success('Campaign duplicated as draft');
      await campaigns.refetch();
    } catch (err) { setError(uiError(err)); }
    finally { setSaving(false); }
  }

  async function handleStop() {
    if (!stopping || saving) return;
    setSaving(true);
    try {
      await saveUICampaign(stopping._id, {
        name: stopping.name, identifier: stopping.identifier, description: stopping.description,
        startsAt: stopping.startsAt, endsAt: stopping.endsAt, cityIds: stopping.cityIds,
        targetTabs: stopping.targetTabs, platforms: stopping.platforms, minAppVersion: stopping.minAppVersion,
        priority: stopping.priority, releaseId: stopping.releaseId, animationAssetId: stopping.animationAssetId,
        festival: stopping.festival, expectedVersion: stopping.version, timezone: stopping.timezone || 'Asia/Kolkata',
        state: 'disabled', enabled: false, reason: 'Stop campaign from Experience Studio',
      });
      toast.success('Campaign stopped — baseline restored');
      await campaigns.refetch();
    } catch (err) { setError(uiError(err)); }
    finally { setSaving(false); setStopping(null); }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* Create / Schedule Campaign */}
      <section className="space-y-4 rounded-xl border bg-card p-5 shadow-sm text-xs">
        <div>
          <h2 className="text-base font-bold">Schedule Campaign</h2>
          <p className="mt-1 text-muted-foreground">
            {!head ? 'Publish a baseline home release first, then save your campaign design as a draft.'
              : !savedHome || hasUnsavedChanges ? 'Save your current draft before scheduling.'
                : `Snapshotting saved draft · Baseline restores automatically on expiry (Gen ${head.generation}).`}
          </p>
        </div>

        <form id="campaign-form" onSubmit={(e) => void onSubmit(e, false)}>
          <fieldset disabled={!head || !savedHome || hasUnsavedChanges || saving} className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 sm:col-span-2 font-medium">Campaign name<Input name="name" required maxLength={120} placeholder="Christmas Campaign 2026" /></label>
            <label className="space-y-1 sm:col-span-2 font-medium">Description<Input name="description" maxLength={500} placeholder="Snowfall, trees, golden headline & 4 promo cards" /></label>
            <label className="space-y-1 font-medium">Festival<select name="festival" defaultValue="christmas" className="h-9 w-full rounded-md border bg-background px-2">
              <option value="christmas">Christmas</option><option value="diwali">Diwali</option><option value="holi">Holi</option>
              <option value="new-year">New Year</option><option value="custom">Custom</option>
            </select></label>
            <label className="space-y-1 font-medium">Timezone<select value={timezone} onChange={(e) => setTimezone(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2">
              {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
            </select></label>
            <label className="space-y-1 font-medium">Start ({timezone === 'Asia/Kolkata' ? 'IST' : timezone})<Input type="datetime-local" name="start" required /></label>
            <label className="space-y-1 font-medium">End ({timezone === 'Asia/Kolkata' ? 'IST' : timezone})<Input type="datetime-local" name="end" required /></label>
            <label className="space-y-1 font-medium">City targeting<select name="city" defaultValue="all" className="h-9 w-full rounded-md border bg-background px-2">
              <option value="all">All cities</option>
              {cities.data?.filter((c) => c.isActive).map((c) => <option key={c._id} value={c._id}>{c.name}, {c.state}</option>)}
            </select></label>
            <label className="space-y-1 font-medium">Priority (higher wins)<Input type="number" min={0} max={1000} name="priority" defaultValue={20} required /></label>
            <label className="space-y-1 font-medium">Min app version<Input name="minAppVersion" placeholder="e.g. 1.0.3 (optional)" /></label>
            <div className="space-y-1 font-medium">
              <span>Platforms</span>
              <div className="flex gap-3 pt-1.5">
                {(['android', 'ios'] as const).map((p) => (
                  <label key={p} className="flex items-center gap-1 capitalize">
                    <input type="checkbox" checked={platforms.includes(p)} onChange={() => setPlatforms((prev) => prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p])} /> {p}
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-1 sm:col-span-2 font-medium">
              <span>Target Home Tabs (leave empty for all)</span>
              <div className="flex flex-wrap gap-3 pt-1">
                {(['all', 'popular', 'offers', 'nearby'] as const).map((t) => (
                  <label key={t} className="flex items-center gap-1 capitalize">
                    <input type="checkbox" checked={targetTabs.includes(t)} onChange={() => setTargetTabs((prev) => prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t])} /> {t}
                  </label>
                ))}
              </div>
            </div>
            <Button type="submit" disabled={saving}>Schedule Campaign</Button>
            <Button type="button" variant="outline" disabled={saving} className="gap-1.5" onClick={() => {
              const form = document.getElementById('campaign-form') as HTMLFormElement | null;
              if (form) void onSubmit({ preventDefault() {}, currentTarget: form } as any, true);
            }}><RocketLaunch size={14} /> Activate Immediately</Button>
          </fieldset>
        </form>

        {conflicts.length > 0 && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-amber-700 dark:text-amber-300">
            <p className="flex items-center gap-1 font-semibold"><Warning size={14} /> Schedule conflicts:</p>
            {conflicts.map((c) => <p key={c.id}>• {c.name} (Priority {c.priority})</p>)}
          </div>
        )}
        {error && <p role="alert" className="text-destructive font-medium">{error}</p>}
      </section>

      {/* Campaign List */}
      <section className="space-y-3 rounded-xl border bg-card p-5 shadow-sm text-xs">
        <h2 className="text-base font-bold">Active & Scheduled Campaigns</h2>
        {campaigns.data?.data.length === 0 && <p className="py-8 text-center text-muted-foreground">No campaigns scheduled yet.</p>}
        <div className="space-y-2.5">
          {campaigns.data?.data.map((row) => (
            <div key={row._id} className="space-y-2 rounded-xl border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold">{row.name}</span>
                    <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold uppercase', STATUS_BADGE[row.status])}>{row.status}</span>
                  </div>
                  {row.description && <p className="text-[11px] text-muted-foreground">{row.description}</p>}
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {campaignLocalTime(row.startsAt).replace('T', ' ')} → {campaignLocalTime(row.endsAt).replace('T', ' ')} IST · Priority {row.priority}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    Cities: {row.cityIds.length ? `${row.cityIds.length} selected` : 'All'} · Platforms: {row.platforms?.length ? row.platforms.join(', ') : 'All'}
                    {row.minAppVersion ? ` · Min v${row.minAppVersion}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {['active', 'scheduled', 'paused'].includes(row.status) && (
                    <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-[10px]" onClick={() => void handlePauseToggle(row)}>
                      {row.paused ? <Play size={11} /> : <Pause size={11} />} {row.paused ? 'Resume' : 'Pause'}
                    </Button>
                  )}
                  <Button type="button" size="icon" variant="outline" className="h-7 w-7" title="Duplicate campaign" onClick={() => void handleDuplicate(row)}><Copy size={12} /></Button>
                  {['active', 'scheduled', 'paused'].includes(row.status) && (
                    <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[10px] text-destructive" onClick={() => setStopping(row)}>Stop</Button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
        {campaigns.data && campaigns.data.pagination.pages > 1 && (
          <div className="flex justify-between pt-2">
            <Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
            <Button variant="outline" size="sm" disabled={page >= campaigns.data.pagination.pages} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        )}
      </section>

      <ConfirmDialog open={!!stopping} onOpenChange={(o) => !o && setStopping(null)} title="Stop campaign?"
        description={`Disable ${stopping?.name} and restore the active baseline home design.`}
        confirmLabel="Stop campaign" onConfirm={handleStop} loading={saving} destructive />
    </div>
  );
}
