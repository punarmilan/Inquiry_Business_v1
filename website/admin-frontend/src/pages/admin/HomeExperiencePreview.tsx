import { useEffect, useRef, useState } from 'react';
import type { AnimationItem } from 'lottie-web';
import { campaigns, marketLights } from '../../../../../mobile/frontend/src/screens/offers/campaignAnimation';
import { ArrowUpRight, MagnifyingGlass, MapPin, Sparkle } from '@phosphor-icons/react';
import { UIAnimationPreview } from '@/components/hyperlocal/UIAnimationPreview';
import { UIImagePreview } from '@/components/hyperlocal/UIVisualAssets';
import type { FeedTab, HomeFeed, UIHomeCard, UIPage } from '../../../../../mobile/frontend/src/types/dynamicUI';
import { homeCopy, defaultHomeCards } from '../../../../../mobile/frontend/src/utils/uiHome';
import { homeSeason } from '../../../../../mobile/frontend/src/utils/homeSeason';

const shortcuts = {
  all: [['Explore deals', '🏷️'], ['Book a pro', '🧰'], ['Create post', '📣'], ['Saved offers', '💝']],
  popular: [['Saved offers', '💝'], ['Explore deals', '🏷️'], ['Book a pro', '🧰'], ['Refine results', '🎯']],
  offers: [['Explore deals', '🏷️'], ['My wallet', '👛'], ['Saved offers', '💝'], ['Refine results', '🎯']],
  nearby: [['Change area', '🗺️'], ['Refine results', '🎯'], ['Book a pro', '🧰'], ['Explore deals', '🏷️']],
};
const defaults = defaultHomeCards();

function HeadlineMotion({ season, effect }: { season: ReturnType<typeof homeSeason>; effect?: FeedTab['effect'] }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (effect === 'none') return;
    const animation = effect ?? ('effect' in season ? season.effect : 'lights');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let player: AnimationItem | undefined;
    let cancelled = false;
    const sync = () => {
      if (motion.matches || document.hidden) player?.pause();
      else player?.play();
    };
    void import('lottie-web/build/player/lottie_light').then(({ default: lottie }) => {
      if (cancelled || !host.current) return;
      player = lottie.loadAnimation({
        container: host.current, renderer: 'svg', loop: true, autoplay: false,
        animationData: marketLights(season.accent, animation === 'lights' ? undefined : animation),
      });
      sync();
    }).catch(() => player?.destroy());
    motion.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      cancelled = true;
      player?.destroy();
      motion.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [season, effect]);
  return <div aria-hidden="true" ref={host} className="pointer-events-none absolute inset-0 -z-10" />;
}

function FramePreview({ tab, title }: { tab: FeedTab; title: string }) {
  const frames = tab.frames ?? [];
  const [index, setIndex] = useState(0);
  const height = tab.bannerHeight ?? 110;
  useEffect(() => {
    if (frames.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => setIndex(i => (i + 1) % frames.length), tab.frameMs ?? 2500);
    return () => window.clearInterval(timer);
  }, [frames.length, tab.frameMs]);
  return <div className="relative my-1.5" style={{ height }}>
    {frames.map((id, i) => <div className="absolute inset-0" hidden={i !== index} key={id + i}>
      <UIImagePreview assetId={id} height={height} fit="contain" alt={title} />
    </div>)}
  </div>;
}

