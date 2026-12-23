import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLiveMotion } from '../HomeMotion';
import { UIUploadedImage } from '../UIVisualAssets';
import { UILottie } from '../UILottie';
import type { UILocale } from '../../types/dynamicUI';
import type { StudioAction, StudioBanner as StudioBannerData } from '../../types/uiStudio';
import { formatCountdown } from '../../utils/uiMotion';
import { StudioSceneCanvas } from './StudioSceneCanvas';

function copy(v: { en: string; hi?: string } | undefined, locale: UILocale) {
  return v?.[locale] || v?.en || '';
}

export const StudioBanner: React.FC<{
  banner: StudioBannerData;
  locale: UILocale;
  width: number;
  active?: boolean;
  onAction?: (action: StudioAction) => void;
}> = ({ banner, locale, width, active = true, onAction }) => {
  const live = useLiveMotion() && active;
  const [slideIdx, setSlideIdx] = useState(0);
  const [tick, setTick] = useState(() => Date.now());
  const slides = banner.slides ?? [];
  const isCarousel = banner.kind === 'carousel' && slides.length > 0;

  useEffect(() => {
    if (!live || !isCarousel || !banner.autoPlay || slides.length < 2) return;
    const timer = setInterval(() => setSlideIdx(i => (i + 1) % slides.length), Math.max(1500, banner.intervalMs ?? 4000));
    return () => clearInterval(timer);
  }, [live, isCarousel, banner.autoPlay, banner.intervalMs, slides.length]);

  useEffect(() => {
    if (!active || banner.kind !== 'countdown' || !banner.countdownEndsAt) return;
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active, banner.kind, banner.countdownEndsAt]);

  if (banner.hidden) return null;
  const mx = banner.marginX ?? 14;
  const my = banner.marginY ?? 8;
  const innerWidth = Math.max(200, width - mx * 2);
  const height = banner.height ?? 92;
  const radius = banner.borderRadius ?? 16;

  if (banner.kind === 'layered' && banner.scene) {
    return (
      <Pressable
        disabled={!banner.action || banner.action.type === 'none'}
        onPress={() => banner.action && onAction?.(banner.action)}
        style={{ marginHorizontal: mx, marginVertical: my, borderRadius: radius, overflow: 'hidden' }}
      >
        <StudioSceneCanvas scene={banner.scene} width={innerWidth} locale={locale} active={active} onAction={onAction} />
      </Pressable>
    );
  }

  const activeSlide = isCarousel ? slides[slideIdx % slides.length] : null;
  const gradColors = activeSlide?.gradient?.colors ?? banner.gradient?.colors;
  const bgColor = activeSlide?.backgroundColor ?? banner.backgroundColor ?? '#0F766E';
  const textColor = activeSlide?.textColor ?? banner.textColor ?? '#FFFFFF';
  const title = copy(activeSlide?.title ?? banner.title, locale);
  const subtitle = copy(activeSlide?.subtitle ?? banner.subtitle, locale);
  const cta = copy(activeSlide?.ctaLabel ?? banner.ctaLabel, locale);
  const coupon = activeSlide?.couponCode ?? banner.couponCode;
  const discount = copy(activeSlide?.discountLabel ?? banner.discountText, locale);
  const assetId = activeSlide?.assetId ?? banner.assetId;
  const lottieId = activeSlide?.lottieAssetId ?? banner.lottieAssetId;
  const action = activeSlide?.action ?? banner.action;
  const countdown = banner.kind === 'countdown' ? formatCountdown(banner.countdownEndsAt, tick) : null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title || banner.name}
      disabled={!action || action.type === 'none'}
      onPress={() => action && onAction?.(action)}
      style={({ pressed }) => [
        styles.container,
        { marginHorizontal: mx, marginVertical: my, minHeight: height, borderRadius: radius, backgroundColor: bgColor, opacity: pressed ? 0.88 : 1 },
      ]}
    >
      {gradColors && gradColors.length >= 2 && (
        <LinearGradient colors={gradColors as [string, string, ...string[]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      )}
      {assetId && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <UIUploadedImage assetId={assetId} height={height} fit="cover" alt={title || banner.name} />
        </View>
      )}
      {lottieId && (
        <View pointerEvents="none" style={styles.lottieRight}>
          <UILottie
            enabled={live}
            locale={locale}
            style={{ width: 84, height: height - 8 }}
            block={{ id: banner.id, type: 'lottie', props: { assetId: lottieId, fallback: { en: title || banner.name }, loop: true, loopCount: 3, height: Math.max(32, height - 8) } }}
          />
        </View>
      )}
      <View style={styles.body}>
        <View style={styles.copyCol}>
          {discount ? <Text style={[styles.badge, { color: bgColor, backgroundColor: '#FFD166' }]}>{discount}</Text> : null}
          {title ? <Text numberOfLines={1} style={[styles.title, { color: textColor }]}>{title}</Text> : null}
          {subtitle ? <Text numberOfLines={2} style={[styles.subtitle, { color: textColor }]}>{subtitle}</Text> : null}
          {countdown && (
            <View style={styles.countdownPill}>
              <MaterialCommunityIcons name="timer-outline" size={12} color="#0F172A" />
              <Text style={styles.countdownText}>
                {countdown.expired ? copy(banner.countdownExpiredText, locale) || 'Ended' : countdown.text}
              </Text>
            </View>
          )}
        </View>
        <View style={styles.rightCol}>
          {coupon ? (
            <View style={[styles.couponChip, { borderColor: textColor }]}>
              <Text style={[styles.couponLabel, { color: textColor }]}>CODE</Text>
              <Text style={[styles.couponCode, { color: textColor }]}>{coupon}</Text>
            </View>
          ) : null}
          {cta ? (
            <View style={styles.ctaBtn}>
              <Text style={styles.ctaText}>{cta}</Text>
              <MaterialCommunityIcons name="arrow-right" size={12} color="#0F172A" />
            </View>
          ) : null}
        </View>
      </View>
      {isCarousel && banner.showDots !== false && slides.length > 1 && (
        <View style={styles.dotsRow}>
          {slides.map((s, i) => (
            <View key={s.id} style={[styles.dot, { opacity: i === slideIdx % slides.length ? 1 : 0.4, width: i === slideIdx % slides.length ? 14 : 6 }]} />
          ))}
        </View>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  container: { overflow: 'hidden', justifyContent: 'center' },
  lottieRight: { position: 'absolute', right: 6, top: 4, bottom: 4, justifyContent: 'center' },
  body: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 10, gap: 10 },
  copyCol: { flex: 1, minWidth: 0, gap: 2 },
  rightCol: { alignItems: 'flex-end', gap: 6 },
  badge: { alignSelf: 'flex-start', fontSize: 9.5, fontWeight: '900', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99, overflow: 'hidden' },
  title: { fontSize: 15, fontWeight: '900', letterSpacing: -0.2 },
  subtitle: { fontSize: 11, opacity: 0.9 },
  couponChip: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, alignItems: 'center' },
  couponLabel: { fontSize: 7.5, fontWeight: '700', opacity: 0.8 },
  couponCode: { fontSize: 11, fontWeight: '900', letterSpacing: 0.8 },
  ctaBtn: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#FFFFFF', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99 },
  ctaText: { fontSize: 10.5, fontWeight: '800', color: '#0F172A' },
  countdownPill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: '#FFE066', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99, marginTop: 2 },
  countdownText: { fontSize: 10, fontWeight: '900', color: '#0F172A', fontVariant: ['tabular-nums'] },
  dotsRow: { flexDirection: 'row', justifyContent: 'center', gap: 5, paddingBottom: 6 },
  dot: { height: 5, borderRadius: 3, backgroundColor: '#FFFFFF' },
});
