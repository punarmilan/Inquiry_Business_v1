const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const repo = path.resolve(__dirname, '../..');
const backendRequire = createRequire(path.join(repo, 'website/backend/package.json'));
const mongoose = backendRequire('mongoose');
const env = backendRequire('./src/config/env');
const service = backendRequire('./src/services/uiConfigService');
const runtime = backendRequire('./src/services/uiRuntimeService');
const contract = backendRequire('./src/validators/ui.validator');
const AdminUser = backendRequire('./src/models/AdminUser');
const UIRevision = backendRequire('./src/models/UIRevision');
const UIAsset = backendRequire('./src/models/UIAsset');
const save = (name, value) => fs.writeFileSync(path.join(__dirname, name), JSON.stringify(value, null, 2) + '\n');

async function main() {
  await mongoose.connect(env.mongoUri);
  const source = await UIRevision.findById('6ad5caf52975ba000d0d2a40').lean();
  if (!source) throw new Error('The admin working draft is unavailable.');
  const actor = await AdminUser.findById(source.updatedBy).select('_id name role isActive').lean();
  if (!actor?.isActive || !['admin', 'super-admin'].includes(actor.role)) throw new Error('The draft owner is not an active administrator.');
  const diya = await UIAsset.findOne({ _id: '6ad5caef2975ba000d0d2a35', enabled: true, archived: false }).select('_id name').lean();
  if (!diya) throw new Error('The existing Diwali diya animation is unavailable.');
  const head = await runtime.readHead();
  const previousRelease = await runtime.loadRelease(head);
  const previousBase = previousRelease ? await runtime.loadBase(previousRelease) : contract.defaultBase();
  const theme = {
    schemaVersion: 1, kind: 'theme', key: 'global', modes: {
      light: { colors: { primary: '#C5620B', primaryBright: '#F5A623', primaryDark: '#8A3D05', accent: '#B24D08', background: '#FFF8ED', surface: '#FFFFFF', text: '#3F230E', textSecondary: '#75563D', border: '#E8D1B5', backdropStart: '#FFF1D6', backdropEnd: '#FFF8ED' } },
      dark: { colors: { primary: '#C5620B', primaryBright: '#F5A623', primaryDark: '#8A3D05', accent: '#B24D08', background: '#1D1210', surface: '#30201B', text: '#FFF3DF', textSecondary: '#D6B99D', border: '#674936', backdropStart: '#2E180F', backdropEnd: '#1D1210' } },
    },
  };
  const page = { schemaVersion: 1, rendererVersion: 3, kind: 'page', key: 'offersHome', slots: {
    beforeContent: [
      { id: 'diwali_welcome', type: 'heroBanner', props: { title: { en: 'Shubh Diwali!', hi: 'शुभ दीपावली!' }, subtitle: { en: 'Light up your celebrations with offers from nearby businesses.', hi: 'अपने आस-पास के व्यवसायों के ऑफ़र के साथ त्योहार की खुशियाँ बढ़ाएँ।' }, buttonLabel: { en: 'Explore festive offers', hi: 'त्योहार के ऑफ़र देखें' }, action: 'offers.openAll', colorToken: 'text', backgroundToken: 'surface' } },
      { id: 'diwali_diya', type: 'lottie', props: { assetId: String(diya._id), fallback: { en: 'Wishing you a bright and joyful Diwali', hi: 'आपकी दीपावली रोशनी और खुशियों से भरपूर हो' }, width: 160, height: 120, alignment: 'center', speed: 0.8, loop: true, loopCount: 2 } },
      { id: 'diwali_nearby_heading', type: 'text', props: { text: { en: 'Diwali picks near you', hi: 'आपके पास दीपावली के खास ऑफ़र' }, variant: 'heading', colorToken: 'text', backgroundToken: 'background' } },
      { id: 'diwali_nearby_offers', type: 'offerRail', props: { source: 'nearby', variant: 'compact', limit: 4 } },
      { id: 'diwali_spacing', type: 'spacer', props: { height: 12 } },
    ],
    afterContent: [
      { id: 'diwali_local_message', type: 'text', props: { text: { en: 'Celebrate local this Diwali. Discover the businesses that brighten your neighbourhood.', hi: 'इस दीपावली स्थानीय व्यवसायों के साथ खुशियाँ बाँटें। अपने पड़ोस की दुकानों और सेवाओं को जानें।' }, variant: 'body', colorToken: 'textSecondary', backgroundToken: 'surface' } },
      { id: 'diwali_business_action', type: 'actionLink', props: { label: { en: 'Bring your business to the celebration', hi: 'अपने व्यवसाय को भी इस उत्सव से जोड़ें' }, action: 'business.openCenter' } },
    ],
  } };
  contract.validateConfig(theme);
  contract.validateConfig(page);
  const candidate = structuredClone(previousBase);
  candidate.theme = theme;
  candidate.pages.offersHome = page;
  contract.checkBase(candidate);
  await backendRequire('./src/services/uiAssetService').resolveAssets(candidate);
  save('theme.json', theme);
  save('offers-home.json', page);
  save('previous-published-state.json', { head, base: previousBase });
  const receipt = { published: false, environment: 'local admin / connected mobile development app', actor: { id: String(actor._id), name: actor.name }, previousGeneration: head.generation, previousReleaseId: head.releaseId, assetId: String(diya._id), themeDraftId: null, pageDraftId: null, publications: [] };
  save('publication.json', receipt);
  const themeDraft = await service.createDraft({ config: theme }, actor._id);
  const pageDraft = await service.createDraft({ config: page }, actor._id);
  receipt.themeDraftId = String(themeDraft._id);
  receipt.pageDraftId = String(pageDraft._id);
  save('publication.json', receipt);
  for (const draft of [themeDraft, pageDraft]) {
    const validation = await service.validateDraft(draft._id, draft.draftVersion);
    const result = await service.publish(draft._id, { expectedDraftVersion: draft.draftVersion, expectedGeneration: validation.generation, reason: 'Publish Diwali theme and Offers layout for the requested live Dynamic UI demo' }, actor._id);
    receipt.publications.push({ kind: draft.kind, releaseId: result.releaseId, generation: result.generation });
    save('publication.json', receipt);
  }
  const response = await fetch('http://127.0.0.1:5000/ui/runtime?rendererVersion=3&campaignVersion=1&locale=en', { signal: AbortSignal.timeout(5000) });
  const live = await response.json();
  const final = receipt.publications.at(-1);
  if (!response.ok || !live.enabled || live.useNativeFallback || live.releaseId !== final.releaseId || live.generation !== final.generation
    || live.base.theme.modes.light.colors.primary !== theme.modes.light.colors.primary
    || JSON.stringify(live.base.pages.offersHome) !== JSON.stringify(page) || !live.assets[diya._id]) throw new Error('Public app runtime did not match the published Diwali design.');
  const assetResponse = await fetch(`http://127.0.0.1:5000/ui/assets/${diya._id}?rendererVersion=3&campaignVersion=1`, { signal: AbortSignal.timeout(5000) });
  if (!assetResponse.ok) throw new Error('The published diya animation is not publicly readable.');
  receipt.published = true;
  receipt.generation = live.generation;
  receipt.releaseId = live.releaseId;
  receipt.verifiedAt = new Date().toISOString();
  receipt.publicRuntime = 'http://localhost:5000/ui/runtime?rendererVersion=3&campaignVersion=1&locale=en';
  save('publication.json', receipt);
  console.log(JSON.stringify({ published: true, generation: live.generation, releaseId: live.releaseId, theme: 'Diwali saffron / warm cream', page: 'offersHome', blocks: page.slots.beforeContent.length + page.slots.afterContent.length, animation: diya.name, adminLinks: ['http://localhost:5173/ui/themes', 'http://localhost:5173/ui/pages/offersHome'] }));
}
main().catch((error) => { console.error(JSON.stringify({ published: false, error: error.message, code: error.code, details: error.details })); process.exitCode = 1; }).finally(() => mongoose.disconnect());
