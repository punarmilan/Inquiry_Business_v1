import React, { useMemo, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { UIUploadedImage } from '../UIVisualAssets';
import type { UILocale } from '../../types/dynamicUI';
import type { StudioAction, StudioScene } from '../../types/uiStudio';
import { StudioSceneLayer } from './StudioSceneLayer';

function gradientPoints(angle = 180) {
  const rad = ((angle - 90) * Math.PI) / 180;
  const dx = Math.cos(rad) * 0.5;
  const dy = Math.sin(rad) * 0.5;
  return { start: { x: 0.5 - dx, y: 0.5 - dy }, end: { x: 0.5 + dx, y: 0.5 + dy } };
}

/** Responsive layered scene renderer that scales normalized 0..100 coordinates smoothly across 320px–430px+ devices. */
export const StudioSceneCanvas: React.FC<{
  scene: StudioScene;
  width?: number;
  locale: UILocale;
  active?: boolean;
  onAction?: (action: StudioAction) => void;
  scrollY?: Animated.Value;
}> = ({ scene, width: propWidth, locale, active = true, onAction, scrollY }) => {
  const [measuredWidth, setMeasuredWidth] = useState(propWidth ?? 360);
  const width = propWidth ?? measuredWidth;
  const height = Math.round(scene.height * Math.min(1.15, Math.max(0.82, width / 390)));
  const orderedLayers = useMemo(() => [...scene.layers].sort((a, b) => a.order - b.order), [scene.layers]);
  const grad = scene.gradient && scene.gradient.colors.length >= 2 ? gradientPoints(scene.gradient.angle) : null;

  return (
    <View
      onLayout={propWidth ? undefined : e => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - measuredWidth) > 1) setMeasuredWidth(w);
      }}
      style={[
        styles.root,
        {
          height,
          borderRadius: scene.borderRadius ?? 0,
          backgroundColor: scene.backgroundColor || 'transparent',
          overflow: scene.overflow === 'visible' ? 'visible' : 'hidden',
        },
      ]}
    >
      {grad && (
        <LinearGradient colors={scene.gradient!.colors as [string, string, ...string[]]} start={grad.start} end={grad.end} style={StyleSheet.absoluteFill} />
      )}
      {scene.backgroundAssetId && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <UIUploadedImage assetId={scene.backgroundAssetId} height={height} fit={scene.backgroundFit === 'contain' ? 'contain' : 'cover'} alt="Scene background" />
        </View>
      )}
      {orderedLayers.map(layer => (
        <StudioSceneLayer
          key={layer.id}
          layer={layer}
          sceneWidth={width}
          sceneHeight={height}
          sceneDurationMs={scene.durationMs}
          locale={locale}
          active={active}
          onAction={onAction}
          scrollY={scrollY}
        />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  root: { width: '100%', position: 'relative' },
});
