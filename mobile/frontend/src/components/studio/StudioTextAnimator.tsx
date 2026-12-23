import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Text, View, type TextStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useLiveMotion } from '../HomeMotion';
import type { StudioAnimationSpec } from '../../types/uiStudio';
import { splitGraphemes } from '../../utils/uiMotion';

type Props = {
  text: string;
  rotatingTexts?: string[];
  countFrom?: number;
  countTo?: number;
  countPrefix?: string;
  countSuffix?: string;
  animation?: StudioAnimationSpec;
  style: TextStyle;
  active?: boolean;
  numberOfLines?: number;
};

/** Native-driver text animator supporting all 21 Experience Studio text animations. */
const StudioTextAnimatorInner: React.FC<Props> = ({
  text, rotatingTexts, countFrom = 0, countTo = 100, countPrefix = '', countSuffix = '',
  animation, style, active = true, numberOfLines,
}) => {
  const live = useLiveMotion() && active && !animation?.paused;
  const animName = animation?.name;
  const duration = animation?.durationMs ?? 1200;
  const delay = animation?.delayMs ?? 0;
  const [revealCount, setRevealCount] = useState(() => (live ? 0 : 999));
  const [rotateIdx, setRotateIdx] = useState(0);
  const [countVal, setCountVal] = useState(countTo);
  const progress = useRef(new Animated.Value(live ? 0 : 1)).current;
  const completedKeyRef = useRef('');

  const chars = useMemo(() => splitGraphemes(text), [text]);
  const words = useMemo(() => text.split(/\s+/).filter(Boolean), [text]);
  const oneShotKey = `${animName ?? ''}:${text}:${countFrom}:${countTo}:${duration}:${animation?.infinite ? 1 : 0}:${animation?.loopCount ?? 1}`;

  useEffect(() => {
    if (!animName) {
      setRevealCount(999);
      setCountVal(countTo);
      progress.setValue(1);
      return;
    }

    if (!live) {
      if (completedKeyRef.current !== oneShotKey) {
        setRevealCount(999);
        setCountVal(countTo);
        progress.setValue(1);
      }
      return;
    }

    const isTextLoop = Boolean(animation?.infinite) || ['charBounce', 'charWave', 'glow', 'shimmer', 'sparkle', 'gradientMove'].includes(animName);
    if (!isTextLoop && animName !== 'rotatingWords' && completedKeyRef.current === oneShotKey) {
      return;
    }

    if (animName === 'typewriter' || animName === 'letterByLetter' || animName === 'staggered') {
      setRevealCount(0);
      const rawStepMs = duration / Math.max(1, chars.length);
      const stepMs = Math.max(50, Math.floor(rawStepMs));
      const charsPerTick = Math.max(1, Math.round(stepMs / Math.max(1, rawStepMs)));
      let current = 0;
      let timer: ReturnType<typeof setInterval> | undefined;
      const start = setTimeout(() => {
        timer = setInterval(() => {
          current = Math.min(chars.length, current + charsPerTick);
          setRevealCount(current);
          if (current >= chars.length) {
            completedKeyRef.current = oneShotKey;
            if (timer) clearInterval(timer);
          }
        }, stepMs);
      }, delay);
      return () => { clearTimeout(start); if (timer) clearInterval(timer); };
    }

    if (animName === 'wordByWord') {
      setRevealCount(0);
      const stepMs = Math.max(90, Math.floor(duration / Math.max(1, words.length)));
      let current = 0;
      let timer: ReturnType<typeof setInterval> | undefined;
      const start = setTimeout(() => {
        timer = setInterval(() => {
          current += 1;
          setRevealCount(current);
          if (current >= words.length) {
            completedKeyRef.current = oneShotKey;
            if (timer) clearInterval(timer);
          }
        }, stepMs);
      }, delay);
      return () => { clearTimeout(start); if (timer) clearInterval(timer); };
    }

    if (animName === 'countUp') {
      const steps = Math.max(1, Math.min(24, Math.floor(duration / 45)));
      let step = 0;
      setCountVal(countFrom);
      let timer: ReturnType<typeof setInterval> | undefined;
      const start = setTimeout(() => {
        timer = setInterval(() => {
          step += 1;
          const t = 1 - (1 - step / steps) ** 3;
          setCountVal(Math.round(countFrom + (countTo - countFrom) * t));
          if (step >= steps) {
            completedKeyRef.current = oneShotKey;
            if (timer) clearInterval(timer);
          }
        }, Math.max(45, Math.floor(duration / steps)));
      }, delay);
      return () => { clearTimeout(start); if (timer) clearInterval(timer); };
    }

    if (animName === 'rotatingWords' && rotatingTexts?.length) {
      const timer = setInterval(() => setRotateIdx(i => (i + 1) % rotatingTexts.length), Math.max(800, duration));
      return () => clearInterval(timer);
    }

    progress.setValue(0);
    const run = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay: isTextLoop ? 0 : delay,
      easing: animation?.easing === 'bounce' ? Easing.bounce : animation?.easing === 'linear' ? Easing.linear : Easing.inOut(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    });
    const controller = isTextLoop
      ? Animated.loop(Animated.sequence([run, Animated.timing(progress, { toValue: 0, duration, easing: Easing.inOut(Easing.cubic), useNativeDriver: true, isInteraction: false })]), {
          iterations: animation?.infinite || animation?.loopCount === 0 ? -1 : Math.max(1, animation?.loopCount ?? 1),
        })
      : run;
    controller.start(({ finished }) => {
      if (!isTextLoop && finished) completedKeyRef.current = oneShotKey;
    });
    return () => controller.stop();
  }, [live, animName, oneShotKey, duration, delay, chars.length, words.length, countFrom, countTo, rotatingTexts?.length, animation?.infinite, animation?.loopCount, animation?.easing, progress]);

  if (animName === 'countUp') {
    return <Text numberOfLines={numberOfLines} style={style}>{`${countPrefix}${countVal.toLocaleString('en-IN')}${countSuffix}`}</Text>;
  }

  if (animName === 'rotatingWords' && rotatingTexts?.length) {
    return <Text numberOfLines={numberOfLines} style={style}>{rotatingTexts[rotateIdx % rotatingTexts.length]}</Text>;
  }

  if (live && (animName === 'typewriter' || animName === 'letterByLetter' || animName === 'staggered')) {
    return (
      <Text numberOfLines={numberOfLines} style={style}>
        {chars.slice(0, revealCount).join('')}
        {animName === 'typewriter' && revealCount < chars.length ? '|' : ''}
      </Text>
    );
  }

  if (live && animName === 'wordByWord') {
    return <Text numberOfLines={numberOfLines} style={style}>{words.slice(0, revealCount).join(' ')}</Text>;
  }

  const transformStyle: any[] = [];
  let opacity: any = 1;
  if (live && animName) {
    switch (animName) {
      case 'fadeIn': opacity = progress; break;
      case 'fadeOut': opacity = progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }); break;
      case 'slideUp':
        opacity = progress;
        transformStyle.push({ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [animation?.distance ?? 18, 0] }) });
        break;
      case 'slideDown':
        opacity = progress;
        transformStyle.push({ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-(animation?.distance ?? 18), 0] }) });
        break;
      case 'slideLeft':
        opacity = progress;
        transformStyle.push({ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [animation?.distance ?? 24, 0] }) });
        break;
      case 'slideRight':
        opacity = progress;
        transformStyle.push({ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-(animation?.distance ?? 24), 0] }) });
        break;
      case 'scaleIn':
        opacity = progress;
        transformStyle.push({ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1] }) });
        break;
      case 'scaleOut':
        opacity = progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0.2] });
        transformStyle.push({ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] }) });
        break;
      case 'charBounce':
        transformStyle.push({ translateY: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -6, 0] }) });
        break;
      case 'charWave':
        transformStyle.push(
          { translateY: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [-3, 3, -3] }) },
          { rotate: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-2deg', '2deg', '-2deg'] }) },
        );
        break;
      case 'glow':
      case 'sparkle':
        opacity = progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.78, 1, 0.78] });
        transformStyle.push({ scale: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.04, 1] }) });
        break;
      case 'textReveal':
        opacity = progress;
        transformStyle.push({ scaleY: progress.interpolate({ inputRange: [0, 1], outputRange: [0.1, 1] }) });
        break;
      default: break;
    }
  }

  return (
    <Animated.View style={{ opacity, transform: transformStyle, overflow: animName === 'shimmer' || animName === 'gradientMove' ? 'hidden' : 'visible' }}>
      <Text numberOfLines={numberOfLines} style={style}>{text}</Text>
      {live && (animName === 'shimmer' || animName === 'gradientMove') && (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            width: 56,
            opacity: 0.45,
            transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-60, 260] }) }, { skewX: '-18deg' }],
          }}
        >
          <LinearGradient colors={['transparent', '#FFFFFF', 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1 }} />
        </Animated.View>
      )}
    </Animated.View>
  );
};

export const StudioTextAnimator = React.memo(StudioTextAnimatorInner);