export function HomeExperiencePreview({ cards, tabs, feed, onSelect }: {
  cards: UIHomeCard[];
  tabs: UIPage['feedTabs'];
  feed: HomeFeed;
  onSelect: (key: HomeFeed) => void;
}) {
  const [locale, setLocale] = useState<'en' | 'hi'>('en');
  const trending = cards.find(card => card.props.placement === 'trending');
  const settings = tabs?.[feed];
  const season = homeSeason(settings?.color ?? trending?.style?.backgroundColor);
  const campaign = campaigns[feed];
  const headline = settings?.headline ?? (feed === 'all' ? trending?.props.badge : undefined);
  const title = homeCopy(headline, locale, locale === 'hi' ? campaign.hi : campaign.title);
  const [first, ...rest] = title.split(' ');
  const promos = cards.filter(card => {
    if (card.hidden || card.props.placement !== 'promo' || (card.props.feed ?? 'all') !== feed) return false;
    const original = defaults.find(item => item.id === card.id);
    return !original || card.props.media !== 'bundled' || original.props.bundled !== card.props.bundled
      || original.props.homeAction !== card.props.homeAction || homeCopy(original.props.title, locale) !== homeCopy(card.props.title, locale);
  });

  return <aside className="min-w-0 rounded-2xl border bg-card p-4 shadow-card xl:sticky xl:top-24">
    <div className="mb-4 flex items-center justify-between">
      <h2 className="text-sm font-semibold">Home preview</h2>
      <select aria-label="Preview language" className="rounded-lg border bg-background p-2 text-xs" value={locale}
        onChange={event => setLocale(event.target.value === 'hi' ? 'hi' : 'en')}>
        <option value="en">English</option><option value="hi">हिन्दी</option>
      </select>
    </div>
    <div className="mx-auto max-w-[340px] overflow-hidden rounded-[30px] border-[6px] border-slate-900 bg-white text-white shadow-lg">
      <div className="rounded-b-3xl pb-3" style={{ background: 'linear-gradient(' + season.base + ' 65%,' + season.end + ')' }}>
        <div style={{ background: season.sky }}>
          <div className="flex items-center gap-1 px-4 py-5 text-sm font-bold"><MapPin weight="fill" /> Pune</div>
          <div className="grid grid-cols-4 gap-0.5 px-1 text-center text-[10px]">
            {(['all', 'popular', 'offers', 'nearby'] as const).map(key => {
              const tab = tabs?.[key];
              const active = feed === key;
              const motion = active ? tab?.motion : undefined;
              return <button type="button" key={key} aria-pressed={active} onClick={() => onSelect(key)}
                className="min-w-0 rounded-t-xl border border-b-0 border-white/15 py-2 hover:bg-white/10"
                style={active ? { background: season.base, borderColor: season.accent } : {}}>
                <span key={motion} className={motion === 'bounce' ? 'block text-lg motion-safe:animate-bounce [animation-iteration-count:3]' :
                  motion === 'pulse' ? 'block text-lg motion-safe:animate-[studio-pulse_640ms_ease-in-out_3]' : 'block text-lg'}>
                  {tab?.iconImage ? <span className="mx-auto block w-8 overflow-hidden"><UIImagePreview assetId={tab.iconImage} height={27} fit="contain" alt={key} /></span> : tab?.icon || campaigns[key].art}
                </span>
                <span className="block truncate">{homeCopy(tab?.label, locale, key[0].toUpperCase() + key.slice(1))}</span>
              </button>;
            })}
          </div>
        </div>
        <div className="mx-3 my-3 flex items-center gap-2 rounded-xl bg-white p-3 text-xs text-slate-500">
          <MagnifyingGlass size={16} /> Search offers, services, events…
        </div>
        <div className="flex justify-around text-[10px] font-bold">
          <span className="border-b-2 px-4 pb-2" style={{ color: season.accent, borderColor: season.accent }}>All</span>
          <span>30%+ OFF</span><span>Under ₹299</span>
        </div>
        {settings?.frames?.length ? <FramePreview key={settings.frames.join()} tab={settings} title={title} /> :
        <div className="relative isolate flex items-center justify-center gap-2 px-3 py-4 text-center font-black">
          <HeadlineMotion season={season} effect={settings?.effect} />
          <Sparkle className="shrink-0" color={season.accent} weight="fill" />
          <span className="min-w-0 break-words" style={{ fontSize: Math.max(12, Math.min(24, 350 / title.length)) }}>
            {first} <span style={{ color: season.accent }}>{rest.join(' ')}</span>
          </span>
          <span className="text-xl">{feed === 'all' && 'art' in season ? season.art : campaign.art}</span>
        </div>}
        <div key={feed} className="flex gap-2 overflow-x-auto px-3 pb-2 [scrollbar-width:thin]">
          {promos.map(({ id, props }) => props.showCopy === false && props.assetId ?
            <div key={id} className="w-[98px] shrink-0 overflow-hidden rounded-xl" style={{ background: season.tile }}>
              {props.media === 'image' ? <UIImagePreview assetId={props.assetId} height={82} fit="contain" alt={props.title.en} /> :
                <UIAnimationPreview assetId={props.assetId} autoPlay controls={false} height={82} speed={props.speed} loop loopCount={props.loopCount ?? 3} />}
            </div> : <div key={id} className="flex w-24 shrink-0 flex-col justify-between rounded-xl border border-white/10 p-2" style={{ background: season.tile }}>
            <span className="line-clamp-2 break-words text-[10px] font-bold">{homeCopy(props.title, locale)}</span>
            <div className="flex items-end justify-between">
              <ArrowUpRight color={season.accent} />
              <div className="w-12 text-right">
                {props.assetId && props.media === 'lottie' ? <UIAnimationPreview assetId={props.assetId} autoPlay controls={false} height={40} speed={props.speed} loop loopCount={props.loopCount ?? 3} />
                  : props.assetId && props.media === 'image' ? <UIImagePreview assetId={props.assetId} height={40} fit="contain" alt={props.title.en} />
                  : <span className="text-xl">🎉</span>}
              </div>
            </div>
          </div>)}
          {shortcuts[feed].map(([label, icon]) => <div key={label} className="w-24 shrink-0 rounded-xl border border-white/10 p-2 text-[10px] font-bold" style={{ background: season.tile }}>
            {label}<div className="mt-3 flex items-end justify-between text-xl"><ArrowUpRight color={season.accent} />{icon}</div>
          </div>)}
        </div>
      </div>
      {(!cards.length || (trending && !trending.hidden)) && <div className="break-words px-4 py-5 text-sm font-bold text-slate-900">
        🔥 {homeCopy(trending?.props.title, locale, 'Trending Near You')}
      </div>}
    </div>
    <p className="mt-4 text-center text-xs text-muted-foreground">Select a tab above to edit it. Location and offers are samples.</p>
  </aside>;
}
