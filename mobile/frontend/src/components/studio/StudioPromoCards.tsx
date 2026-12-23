import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLiveMotion } from '../HomeMotion';
import { UIUploadedImage } from '../UIVisualAssets';
import { UILottie } from '../UILottie';
import type { UILocale } from '../../types/dynamicUI';
import type { StudioAction, StudioPromoCard } from '../../types/uiStudio';
import { StudioSceneCanvas } from './StudioSceneCanvas';

function copy(v: { en: string; hi?: string } | undefined, locale: UILocale) {
  return v?.[locale] || v?.en || '';
}

const PromoCardItem: React.FC<{
  card: StudioPromoCard;
  locale: UILocale;
  active: boolean;
  onAction?: (action: StudioAction) => void;
}> = ({ card, locale, active, onAction }) => {
  const live = useLiveMotion() && active;
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!live || !card.continuousAnimation) {
      scale.setValue(1);
      return;
    }
    if (card.continuousAnimation === 'pulse' || card.continuousAnimation === 'breathe') {
      const loop = Animated.loop(Animated.sequence([
        Animated.timing(scale, { toValue: 1.03, duration: 900, useNativeDriver: true, isInteraction: false }),
        Animated.timing(scale, { toValue: 1, duration: 900, useNativeDriver: true, isInteraction: false }),
      ]));
      loop.start();
      return () => loop.stop();
    }
  }, [live, card.continuousAnimation, scale]);

  const width = card.width ?? 124;
  const height = card.height ?? 116;
  const fg = card.textColor ?? '#FFFFFF';
  const radius = card.borderRadius ?? 16;

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copy(card.title, locale)}
        onPressIn={() => live && card.pressAnimation !== 'none' && Animated.spring(scale, { toValue: 0.94, useNativeDriver: true, isInteraction: false }).start()}
        onPressOut={() => live && card.pressAnimation !== 'none' && Animated.spring(scale, { toValue: 1, useNativeDriver: true, isInteraction: false }).start()}
        onPress={() => card.action && onAction?.(card.action)}
        style={[
          styles.card,
          {
            width,
            height,
            borderRadius: radius,
            backgroundColor: card.backgroundColor || '#13735C',
            borderColor: card.borderColor || 'rgba(255,255,255,0.2)',
            borderWidth: card.borderWidth ?? 1,
          },
        ]}
      >
        {card.gradient && card.gradient.colors.length >= 2 && (
          <LinearGradient colors={card.gradient.colors as [string, string, ...string[]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        )}
        {card.imageAssetId && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <UIUploadedImage assetId={card.imageAssetId} height={height} fit={card.imageFit || 'cover'} alt={copy(card.title, locale)} />
          </View>
        )}
        {card.scene && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <StudioSceneCanvas scene={card.scene} width={width} locale={locale} active={active} />
          </View>
        )}
        {card.cutoutAssetId && (
          <View pointerEvents="none" style={styles.cutout}>
            <UIUploadedImage assetId={card.cutoutAssetId} height={54} fit="contain" alt={copy(card.title, locale)} />
          </View>
        )}
        {card.lottieAssetId && (
          <View pointerEvents="none" style={styles.cutout}>
            <UILottie
              enabled={live}
              locale={locale}
              style={{ width: 54, height: 54 }}
              block={{ id: card.id, type: 'lottie', props: { assetId: card.lottieAssetId, fallback: card.title, speed: card.lottieSpeed ?? 1, loop: true, loopCount: card.lottieLoopCount ?? 3, height: 54 } }}
            />
          </View>
        )}
        <View style={styles.content}>
          {card.discountBadge ? (
            <View style={styles.badge}>
              <Text numberOfLines={1} style={styles.badgeText}>{copy(card.discountBadge, locale)}</Text>
            </View>
          ) : null}
          <Text numberOfLines={2} style={[styles.title, { color: fg }]}>{copy(card.title, locale)}</Text>
          {card.subtitle ? <Text numberOfLines={1} style={[styles.subtitle, { color: fg }]}>{copy(card.subtitle, locale)}</Text> : null}
          <View style={styles.footer}>
            {card.price ? (
              <View style={styles.priceRow}>
                <Text style={[styles.price, { color: fg }]}>{card.price}</Text>
                {card.originalPrice ? <Text style={[styles.origPrice, { color: fg }]}>{card.originalPrice}</Text> : null}
              </View>
            ) : <View />}
            <View style={styles.cta}>
              {card.ctaLabel ? <Text style={styles.ctaLabel}>{copy(card.ctaLabel, locale)}</Text> : null}
              <MaterialCommunityIcons name="arrow-top-right" size={12} color="#0F172A" />
            </View>
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
};

