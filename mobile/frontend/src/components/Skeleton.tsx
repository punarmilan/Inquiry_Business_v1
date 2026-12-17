import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  View,
  type DimensionValue,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { getThemeMode, subscribeToThemeMode, type ThemeMode } from '../theme';

export type SkeletonProps = {
  width?: DimensionValue;
  height?: DimensionValue;
  borderRadius?: number;
  circle?: boolean;
  style?: StyleProp<ViewStyle>;
};

const SHIMMER_DURATION_MS = 1250;

/**
 * Single animated placeholder bar with a smooth native-driver gradient sweep.
 * Adapts automatically to light/dark theme modes and respects Reduced Motion.
 */
export const Skeleton: React.FC<SkeletonProps> = ({
  width = '100%',
  height = 14,
  borderRadius = 8,
  circle = false,
  style,
}) => {
  const [mode, setMode] = useState<ThemeMode>(() => getThemeMode());
  const isDark = mode === 'dark';
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const unsubscribe = subscribeToThemeMode((next) => setMode(next));
    return () => { unsubscribe(); };
  }, []);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => { if (active) setReduceMotion(enabled); })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      progress.stopAnimation();
      progress.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: SHIMMER_DURATION_MS,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
        isInteraction: false,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [progress, reduceMotion]);

  const onLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    if (next > 0 && next !== measuredWidth) setMeasuredWidth(next);
  };

  const resolvedRadius = circle && typeof height === 'number' ? height / 2 : borderRadius;
  const resolvedWidth = circle && typeof height === 'number' ? height : width;
  const baseColor = isDark ? '#182427' : '#E6EBEE';
  const sheenColors: [string, string, string] = isDark
    ? ['rgba(24,36,39,0)', 'rgba(180,210,215,0.16)', 'rgba(24,36,39,0)']
    : ['rgba(255,255,255,0)', 'rgba(255,255,255,0.72)', 'rgba(255,255,255,0)'];

  const travel = measuredWidth > 0 ? measuredWidth : 180;
  const bandWidth = Math.max(80, Math.round(travel * 0.72));
  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-bandWidth, travel + bandWidth * 0.25],
  });

  return (
    <View
      onLayout={onLayout}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.base,
        {
          width: resolvedWidth,
          height,
          borderRadius: resolvedRadius,
          backgroundColor: baseColor,
        },
        style,
      ]}
    >
      {!reduceMotion ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.sheenWrap,
            {
              width: bandWidth,
              transform: [{ translateX }],
            },
          ]}
        >
          <LinearGradient
            colors={sheenColors}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      ) : null}
    </View>
  );
};

export const SkeletonGroup: React.FC<{
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  label?: string;
}> = ({ children, style, label = 'Loading content' }) => (
  <View
    accessibilityRole="progressbar"
    accessibilityLabel={label}
    style={style}
  >
    {children}
  </View>
);

const styles = StyleSheet.create({
  base: {
    overflow: 'hidden',
    position: 'relative',
  },
  sheenWrap: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
  },
});
