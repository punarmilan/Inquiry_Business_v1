import React, { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import type { ServiceCategory } from '../../types/hyperlocal';
import { optimizeCloudinaryUrl } from '../../utils/mediaUrl';
import { createThemedStyles } from '../../theme';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

type FloatingTileSpec = {
  label: string;
  tag: string;
  price: string;
  icon: IconName;
  bg: string;
  fg: string;
  tilt: string;
  offsetX?: number;
};

const LEFT_FALLBACK_TILES: FloatingTileSpec[] = [
  { label: 'AC Repair', tag: 'FROM', price: '₹499', icon: 'air-conditioner', bg: '#FFEDD5', fg: '#EA580C', tilt: '-9deg', offsetX: 0 },
  { label: 'Cleaning', tag: 'FROM', price: '₹299', icon: 'spray-bottle', bg: '#DBEAFE', fg: '#2563EB', tilt: '7deg', offsetX: 12 },
  { label: 'Salon', tag: 'FROM', price: '₹399', icon: 'face-woman-shimmer-outline', bg: '#FCE7F3', fg: '#DB2777', tilt: '-6deg', offsetX: 2 },
];

const RIGHT_FALLBACK_TILES: FloatingTileSpec[] = [
  { label: 'Plumbing', tag: 'FROM', price: '₹349', icon: 'water-pump', bg: '#E0F2FE', fg: '#0284C7', tilt: '8deg', offsetX: -4 },
  { label: 'Carpentry', tag: 'FROM', price: '₹449', icon: 'hammer-wrench', bg: '#FEF3C7', fg: '#B45309', tilt: '-7deg', offsetX: 6 },
  { label: 'Beauty', tag: 'FROM', price: '₹299', icon: 'lipstick', bg: '#F3E8FF', fg: '#7C3AED', tilt: '6deg', offsetX: -6 },
];

type Slide = {
  badgeTop: string;
  badgeMain: string;
  badgeBottom: string;
  title: string;
  connector: string;
  highlight: string;
  cta: string;
  action: 'services' | 'offers' | 'post' | 'events';
};

const SLIDES: Slide[] = [
  {
    badgeTop: 'VERIFIED',
    badgeMain: 'LOCAL',
    badgeBottom: 'EXPERTS',
    title: 'BUDGET BUYS',
    connector: 'Starts At',
    highlight: '₹299',
    cta: 'BOOK NOW',
    action: 'services',
  },
  {
    badgeTop: 'LIMITED',
    badgeMain: 'CITY',
    badgeBottom: 'OFFERS',
    title: 'SUPER DEALS',
    connector: 'Up To',
    highlight: '50% OFF',
    cta: 'SHOP NOW',
    action: 'offers',
  },
  {
    badgeTop: 'GROW',
    badgeMain: 'YOUR',
    badgeBottom: 'SHOP',
    title: 'REACH MORE',
    connector: 'Post Live',
    highlight: 'IN 1 MIN',
    cta: 'POST NOW',
    action: 'post',
  },
];

const FloatingMiniCard: React.FC<{
  tile: FloatingTileSpec;
  imageUrl?: string;
}> = ({ tile, imageUrl }) => (
  <View
    style={[
      styles.floatCardOuter,
      { transform: [{ rotate: tile.tilt }, { translateX: tile.offsetX ?? 0 }] },
    ]}
  >
    <View style={[styles.floatCardThumb, { backgroundColor: tile.bg }]}>
      {imageUrl ? (
        <Image source={{ uri: imageUrl }} style={styles.floatImg} resizeMode="cover" />
      ) : (
        <MaterialCommunityIcons name={tile.icon} size={24} color={tile.fg} />
      )}
    </View>
    <View style={styles.floatPricePill}>
      <Text style={styles.floatTagText} numberOfLines={1}>{tile.tag}</Text>
      <Text style={styles.floatPriceText} numberOfLines={1}>{tile.price}</Text>
    </View>
  </View>
);

export const HomeStitchHero: React.FC<{
  serviceCategories?: ServiceCategory[];
  bannerTitle?: string;
  bannerSubtitle?: string;
  bannerButton?: string;
  onOffers: () => void;
  onServices: () => void;
  onPost: () => void;
  onEvents: () => void;
}> = ({ serviceCategories = [], bannerTitle, bannerButton, onOffers, onServices, onPost, onEvents }) => {
  const { themeMode } = useApp();
  const isDark = themeMode === 'dark';
  const [slideIdx, setSlideIdx] = useState(0);
  const slide = SLIDES[slideIdx % SLIDES.length];

  const trigger = (action: Slide['action']) => {
    if (action === 'services') onServices();
    else if (action === 'post') onPost();
    else if (action === 'events') onEvents();
    else onOffers();
  };

  const leftTiles = LEFT_FALLBACK_TILES.map((fb, idx) => {
    const cat = serviceCategories[idx];
    return {
      tile: {
        ...fb,
        label: cat?.name || fb.label,
        price: cat?.basePrice ? `₹${Math.floor(cat.basePrice)}` : fb.price,
      },
      imageUrl: cat?.imageUrl ? optimizeCloudinaryUrl(cat.imageUrl, { width: 180 }) : undefined,
      key: cat?._id || `l-${idx}`,
    };
  });

  const rightTiles = RIGHT_FALLBACK_TILES.map((fb, idx) => {
    const cat = serviceCategories[idx + 3];
    return {
      tile: {
        ...fb,
        label: cat?.name || fb.label,
        price: cat?.basePrice ? `₹${Math.floor(cat.basePrice)}` : fb.price,
      },
      imageUrl: cat?.imageUrl ? optimizeCloudinaryUrl(cat.imageUrl, { width: 180 }) : undefined,
      key: cat?._id || `r-${idx}`,
    };
  });

  const heroColors: [string, string, string, string] = isDark
    ? ['#3B0764', '#581C87', '#6B21A8', '#4C1D95']
    : ['#C084FC', '#F3E8FF', '#FDF4FF', '#C084FC'];

  return (
    <View style={styles.wrap}>
      {/* Glossy Purple Coupon Bar */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${bannerTitle || 'Flat ₹500 Off'} ${bannerButton || 'EXPERT20'}`}
        onPress={onOffers}
        style={({ pressed }) => [styles.couponWrap, pressed && styles.pressed]}
      >
        <LinearGradient
          colors={['#6D28D9', '#A855F7', '#C026D3', '#7E22CE']}
          start={{ x: 0, y: 0.2 }}
          end={{ x: 1, y: 0.8 }}
          style={styles.couponBar}
        >
          {/* Top glossy shine */}
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(255,255,255,0.42)', 'rgba(255,255,255,0.0)']}
            style={styles.couponGloss}
          />
          {/* Subtle decorative bokeh sparkles */}
          <View pointerEvents="none" style={[styles.sparkle, { left: 14, top: 8, width: 6, height: 6, opacity: 0.5 }]} />
          <View pointerEvents="none" style={[styles.sparkle, { left: '44%', bottom: 7, width: 5, height: 5, opacity: 0.45 }]} />
          <View pointerEvents="none" style={[styles.sparkle, { right: 98, top: 7, width: 4, height: 4, opacity: 0.65 }]} />

          <Text style={styles.couponTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
            {bannerTitle ? bannerTitle.toUpperCase() : 'STARTS AT ₹299'}
          </Text>

          <View style={styles.couponDivider} />

          <View style={styles.couponRight}>
            <Text style={styles.couponEyebrow}>USE CODE</Text>
            <View style={styles.couponCodeOuter}>
              <View style={styles.couponCodePill}>
                <Text style={styles.couponCodeText} numberOfLines={1}>
                  {bannerButton ? bannerButton.toUpperCase().slice(0, 12) : 'EXPERT20'}
                </Text>
              </View>
            </View>
          </View>
        </LinearGradient>
      </Pressable>

      {/* Glossy Lavender Festive Centerpiece */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${slide.title} ${slide.connector} ${slide.highlight} ${slide.cta}`}
        onPress={() => trigger(slide.action)}
        style={({ pressed }) => [styles.heroOuter, pressed && styles.pressed]}
      >
        <LinearGradient
          colors={heroColors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.heroBorderFrame}
        >
          <LinearGradient
            colors={
              isDark
                ? ['#2E1065', '#4C1D95', '#3B0764']
                : ['#D8B4FE', '#F8EEFF', '#E9D5FF', '#C4B5FD']
            }
            locations={isDark ? undefined : [0, 0.42, 0.72, 1]}
            start={{ x: 0.05, y: 0 }}
            end={{ x: 0.95, y: 1 }}
            style={styles.heroCard}
          >
            {/* Soft dreamlike bokeh orbs */}
            <View
              pointerEvents="none"
              style={[
                styles.bokehCenter,
                { backgroundColor: isDark ? 'rgba(216,180,254,0.14)' : 'rgba(255,255,255,0.68)' },
              ]}
            />
            <View pointerEvents="none" style={[styles.sparkle, { left: 108, top: 24, width: 7, height: 7, opacity: 0.75 }]} />
            <View pointerEvents="none" style={[styles.sparkle, { right: 98, top: 34, width: 6, height: 6, opacity: 0.65 }]} />
            <View pointerEvents="none" style={[styles.sparkle, { left: 118, bottom: 30, width: 5, height: 5, opacity: 0.7 }]} />
            <View pointerEvents="none" style={[styles.sparkle, { right: 112, bottom: 26, width: 8, height: 8, opacity: 0.5 }]} />

            {/* Left tilted floating cluster */}
            <View style={styles.floatColLeft}>
              {leftTiles.map(({ key, tile, imageUrl }) => (
                <FloatingMiniCard key={key} tile={tile} imageUrl={imageUrl} />
              ))}
            </View>

            {/* Center stacked hero copy */}
            <View style={styles.heroCenter}>
              <LinearGradient
                colors={['#6D28D9', '#A21CAF', '#EC4899']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.emblemBadge}
              >
                <Text style={styles.emblemTop}>{slide.badgeTop}</Text>
                <Text style={styles.emblemMain}>{slide.badgeMain}</Text>
                <Text style={styles.emblemBottom}>{slide.badgeBottom}</Text>
              </LinearGradient>

              <Text
                style={[styles.heroHeadline, isDark && styles.heroHeadlineDark]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {slide.title}
              </Text>

              <Text style={[styles.heroConnector, isDark && styles.heroConnectorDark]} numberOfLines={1}>
                {slide.connector}
              </Text>

              <Text
                style={[styles.heroHighlight, isDark && styles.heroHighlightDark]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.72}
              >
                {slide.highlight}
              </Text>

              <View style={styles.heroCta}>
                <Text style={styles.heroCtaText}>{slide.cta}</Text>
                <View style={styles.heroCtaArrowCircle}>
                  <MaterialCommunityIcons name="arrow-right" size={12} color="#FFFFFF" />
                </View>
              </View>
            </View>

            {/* Right tilted floating cluster */}
            <View style={styles.floatColRight}>
              {rightTiles.map(({ key, tile, imageUrl }) => (
                <FloatingMiniCard key={key} tile={tile} imageUrl={imageUrl} />
              ))}
            </View>
          </LinearGradient>
        </LinearGradient>
      </Pressable>

      {/* Pagination dots */}
      <View style={styles.dotsRow}>
        {SLIDES.map((s, idx) => {
          const active = idx === slideIdx;
          return (
            <Pressable
              key={s.badgeMain}
              accessibilityRole="button"
              accessibilityLabel={`Show highlight ${idx + 1}`}
              hitSlop={6}
              onPress={() => setSlideIdx(idx)}
              style={[styles.dot, active && styles.dotActive]}
            />
          );
        })}
      </View>
    </View>
  );
};

const styles = createThemedStyles((c) => ({
  wrap: {
    paddingHorizontal: 14,
    paddingTop: 6,
    gap: 8,
  },
  pressed: {
    opacity: 0.92,
  },
  couponWrap: {
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.55)',
    elevation: 4,
    shadowColor: '#7E22CE',
    shadowOpacity: 0.28,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  couponBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    minHeight: 50,
    gap: 10,
    position: 'relative',
  },
  couponGloss: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: '52%',
  },
  sparkle: {
    position: 'absolute',
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
  },
  couponTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '900',
    letterSpacing: -0.6,
    textShadowColor: 'rgba(59, 7, 100, 0.55)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 3,
  },
  couponDivider: {
    width: 1.5,
    height: 28,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.6)',
  },
  couponRight: {
    alignItems: 'center',
    gap: 2,
  },
  couponEyebrow: {
    color: '#FDF4FF',
    fontSize: 8.5,
    lineHeight: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  couponCodeOuter: {
    borderRadius: 8,
    padding: 1.5,
    backgroundColor: 'rgba(244, 114, 182, 0.9)',
  },
  couponCodePill: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6.5,
    paddingHorizontal: 11,
    paddingVertical: 2.5,
  },
  couponCodeText: {
    color: '#2E1065',
    fontSize: 11.5,
    lineHeight: 14,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  heroOuter: {
    borderRadius: 20,
    elevation: 4,
    shadowColor: '#7E22CE',
    shadowOpacity: 0.24,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  heroBorderFrame: {
    borderRadius: 20,
    padding: 2,
  },
  heroCard: {
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 10,
    minHeight: 188,
    overflow: 'hidden',
    position: 'relative',
  },
  bokehCenter: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    alignSelf: 'center',
    left: '50%',
    marginLeft: -95,
    top: -4,
  },
  floatColLeft: {
    width: 82,
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 6,
    zIndex: 2,
  },
  floatColRight: {
    width: 82,
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 6,
    zIndex: 2,
  },
  floatCardOuter: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  floatCardThumb: {
    width: 50,
    height: 48,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: '#581C87',
    shadowOpacity: 0.18,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  floatImg: {
    width: '100%',
    height: '100%',
  },
  floatPricePill: {
    marginLeft: -12,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: 8,
    paddingHorizontal: 5.5,
    paddingVertical: 2.5,
    borderWidth: 1,
    borderColor: '#F3E8FF',
    shadowColor: '#7E22CE',
    shadowOpacity: 0.18,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 4,
    alignItems: 'center',
  },
  floatTagText: {
    fontSize: 6.5,
    lineHeight: 8,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 0.2,
  },
  floatPriceText: {
    fontSize: 10.5,
    lineHeight: 12,
    fontWeight: '900',
    color: '#C026D3',
  },
  heroCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    gap: 1,
    zIndex: 3,
  },
  emblemBadge: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    marginBottom: 4,
    transform: [{ rotate: '-3deg' }],
    shadowColor: '#581C87',
    shadowOpacity: 0.28,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  emblemTop: {
    color: '#FEF08A',
    fontSize: 6.5,
    lineHeight: 8,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  emblemMain: {
    color: '#FFFFFF',
    fontSize: 10.5,
    lineHeight: 11.5,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  emblemBottom: {
    color: '#FBCFE8',
    fontSize: 7,
    lineHeight: 8.5,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  heroHeadline: {
    color: '#581C87',
    fontSize: 18,
    lineHeight: 20,
    fontWeight: '900',
    letterSpacing: -0.4,
    textAlign: 'center',
    textShadowColor: '#FFFFFF',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
  heroHeadlineDark: {
    color: '#FFFFFF',
    textShadowColor: 'rgba(15, 23, 42, 0.45)',
  },
  heroConnector: {
    color: '#4C1D95',
    fontSize: 11.5,
    lineHeight: 14,
    fontWeight: '700',
    fontStyle: 'italic',
  },
  heroConnectorDark: {
    color: '#F5D0FE',
  },
  heroHighlight: {
    color: '#6B21A8',
    fontSize: 32,
    lineHeight: 35,
    fontWeight: '900',
    letterSpacing: -1,
    textAlign: 'center',
    textShadowColor: '#FFFFFF',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 4,
  },
  heroHighlightDark: {
    color: '#FDE68A',
    textShadowColor: 'rgba(15, 23, 42, 0.5)',
  },
  heroCta: {
    marginTop: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingLeft: 12,
    paddingRight: 4,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: '#E9D5FF',
    shadowColor: '#581C87',
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  heroCtaText: {
    color: '#3B0764',
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  heroCtaArrowCircle: {
    width: 19,
    height: 19,
    borderRadius: 10,
    backgroundColor: '#4C1D95',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 1,
    paddingBottom: 2,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: c.border,
  },
  dotActive: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#5B21B6',
  },
}));