export const StudioPromoCards: React.FC<{
  cards: StudioPromoCard[];
  layout?: 'horizontal' | 'carousel' | 'grid';
  autoPlay?: boolean;
  intervalMs?: number;
  showDots?: boolean;
  locale: UILocale;
  active?: boolean;
  onAction?: (action: StudioAction) => void;
}> = ({ cards, layout = 'horizontal', autoPlay = false, intervalMs = 4000, showDots = false, locale, active = true, onAction }) => {
  const scrollRef = useRef<ScrollView>(null);
  const [page, setPage] = useState(0);
  const visible = cards.filter(c => !c.hidden);

  useEffect(() => {
    if (!autoPlay || !active || visible.length < 2 || layout === 'grid') return;
    const timer = setInterval(() => {
      setPage(prev => {
        const next = (prev + 1) % visible.length;
        scrollRef.current?.scrollTo({ x: next * ((visible[0]?.width ?? 124) + 10), animated: true });
        return next;
      });
    }, Math.max(1800, intervalMs));
    return () => clearInterval(timer);
  }, [autoPlay, active, intervalMs, layout, visible.length, visible]);

  if (!visible.length) return null;

  if (layout === 'grid') {
    return (
      <View style={styles.grid}>
        {visible.map(card => <PromoCardItem key={card.id} card={card} locale={locale} active={active} onAction={onAction} />)}
      </View>
    );
  }

  return (
    <View>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled={layout === 'carousel'}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        onMomentumScrollEnd={e => {
          const w = (visible[0]?.width ?? 124) + 10;
          setPage(Math.round(e.nativeEvent.contentOffset.x / w));
        }}
      >
        {visible.map(card => <PromoCardItem key={card.id} card={card} locale={locale} active={active} onAction={onAction} />)}
      </ScrollView>
      {showDots && visible.length > 1 && (
        <View style={styles.dots}>
          {visible.map((c, i) => (
            <View key={c.id} style={[styles.dot, { opacity: i === page ? 1 : 0.35, width: i === page ? 12 : 5 }]} />
          ))}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  row: { paddingHorizontal: 14, gap: 10, paddingBottom: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 14, gap: 10, paddingBottom: 6 },
  card: { overflow: 'hidden', position: 'relative' },
  content: { flex: 1, padding: 9, justifyContent: 'space-between' },
  badge: { alignSelf: 'flex-start', backgroundColor: '#FFD166', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  badgeText: { fontSize: 8.5, fontWeight: '900', color: '#0F172A' },
  title: { fontSize: 12, fontWeight: '800', lineHeight: 14.5 },
  subtitle: { fontSize: 9.5, opacity: 0.85 },
  footer: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 4 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  price: { fontSize: 12, fontWeight: '900' },
  origPrice: { fontSize: 9, textDecorationLine: 'line-through', opacity: 0.7 },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: '#FFFFFF', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 99 },
  ctaLabel: { fontSize: 8.5, fontWeight: '800', color: '#0F172A' },
  cutout: { position: 'absolute', right: 4, bottom: 24, width: 54, height: 54 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 4, marginTop: 2 },
  dot: { height: 4, borderRadius: 2, backgroundColor: '#FFFFFF' },
});
