import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import LottieView from 'lottie-react-native';
import { useLiveMotion } from '../HomeMotion';
import type { StudioParticleConfig } from '../../types/uiStudio';
import { buildParticleLottie, getParticleMeta } from '../../utils/uiParticles';

/** High-performance background & particle renderer supporting all 19 studio effects.
 * Uses native-driver Animated gradients & LottieView vector layers with offscreen/reduced-motion pausing.
 */
const StudioParticlesInner: React.FC<{ config: StudioParticleConfig; active?: boolean }> = ({ config, active = true }) => {
  const live = useLiveMotion() && active && !config.paused;
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState({ width: 360, height: 150 });
  const meta = getParticleMeta(config.effect);
  const sweepX = useRef(new Animated.Value(0)).current;
  const lottieRef = useRef<LottieView>(null);
  const everLiveRef = useRef(false);
  if (live) everLiveRef.current = true;

  const handleLayout = (e: { nativeEvent: { layout: { width: number; height: number } } }) => {
    const nextW = Math.round(e.nativeEvent.layout.width || 360);
    const nextH = Math.round(e.nativeEvent.layout.height || 150);
    setSize(prev => (Math.abs(nextW - prev.width) > 8 || Math.abs(nextH - prev.height) > 8 ? { width: nextW, height: nextH } : prev));
  };

  useEffect(() => {
    setFailed(false);
  }, [config.effect, config.color, config.secondaryColor, config.count]);

  const lottieData = useMemo(
    () => buildParticleLottie(config, Math.max(120, Math.round(size.width)), Math.max(60, Math.round(size.height))),
    // Depend on primitive fields so parent re-renders with new config objects do not rebuild Lottie JSON.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [config.effect, config.color, config.secondaryColor, config.count, config.speed, config.opacity, config.size, config.direction, size.width, size.height],
  );

  useEffect(() => {
    if (!everLiveRef.current || failed || config.effect === 'animatedGradients' || config.effect === 'lightSweeps') return;
    if (live) lottieRef.current?.resume();
    else lottieRef.current?.pause();
  }, [live, failed, config.effect, lottieData]);

  useEffect(() => {
    if (!live || (config.effect !== 'animatedGradients' && config.effect !== 'lightSweeps')) {
      sweepX.stopAnimation();
      sweepX.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(sweepX, {
        toValue: 1,
        duration: Math.round(3200 / Math.max(0.2, config.speed ?? 1)),
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
        isInteraction: false,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [live, config.effect, config.speed, sweepX]);

  if (config.effect === 'animatedGradients') {
    return (
      <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
        <Animated.View style={[StyleSheet.absoluteFill, {
          opacity: live ? sweepX.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.35, 0.85, 0.35] }) : 0.45,
          transform: [{ scale: live ? sweepX.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.15, 1] }) : 1 }],
        }]}>
          <LinearGradient
            colors={[config.color || meta.defaultColor, config.secondaryColor || meta.defaultSecondary, config.color || meta.defaultColor]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      </View>
    );
  }

  if (config.effect === 'lightSweeps') {
    return (
      <View
        pointerEvents="none"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
        onLayout={handleLayout}
      >
        {live && (
          <Animated.View style={{
            position: 'absolute',
            top: -40,
            bottom: -40,
            width: 80,
            opacity: config.opacity ?? 0.38,
            transform: [
              { translateX: sweepX.interpolate({ inputRange: [0, 1], outputRange: [-100, size.width + 100] }) },
              { skewX: '-22deg' },
            ],
          }}>
            <LinearGradient
              colors={['transparent', config.color || '#FFFFFF', 'transparent']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        )}
      </View>
    );
  }

  // Render subtle static dots when reduced motion has never played or Lottie failed
  if (!everLiveRef.current || failed) {
    return (
      <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
        <View style={{ position: 'absolute', top: '20%', left: '16%', width: 6, height: 6, borderRadius: 3, backgroundColor: config.color || meta.defaultColor, opacity: 0.45 }} />
        <View style={{ position: 'absolute', top: '65%', right: '20%', width: 5, height: 5, borderRadius: 2.5, backgroundColor: config.secondaryColor || meta.defaultSecondary, opacity: 0.35 }} />
      </View>
    );
  }

  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { opacity: config.opacity ?? 0.9 }]}
      onLayout={handleLayout}
    >
      <LottieView
        ref={lottieRef}
        autoPlay={live}
        loop
        speed={config.speed ?? 1}
        source={lottieData as any}
        style={StyleSheet.absoluteFill}
        onAnimationFailure={() => setFailed(true)}
      />
    </View>
  );
};

export const StudioParticles = React.memo(StudioParticlesInner);
