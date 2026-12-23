import client from './client';
import type { UIPage, UITheme, UIAssetMetadata, UIAssetMimeType } from '../../../../mobile/frontend/src/types/dynamicUI';
import type { StudioTemplate, UIStudioConfig } from '../../../../mobile/frontend/src/types/uiStudio';

export type UIConfig = UIPage | UITheme;
export type UIAnimationAsset = Omit<UIAssetMetadata, 'id'> & {
  _id: string;
  name: string;
  folder?: string;
  tags?: string[];
  favorite?: boolean;
  svgContent?: string;
  enabled: boolean;
  archived: boolean;
  assetVersion: number;
  animation?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
};
export type UIAssetUsage = {
  inUse: boolean;
  campaigns: Array<{ id: string; name: string; identifier: string; state: string }>;
  revisions: Array<{ id: string; key: string; status: string; draftVersion: number }>;
  templates: Array<{ id: string; name: string }>;
};
export type UISavedTemplate = {
  _id: string;
  name: string;
  description: string;
  category: StudioTemplate['category'];
  accentColor: string;
  previewGradient: [string, string];
  emoji: string;
  badge: string;
  studio: UIStudioConfig;
  feedColors?: StudioTemplate['feedColors'];
  createdAt?: string;
  updatedAt?: string;
};

type List<T> = { data: T[]; pagination: { page: number; pages: number; total: number } };

export const listUIAssets = async (page = 1, filters: { folder?: string; search?: string; kind?: string; favorite?: boolean; tag?: string } = {}) =>
  (await client.get<List<UIAnimationAsset>>('/ui/assets', {
    params: {
      page,
      limit: 100,
      ...(filters.folder ? { folder: filters.folder } : {}),
      ...(filters.search ? { search: filters.search } : {}),
      ...(filters.kind ? { kind: filters.kind } : {}),
      ...(filters.favorite !== undefined ? { favorite: String(filters.favorite) } : {}),
      ...(filters.tag ? { tag: filters.tag } : {}),
    },
  })).data;
export const getUIAsset = async (id: string) => (await client.get<{ asset: UIAnimationAsset }>(`/ui/assets/${id}`)).data.asset;
export const getUIAssetUsage = async (id: string) => (await client.get<UIAssetUsage>(`/ui/assets/${id}/usage`)).data;
export const uploadUIAsset = async (name: string, animation: unknown, meta?: { folder?: string; tags?: string[] }) =>
  (await client.post<{ asset: UIAnimationAsset }>('/ui/assets', { name, mimeType: 'application/json', animation, ...meta })).data.asset;
export const uploadUIImage = async (
  name: string,
  mimeType: UIAssetMimeType,
  dataBase64: string,
  signal?: AbortSignal,
  meta?: { folder?: string; tags?: string[] },
) => (await client.post<{ asset: UIAnimationAsset }>('/ui/assets/image', { name, mimeType, dataBase64, ...meta }, { signal, timeout: 30_000 })).data.asset;
export const getUIImageContent = async (id: string, signal?: AbortSignal) =>
  (await client.get<Blob>(`/ui/assets/${id}/content`, { responseType: 'blob', signal, timeout: 15_000 })).data;
export const updateUIAsset = async (
  asset: UIAnimationAsset,
  name: string,
  enabled: boolean,
  extra?: { folder?: string; tags?: string[]; favorite?: boolean },
) => (await client.put<{ asset: UIAnimationAsset }>(`/ui/assets/${asset._id}`, { name, enabled, expectedVersion: asset.assetVersion, ...extra })).data.asset;
export const archiveUIAsset = async (asset: UIAnimationAsset) =>
  (await client.post(`/ui/assets/${asset._id}/archive`, { expectedVersion: asset.assetVersion })).data;

export const listUITemplates = async () => (await client.get<{ data: UISavedTemplate[] }>('/ui/templates')).data.data;
export const createUITemplate = async (input: Omit<UISavedTemplate, '_id' | 'createdAt' | 'updatedAt'>) =>
  (await client.post<{ template: UISavedTemplate }>('/ui/templates', input)).data.template;
export const updateUITemplate = async (id: string, input: Omit<UISavedTemplate, '_id' | 'createdAt' | 'updatedAt'>) =>
  (await client.put<{ template: UISavedTemplate }>(`/ui/templates/${id}`, input)).data.template;
export const deleteUITemplate = async (id: string) => (await client.delete(`/ui/templates/${id}`)).data;

