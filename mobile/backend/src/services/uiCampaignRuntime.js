const UICampaign = require('../models/UICampaign');
const { checkBase, validateConfig } = require('../validators/ui.validator');

const status = (row, now = Date.now()) => !row.enabled || row.state === 'disabled' ? 'disabled'
  : row.paused ? 'paused'
    : row.state === 'draft' ? 'draft' : now >= +new Date(row.endsAt) ? 'expired' : now < +new Date(row.startsAt) ? 'scheduled' : 'active';
const rank = (a, b) => b.priority - a.priority || +new Date(b.startsAt) - +new Date(a.startsAt)
  || (a.identifier < b.identifier ? -1 : a.identifier > b.identifier ? 1 : 0);
const compareVersions = (a, b) => {
  const pa = String(a || '0').split('.').map(Number);
  const pb = String(b || '0').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
};
const eligible = (row, cityId, platform, appVersion) => {
  if (row.cityIds?.length && (!cityId || !row.cityIds.some((id) => String(id).toLowerCase() === String(cityId).toLowerCase()))) return false;
  if (row.platforms?.length && platform && !row.platforms.includes(platform)) return false;
  if (row.minAppVersion && appVersion && compareVersions(appVersion, row.minAppVersion) < 0) return false;
  return true;
};
const resolve = (rows, cityId, now, platform, appVersion) => {
  const candidates = rows.filter((row) => row.enabled && !row.paused && row.state === 'scheduled' && eligible(row, cityId, platform, appVersion));
  const winner = candidates.filter((row) => status(row, now) === 'active').sort(rank)[0] || null;
  const boundaries = candidates.flatMap((row) => [+new Date(row.startsAt), +new Date(row.endsAt)]).filter((at) => at > now);
  return { winner, nextTransitionAt: boundaries.length ? new Date(Math.min(...boundaries)).toISOString() : null };
};
const readSchedule = async (now) => {
  const rows = await require('../services/cacheService').catalogs.remember(
    'uicampaigns',
    {},
    () => UICampaign.find({ enabled: true, state: 'scheduled' }).select('-audit -createdBy -updatedBy').lean(),
    3600000
  );
  return rows.filter((row) => new Date(row.endsAt).getTime() > now);
};
const applyAnimation = (input, campaign) => {
  if (!campaign.animationAssetId && !campaign.homePage) return input;
  const base = JSON.parse(JSON.stringify(input));
  if (campaign.homePage) {
    const home = validateConfig(campaign.homePage);
    if (home.kind !== 'page' || home.key !== 'offersHome') throw new Error('Invalid campaign home page');
    base.pages.offersHome = home;
  }
  if (!campaign.animationAssetId) return checkBase(base);
  const page = base.pages.offersHome;
  for (const slot of ['beforeContent', 'afterContent']) page.slots[slot] = page.slots[slot].filter((block) => block.type !== 'lottie');
  let id = 'campaign-animation';
  const ids = new Set([...page.slots.beforeContent, ...page.slots.afterContent].map((block) => block.id));
  while (ids.has(id)) id += '-1';
  page.slots.beforeContent.push({ id, type: 'lottie', props: { assetId: String(campaign.animationAssetId), fallback: { en: campaign.name }, loop: false, width: 160, height: 160 } });
  page.rendererVersion = Math.max(page.rendererVersion, 2);
  validateConfig(page);
  return checkBase(base);
};
module.exports = { status, rank, eligible, resolve, readSchedule, applyAnimation };
