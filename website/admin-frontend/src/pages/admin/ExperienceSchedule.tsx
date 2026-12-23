import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { listCities } from '@/api/hyperlocal';
import { listUICampaigns, saveUICampaign, uiError, type UICampaign, type UICampaignInput } from '@/api/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import type { UIWorkspace } from '@/hooks/useUIWorkspace';
import { campaignInstant, campaignLocalTime } from '@/utils/uiCampaignPresets';

export function ExperienceSchedule({ workspace, visible }: { workspace: UIWorkspace; visible: boolean }) {
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [stopping, setStopping] = useState<UICampaign | null>(null);
  const cities = useQuery({ queryKey: ['studio', 'cities'], enabled: visible, queryFn: listCities });
  const campaigns = useQuery({ queryKey: ['studio', 'campaigns', page], enabled: visible, queryFn: () => listUICampaigns(page), refetchInterval: 60000 });
  const { head, draft, hasUnsavedChanges } = workspace;
  const saved = draft?.config.kind === 'page' ? draft.config : null;

  async function schedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!head || !saved || hasUnsavedChanges || saving) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = String(fields.get('name')).trim();
    const city = String(fields.get('city'));
    setSaving(true);
    setError('');
    try {
      const startsAt = campaignInstant(String(fields.get('start')));
      const endsAt = campaignInstant(String(fields.get('end')));
      if (endsAt <= startsAt || Date.parse(endsAt) <= Date.now()) throw new Error('Choose an end time after the start and in the future.');
      const input: UICampaignInput = {
        identifier: 'home-' + crypto.randomUUID(), name, festival: 'custom',
        releaseId: head._id, homePage: saved, animationAssetId: null,
        startsAt, endsAt, timezone: 'Asia/Kolkata', cityIds: city === 'all' ? [] : [city],
        priority: Number(fields.get('priority')), state: 'scheduled', enabled: true,
        reason: 'Schedule home design for ' + name,
      };
      await saveUICampaign(null, input);
      form.reset();
      toast.success('Campaign scheduled');
      if (page === 1) await campaigns.refetch();
      else setPage(1);
    } catch (cause) {
      setError(uiError(cause));
    } finally {
      setSaving(false);
    }
  }

  async function stop() {
    if (!stopping || saving) return;
    const { _id, version, name, identifier, startsAt, endsAt, cityIds, priority, releaseId, animationAssetId, festival } = stopping;
    setSaving(true);
    setError('');
    try {
      await saveUICampaign(_id, {
        name, identifier, startsAt, endsAt, cityIds, priority, releaseId, animationAssetId, festival,
        expectedVersion: version, timezone: 'Asia/Kolkata', state: 'disabled', enabled: false, reason: 'Stop campaign from Experience Studio',
      });
      toast.success('Campaign stopped');
      await campaigns.refetch();
    } catch (cause) {
      setError(uiError(cause));
    } finally {
      setSaving(false);
      setStopping(null);
    }
  }

  return <div className="space-y-4 text-sm">
    <h2 className="text-base font-semibold">Schedule a home design</h2>
    <p className="text-muted-foreground">
      {!head ? 'Publish a default home design first. Then save your festival design as a draft.'
        : !saved || hasUnsavedChanges ? 'Save your design as a draft before scheduling.'
        : 'This campaign uses your saved home draft and the other pages from release ' + head.generation + '. The regular design returns after the campaign ends.'}
    </p>
    <form onSubmit={schedule}>
      <fieldset disabled={!head || !saved || hasUnsavedChanges || saving} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <label className="space-y-1 sm:col-span-2">Campaign name<Input name="name" required maxLength={120} placeholder="Diwali weekend" /></label>
        <label className="min-w-0 space-y-1">Start (IST)<Input type="datetime-local" name="start" required /></label>
        <label className="min-w-0 space-y-1">End (IST)<Input type="datetime-local" name="end" required /></label>
        <label className="space-y-1">Audience
          <select name="city" defaultValue="" className="h-10 w-full rounded-md border bg-background px-2" required>
            <option value="" disabled>Choose city</option>
            <option value="all">All cities</option>
            {cities.data?.filter(city => city.isActive).map(city => <option key={city._id} value={city._id}>{city.name}, {city.state}</option>)}
          </select>
        </label>
        <label className="space-y-1">Priority (higher wins)<Input type="number" min={0} max={1000} name="priority" defaultValue={10} required /></label>
        <Button type="submit" disabled={saving}>Schedule campaign</Button>
      </fieldset>
    </form>
    {cities.isError && <button type="button" className="text-primary underline" onClick={() => void cities.refetch()}>Retry loading cities</button>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <h2 className="border-t pt-4 font-semibold">Campaigns</h2>
    {campaigns.isError && <Button variant="outline" onClick={() => void campaigns.refetch()}>Retry loading campaigns</Button>}
    {campaigns.data?.data.length === 0 && <p className="text-muted-foreground">No campaigns yet.</p>}
    {campaigns.data?.data.map(row => <div key={row._id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
      <div className="min-w-0 space-y-1">
        <p className="break-words font-medium">{row.name} · {row.status}</p>
        <p className="text-xs text-muted-foreground">{campaignLocalTime(row.startsAt).replace('T', ' ')} – {campaignLocalTime(row.endsAt).replace('T', ' ')} IST</p>
        <p className="text-xs text-muted-foreground">{row.cityIds.length ? row.cityIds.map(id => cities.data?.find(city => city._id === id)?.name || id).join(', ') : 'All cities'} · Priority {row.priority}</p>
      </div>
      {['active', 'scheduled'].includes(row.status) && <Button variant="outline" disabled={saving} onClick={() => setStopping(row)}>Stop</Button>}
    </div>)}
    {campaigns.data && campaigns.data.pagination.pages > 1 && <div className="flex justify-between">
      <Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
      <Button variant="outline" disabled={page >= campaigns.data.pagination.pages} onClick={() => setPage(page + 1)}>Next</Button>
    </div>}
    <ConfirmDialog open={!!stopping} onOpenChange={open => { if (!open) setStopping(null); }}
      title="Stop campaign?" description={'Disable ' + stopping?.name + ' for its entire audience.'}
      confirmLabel="Stop campaign" onConfirm={stop} loading={saving} destructive />
  </div>;
}