export type UIRevision = { _id: string; kind: 'page' | 'theme'; key: string; status: 'draft' | 'published'; draftVersion: number; config: UIConfig; createdAt: string; updatedAt: string };
export type UIRelease = { _id: string; generation: number; pageRevisionIds: Record<string, string>; themeRevisionId: string | null; reason: string; actor?: string; createdAt: string; rolledBackFrom?: string | null };
export const listUIConfigs = async (kind: UIConfig['kind'], page = 1) => (await client.get<List<UIRevision>>('/ui/configs', { params: { kind, status: 'draft', page, limit: 100 } })).data;
export const getUIConfig = async (id: string) => (await client.get<{ config: UIRevision }>(`/ui/configs/${id}`)).data.config;
export const saveUIConfig = async (config: UIConfig, draft: UIRevision | null, sourceRevisionId?: string) => {
  const body = draft ? { config, expectedDraftVersion: draft.draftVersion } : { config, ...(sourceRevisionId ? { sourceRevisionId } : {}) };
  return (draft ? await client.put<{ config: UIRevision }>(`/ui/configs/${draft._id}`, body) : await client.post<{ config: UIRevision }>('/ui/configs', body)).data.config;
};
export const validateUIConfig = async (config: UIConfig) => (await client.post('/ui/configs/validate', { config })).data;
export const validateUIDraft = async (draft: UIRevision) => (await client.post<{ generation: number }>(`/ui/configs/${draft._id}/validate`, { expectedDraftVersion: draft.draftVersion })).data;
export const publishUIDraft = async (draft: UIRevision, expectedGeneration: number, reason: string) =>
  (await client.post(`/ui/configs/${draft._id}/publish`, { expectedDraftVersion: draft.draftVersion, expectedGeneration, reason })).data;
const releaseCursors = new Map<number, string>();
export const listUIReleases = async (page = 1, signal?: AbortSignal) => {
  if (page === 1) releaseCursors.clear();
  const result = (await client.get<List<UIRelease> & { pagination: { nextCursor?: string | null } }>('/ui/releases', { signal, params: { page, limit: 20, cursor: releaseCursors.get(page) } })).data;
  if (result.pagination.nextCursor) releaseCursors.set(page + 1, result.pagination.nextCursor);
  return result;
};
export const rollbackUIRelease = async (id: string, expectedGeneration: number, reason: string) =>
  (await client.post(`/ui/releases/${id}/rollback`, { expectedGeneration, reason })).data;

export type UICampaignInput = {
  identifier: string; name: string; description?: string;
  festival: 'diwali' | 'holi' | 'christmas' | 'new-year' | 'custom';
  releaseId: string; animationAssetId: string | null;
  homePage?: UIPage;
  startsAt: string; endsAt: string; timezone: string;
  cityIds: string[]; targetTabs?: Array<'all' | 'popular' | 'offers' | 'nearby'>;
  platforms?: Array<'android' | 'ios'>; minAppVersion?: string; paused?: boolean;
  priority: number; state: 'draft' | 'scheduled' | 'disabled'; enabled: boolean; reason: string; expectedVersion?: number;
};
export type UICampaign = Omit<UICampaignInput, 'reason' | 'expectedVersion'> & {
  _id: string; version: number;
  status: 'draft' | 'scheduled' | 'active' | 'expired' | 'disabled' | 'paused';
  audit?: { actor: string; at: string; reason: string; version: number }[];
};
export const listUICampaigns = async (page = 1) => (await client.get<List<UICampaign>>('/ui/campaigns', { params: { page, limit: 20 } })).data;
export const getUICampaign = async (id: string) => (await client.get<{ campaign: UICampaign }>(`/ui/campaigns/${id}`)).data.campaign;
export const saveUICampaign = async (id: string | null, input: UICampaignInput) =>
  (id ? await client.put<{ campaign: UICampaign }>(`/ui/campaigns/${id}`, input) : await client.post<{ campaign: UICampaign }>('/ui/campaigns', input)).data.campaign;
export const pauseUICampaign = async (id: string, paused: boolean, expectedVersion: number, reason: string) =>
  (await client.post<{ campaign: UICampaign }>(`/ui/campaigns/${id}/pause`, { paused, expectedVersion, reason })).data.campaign;
export const duplicateUICampaign = async (id: string) =>
  (await client.post<{ campaign: UICampaign }>(`/ui/campaigns/${id}/duplicate`)).data.campaign;
export const previewUICampaign = async (input: UICampaignInput) =>
  (await client.post<{ base: import('../../../../mobile/frontend/src/types/dynamicUI').UIRuntime['base']; conflicts: { id: string; name: string; priority: number }[] }>('/ui/campaigns/preview', input)).data;

export const uiError = (error: unknown) => {
  const response = (error as { response?: { status?: number; data?: { error?: { code?: string; message?: string; details?: { message: string }[] } } } })?.response;
  if (['UI_CAMPAIGN_OVERLAP', 'UI_CAMPAIGN_DUPLICATE', 'UI_ASSET_IN_USE'].includes(response?.data?.error?.code || '')) return response!.data!.error!.message || 'Conflict';
  if (response?.status === 409) return 'Another administrator changed this draft or release. Your edits are retained. Reload before retrying.';
  return response?.data?.error?.details?.map((item) => item.message).join('; ') || response?.data?.error?.message || (error instanceof Error ? error.message : 'Request failed. Try again.');
};
