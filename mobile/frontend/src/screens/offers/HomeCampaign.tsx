import { homeSeason } from '../../utils/homeSeason';
import { UIUploadedImage } from '../../components/UIVisualAssets';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import LottieView from 'lottie-react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Reveal, useLiveMotion } from '../../components/HomeMotion';
import { UIHomeMedia } from '../../components/UIHomeMedia';
import { StudioSceneCanvas } from '../../components/studio/StudioSceneCanvas';
import { StudioPromoCards } from '../../components/studio/StudioPromoCards';
import type { Offer } from '../../types/hyperlocal';
import type { FeedTab, UIHomeCard, UILocale } from '../../types/dynamicUI';
import type { StudioAction, StudioTabStyleConfig } from '../../types/uiStudio';
import { defaultHomeCards, homeCopy } from '../../utils/uiHome';
import { campaigns, campaignAnimation, marketLights, type Feed } from './campaignAnimation';

const actions = {
  offers: ['Explore deals', 'ऑफ़र देखें', '🏷️'],
  services: ['Book a pro', 'एक्सपर्ट खोजें', '🧰'],
  post: ['Create post', 'पोस्ट बनाएँ', '📣'],
  saved: ['Saved offers', 'सेव किए ऑफ़र', '💝'],
  filter: ['Refine results', 'फ़िल्टर चुनें', '🎯'],
  city: ['Change area', 'इलाका बदलें', '🗺️'],
  wallet: ['My wallet', 'मेरा वॉलेट', '👛'],
} as const;
type Action = keyof typeof actions;
const order: Record<Feed, Action[]> = {
  all: ['offers', 'services', 'post', 'saved'],
  popular: ['saved', 'offers', 'services', 'filter'],
  offers: ['offers', 'wallet', 'saved', 'filter'],
  nearby: ['city', 'filter', 'services', 'offers'],
};
const defaults = defaultHomeCards();
type Tile = { id: string; label: string; art: string; run: () => void; media?: UIHomeCard };
type Props = {
  tab?: FeedTab;
  studioTab?: StudioTabStyleConfig;
  windowWidth?: number;
  effect?: FeedTab['effect']; seasonColor?: string; headline?: string; active?: boolean;
  feed: Feed; locale: UILocale; offers: Offer[]; cards: UIHomeCard[];
  onSelect: (key: Action) => void; onOffer: (id: string) => void; onCardPress: (card: UIHomeCard) => void;
  onStudioAction?: (action: StudioAction) => void;
};

function Headline({ feed, locale, headline, seasonColor, active, effect: choice }: Pick<Props, 'effect' | 'feed' | 'locale' | 'seasonColor' | 'headline' | 'active'>) {
  const live = useLiveMotion() && active;
  const season = homeSeason(seasonColor);
  const { accent } = season;
  const effect = choice ?? ('effect' in season ? season.effect : 'lights');
  const lights = useMemo(() => marketLights(accent, effect === 'lights' || effect === 'none' ? undefined : effect), [accent, effect]);
  const [failed, setFailed] = useState(false);
  const source = useMemo(() => campaignAnimation(feed, accent), [feed, accent]);
  const { title, hi, art } = campaigns[feed];
  const label = headline || (locale === 'hi' ? hi : title);
  return <View accessible accessibilityRole="header" accessibilityLabel={label} style={styles.heading}>
    {live && effect !== 'none' && !failed && <LottieView autoPlay loop source={lights} style={StyleSheet.absoluteFill} onAnimationFailure={() => setFailed(true)} />}
    <View style={{ width: headline ? '74%' : source.w * 2.3, flexShrink: 1 }}>
      {live && !headline && !failed && locale === 'en'
        ? <LottieView autoPlay loop={false} source={source} onAnimationFailure={() => setFailed(true)}
            style={{ width: '100%', aspectRatio: source.w / source.h }} />
        : <Text adjustsFontSizeToFit numberOfLines={1} style={styles.title}>{label.split(' ')[0]} <Text style={{ color: accent }}>{label.split(' ').slice(1).join(' ')}</Text></Text>}
    </View>
    <Text allowFontScaling={false} style={styles.art}>{feed === 'all' && 'art' in season ? season.art : art}</Text>
    <MaterialCommunityIcons name="creation" size={21} color={accent} style={{ marginTop: -21 }} />
  </View>;
}

function Artwork({ tab, label, active }: { tab: FeedTab; label: string; active: boolean }) {
  const frames = tab.frames ?? [];
  const height = tab.bannerHeight ?? 110;
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!active || frames.length < 2) return;
    const timer = setInterval(() => setIndex(i => (i + 1) % frames.length), tab.frameMs ?? 2500);
    return () => clearInterval(timer);
  }, [active, frames.length, tab.frameMs]);
  return <View accessible accessibilityRole="header" accessibilityLabel={label} style={{ height, marginVertical: 6 }}>
    {frames.map((id, i) => <View key={id + i} style={[StyleSheet.absoluteFill, { opacity: i === (active ? index : 0) ? 1 : 0 }]}>
      <UIUploadedImage assetId={id} height={height} fit="contain" alt={label} fallback={<Text style={styles.title}>{label}</Text>} />
    </View>)}
  </View>;
}

