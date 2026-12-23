import { sequenceTimeline } from '../../utils/studioSequence';
import React, { useMemo, useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useLiveMotion } from '../HomeMotion';
import { UIUploadedImage } from '../UIVisualAssets';
import type { StudioImageSequence as StudioImageSequenceData } from '../../types/uiStudio';

/** Renders custom multi-frame image sequences (slideshow or frame-by-frame) with
 * reverse, ping-pong, per-frame duration, FPS, speed, and transition modes.
 */
export const StudioImageSequence: React.FC<{
  sequence: StudioImageSequenceData;
  height: number;
  fit?: 'contain' | 'cover';
  alt: string;
  active?: boolean;
}> = ({ sequence, height, fit = 'contain', alt, active = true }) => {
  const live = useLiveMotion() && active && sequence.autoPlay !== false;
  const frames = sequence.frames;
  const timeline = useMemo(() => sequenceTimeline(sequence), [sequence]);
  const [step, setStep] = useState(0);
  const index = timeline.steps[step]?.index ?? timeline.end;
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => { setStep(0); }, [timeline]);
  useEffect(() => {
    if (!live || frames.length < 2 || !timeline.steps[step]) return;
    const timer = setTimeout(() => {
      const next = step + 1;
      if (next === timeline.steps.length && sequence.loop === false && !sequence.pingPong) return;
      if (sequence.transition && sequence.transition !== 'instant') {
        fade.setValue(0.15);
        Animated.timing(fade, {
          toValue: 1,
          duration: Math.min(600, sequence.transitionMs ?? 240),
          useNativeDriver: true,
          isInteraction: false,
        }).start();
      }
      setStep(sequence.loop === false ? next : next % timeline.steps.length);
    }, timeline.steps[step].duration);
    return () => clearTimeout(timer);
  }, [live, step, frames.length, timeline, sequence.loop, sequence.pingPong, sequence.transition, sequence.transitionMs, fade]);

  if (!frames.length) return null;
  const current = frames[Math.min(index, frames.length - 1)] ?? frames[0];
  const transitionStyle = sequence.transition === 'zoom'
    ? { opacity: fade, transform: [{ scale: fade.interpolate({ inputRange: [0.15, 1], outputRange: [1.08, 1] }) }] }
    : sequence.transition === 'slide'
      ? { opacity: fade, transform: [{ translateX: fade.interpolate({ inputRange: [0.15, 1], outputRange: [28, 0] }) }] }
      : { opacity: sequence.transition === 'crossfade' ? fade : 1 };

  return (
    <View style={[styles.wrap, { height, backgroundColor: sequence.transparentBg ? 'transparent' : undefined }]}>
      <Animated.View style={[StyleSheet.absoluteFill, transitionStyle]}>
        <UIUploadedImage assetId={current.assetId} height={height} fit={fit} alt={current.label || alt} />
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { width: '100%', overflow: 'hidden', position: 'relative' },
});
