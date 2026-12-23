import React, { useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, Pressable, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import LottieView from 'lottie-react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../theme';

export const Motion = React.createContext(false);

export function useMotionPreference() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let current = true;
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      current = false;
      setEnabled(!value);
    });
    AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (current) setEnabled(!value);
    }).catch(() => {});
    return () => { current = false; sub.remove(); };
  }, []);
  return enabled;
}

export function useLiveMotion() {
  const focused = useIsFocused();
  const enabled = useContext(Motion);
  const [state, setState] = useState(AppState.currentState);
  useEffect(() => {
    const sub = AppState.addEventListener('change', setState);
    return () => sub.remove();
  }, []);
  return focused && enabled && state === 'active';
}

const native = { useNativeDriver: true, isInteraction: false };
export function FeedIcon({ icon, motion, selected, children }: { children?: React.ReactNode; icon: string; motion?: 'none' | 'bounce' | 'pulse'; selected: boolean }) {
  const live = useLiveMotion();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    progress.setValue(0);
    if (!live || !selected || !motion || motion === 'none') return;
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(progress, { ...native, toValue: 1, duration: 320 }),
      Animated.timing(progress, { ...native, toValue: 0, duration: 320 }),
    ]), { iterations: 3 });
    animation.start();
    return () => animation.stop();
  }, [live, selected, motion, progress]);
  const transform = motion === 'bounce'
    ? [{ translateY: Animated.multiply(progress, -5) }]
    : [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] }) }];
  return <Animated.View style={{ transform }}>{children ?? <Text allowFontScaling={false} style={{ fontSize: 23 }}>{icon}</Text>}</Animated.View>;
}

const AnimatedPress = Animated.createAnimatedComponent(Pressable);

export function MotionTab({ selected, ...props }: React.ComponentProps<typeof Pressable> & { selected: boolean }) {
  const enabled = useContext(Motion);
  const scale = useRef(new Animated.Value(1)).current;
  const press = (toValue: number) => Animated.spring(scale, {
    ...native, toValue, speed: 26, bounciness: 7,
  }).start();
  useEffect(() => {
    scale.setValue(1);
    if (selected && enabled) {
      scale.setValue(0.92);
      press(1);
    }
    return () => scale.stopAnimation();
  }, [selected, enabled, scale]);
  return <AnimatedPress {...props} style={[typeof props.style === 'function' ? undefined : props.style, { transform: [{ scale }] }]}
    onPressIn={() => enabled && press(0.92)} onPressOut={() => enabled && press(1)} />;
}

export function Reveal({ children, delay = 0, change, style }: React.ComponentProps<typeof View> & { delay?: number; change?: string }) {
  const enabled = useContext(Motion);
  const focused = useIsFocused();
  const progress = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!enabled || !focused) { progress.setValue(1); return; }
    progress.setValue(0);
    const animation = Animated.timing(progress, { ...native, delay, duration: 290, easing: Easing.out(Easing.cubic), toValue: 1 });
    animation.start();
    return () => animation.stop();
  }, [enabled, focused, change, delay, progress]);
  return <Animated.View style={[style, { opacity: progress.interpolate({inputRange:[0,1], outputRange:[0.45,1]}),
    transform: [{translateY: progress.interpolate({ inputRange:[0,1], outputRange:[13,0] })}] }]}>
    {children}
  </Animated.View>;
}

export function FolderHighlight({ index, fill }: { index: number; fill: string }) {
  const enabled = useContext(Motion);
  const [width, setWidth] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  React.useLayoutEffect(() => {
    const toValue = index * width;
    if (!enabled) { x.setValue(toValue); return; }
    const move = Animated.timing(x, { ...native, toValue, duration: 210, easing: Easing.out(Easing.cubic) });
    move.start();
    return () => move.stop();
  }, [index, width, enabled, x]);
  return <Animated.View pointerEvents="none" onLayout={e => setWidth(e.nativeEvent.layout.width)}
    style={{position:'absolute', width:'25%', top:0, bottom:0, left:0, backgroundColor:fill,
      borderTopLeftRadius:15, borderTopRightRadius:15, transform:[{translateX:x}]}} />;
}

export function SearchHint({ labels, mode = 'slide', intervalMs = 3400, color }: {
  labels: string[]; mode?: 'slide' | 'fade' | 'typewriter' | 'static'; intervalMs?: number; color?: string;
}) {
  const live = useLiveMotion();
  const [index, setIndex] = useState(0);
  const [typed, setTyped] = useState('');
  const y = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const labelsKey = labels.join('\u0000');
  const labelsRef = useRef(labels);
  labelsRef.current = labels;
  useEffect(() => {
    y.setValue(0);
    opacity.setValue(1);
    const items = labelsRef.current;
    if (!live || items.length === 0 || mode === 'static') return;
    if (mode === 'typewriter') {
      let charIdx = 0;
      let pauseTimer: ReturnType<typeof setTimeout> | undefined;
      const target = items[index % items.length] || '';
      setTyped('');
      const typeTimer = setInterval(() => {
        charIdx += 1;
        setTyped(target.slice(0, charIdx));
        if (charIdx >= target.length) {
          clearInterval(typeTimer);
          pauseTimer = setTimeout(() => setIndex(i => (i + 1) % items.length), Math.max(1000, intervalMs - 1000));
        }
      }, 55);
      return () => { clearInterval(typeTimer); if (pauseTimer) clearTimeout(pauseTimer); };
    }
    if (items.length < 2) return;
    let running = true;
    const timer = setInterval(() => {
      if (mode === 'fade') {
        Animated.timing(opacity, { ...native, toValue: 0, duration: 200 }).start(({ finished }) => {
          if (!running || !finished) return;
          setIndex(i => (i + 1) % items.length);
          Animated.timing(opacity, { ...native, toValue: 1, duration: 260 }).start();
        });
      } else {
        Animated.timing(y, { ...native, toValue: -23, duration: 170 }).start(({ finished }) => {
          if (!running || !finished) return;
          setIndex(i => (i + 1) % items.length);
          y.setValue(23);
          Animated.timing(y, { ...native, toValue: 0, duration: 220 }).start();
        });
      }
    }, Math.max(1200, intervalMs));
    return () => { running = false; clearInterval(timer); y.stopAnimation(); opacity.stopAnimation(); };
  }, [live, labelsKey, index, mode, intervalMs, y, opacity]);
  const display = mode === 'typewriter' && live ? `${typed}|` : labels[live ? index % labels.length : 0];
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={{position:'absolute', left:0, right:0, height:22, overflow:'hidden'}}>
    <Animated.Text numberOfLines={1} style={{fontSize:13.5,lineHeight:22,color: color || theme.colors.textSecondary,opacity,transform:[{translateY:y}]}}>
      {display}
    </Animated.Text>
  </View>;
}

export function TrendingFlame() {
  const live = useLiveMotion();
  const [failed,setFailed] = useState(false);
  return live && !failed
    ? <LottieView source={require('../../assets/trending-flame.json')} autoPlay loop={false}
        onAnimationFailure={() => setFailed(true)} style={{width:24,height:24}} />
    : <MaterialCommunityIcons name="fire" size={18} color="#DC2626" />;
}