export function HomeCampaign({ feed, tab, studioTab, windowWidth = 360, effect, locale, seasonColor, headline, active = true, cards, offers, onSelect, onOffer, onCardPress, onStudioAction }: Props) {
  const live = useLiveMotion();
  const { tile: tileColor, base, accent } = homeSeason(seasonColor);
  const customPromos = studioTab?.promoCards?.filter(c => !c.hidden) ?? [];
  const tiles: Tile[] = [];
  if (!customPromos.length) {
    for (const card of cards) {
      if (card.hidden || (card.props.feed ?? 'all') !== feed) continue;
      const original = defaults.find(item => item.id === card.id);
      if (original && card.props.media === 'bundled' && original.props.bundled === card.props.bundled
        && original.props.homeAction === card.props.homeAction
        && homeCopy(original.props.title, locale) === homeCopy(card.props.title, locale)) continue;
      tiles.push({ id: card.id, label: homeCopy(card.props.title, locale), art: '🎉', media: card, run: () => onCardPress(card) });
    }
    for (const offer of offers.slice(0, 2)) {
      tiles.push({ id: offer._id, label: offer.title, art: campaigns[feed].art, run: () => onOffer(offer._id) });
    }
  }
  if (!studioTab?.hideDefaultShortcuts) {
    for (const key of order[feed]) {
      const [en, hi, art] = actions[key];
      tiles.push({ id: key, label: locale === 'hi' ? hi : en, art, run: () => onSelect(key) });
    }
  }
  return <View key={feed}>
    {studioTab?.scene && studioTab.scene.layers.length > 0 ? (
      <StudioSceneCanvas scene={studioTab.scene} width={windowWidth} locale={locale} active={live && active} onAction={onStudioAction} />
    ) : tab?.frames?.length ? <Artwork key={tab.frames.join()} tab={tab} active={live && active}
      label={headline || (locale === 'hi' ? campaigns[feed].hi : campaigns[feed].title)} /> :
    <Headline feed={feed} locale={locale} seasonColor={seasonColor} headline={headline} effect={effect} active={active} />}
    {customPromos.length > 0 && (
      <StudioPromoCards
        cards={customPromos}
        layout={studioTab?.promoLayout}
        autoPlay={studioTab?.promoAutoPlay}
        intervalMs={studioTab?.promoIntervalMs}
        showDots={studioTab?.promoShowDots}
        locale={locale}
        active={active}
        onAction={onStudioAction}
      />
    )}
    {tiles.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}
      keyboardShouldPersistTaps="handled">
      {tiles.map((tile, i) => <Reveal key={tile.id} delay={Math.min(i, 3) * 45}>
        <Pressable accessibilityRole="button" accessibilityLabel={tile.label} onPress={tile.run}
          style={({ pressed }) => pressed && { opacity: 0.75 }}>
          {tile.media?.props.showCopy === false && tile.media.props.assetId ?
            <View style={{ width: 98, height: 82, borderRadius: 13, overflow: 'hidden', backgroundColor: tileColor }}>
              <UIHomeMedia card={tile.media} active={active && live} style={StyleSheet.absoluteFill} />
            </View> :
          <LinearGradient colors={[tileColor, base]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.tile}>
            <View style={styles.halo} />
            <Text numberOfLines={2} style={styles.label}>{tile.label}</Text>
            <MaterialCommunityIcons name="arrow-top-right" size={15} color={accent} style={styles.arrow} />
            {tile.media && tile.media.props.media !== 'none'
              ? <UIHomeMedia card={tile.media} active={active && live} style={styles.media} />
              : <Text allowFontScaling={false} style={styles.emoji}>{tile.art}</Text>}
          </LinearGradient>}
        </Pressable>
      </Reveal>)}
    </ScrollView>}
  </View>;
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 67, gap: 4, paddingHorizontal: 14 },
  title: { fontSize: 32, fontWeight: '900', color: '#FFF', textAlign: 'center' },
  art: { fontSize: 35, transform: [{ rotate: '10deg' }] },
  row: { paddingHorizontal: 14, gap: 10, paddingBottom: 5 },
  tile: { width: 98, minHeight: 82, padding: 8, paddingBottom: 40, borderRadius: 13, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.24)' },
  label: { fontSize: 12, lineHeight: 14, fontWeight: '800', color: '#FFF', letterSpacing: -0.25 },
  halo: { position: 'absolute', bottom: -46, right: -22, width: 88, height: 88, borderRadius: 63, backgroundColor: 'rgba(255,255,255,0.13)' },
  emoji: { position: 'absolute', right: 8, bottom: 3, fontSize: 34, transform: [{ rotate: '-10deg' }] },
  media: { position: 'absolute', bottom: 5, right: 6, width: 58, height: 35, overflow: 'hidden', borderRadius: 12 },
  arrow: { position: 'absolute', left: 7, bottom: 7 },
});
