import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import LottieView from 'lottie-react-native';
import { useLiveMotion } from '../HomeMotion';
import { UIUploadedImage, UINativeIcon } from '../UIVisualAssets';
import { loadUIAnimation } from '../../services/uiAnimations';
import { useUIConfig } from '../../hooks/useUIConfig';
import type { UILocale } from '../../types/dynamicUI';
import type { StudioAction, StudioAnimationSpec, StudioLayer } from '../../types/uiStudio';
import { buildMotionPathTables, evaluateKeyframes } from '../../utils/uiMotion';
import { StudioParticles } from './StudioParticles';
import { StudioShapeView, StudioSvgView } from './StudioSvgView';
import { StudioTextAnimator } from './StudioTextAnimator';
import { StudioImageSequence } from './StudioImageSequence';

function gradientPoints(angle = 135) {
  const rad = ((angle - 90) * Math.PI) / 180;
  const dx = Math.cos(rad) * 0.5;
  const dy = Math.sin(rad) * 0.5;
  return { start: { x: 0.5 - dx, y: 0.5 - dy }, end: { x: 0.5 + dx, y: 0.5 + dy } };
}

function getEasingFn(easing?: StudioAnimationSpec['easing']) {
  switch (easing) {
    case 'linear': return Easing.linear;
    case 'easeIn': return Easing.in(Easing.quad);
    case 'easeOut': return Easing.out(Easing.quad);
    case 'easeOutCubic': return Easing.out(Easing.cubic);
    case 'easeInOutCubic': return Easing.inOut(Easing.cubic);
    case 'bounce': return Easing.bounce;
    case 'elastic': return Easing.elastic(1.2);
    case 'easeInOut':
    default: return Easing.inOut(Easing.ease);
  }
}

const StudioSceneLayerInner: React.FC<{
  layer: StudioLayer;
  sceneWidth: number;
  sceneHeight: number;
  sceneDurationMs: number;
  locale: UILocale;
  active?: boolean;
  onAction?: (action: StudioAction) => void;
  scrollY?: Animated.Value;
}> = ({ layer, sceneWidth, sceneHeight, sceneDurationMs, locale, active = true, onAction, scrollY }) => {
  const live = useLiveMotion() && active;
  const { state } = useUIConfig();
  const [lottieJson, setLottieJson] = useState<any>(null);
  const [lottieFailed, setLottieFailed] = useState(false);
  const [lottieError, setLottieError] = useState('');
  const lottieRef = useRef<LottieView>(null);
  const loadedLottieRef = useRef('');
  const assetsRef = useRef(state.config.assets);
  assetsRef.current = state.config.assets;

  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;
  const sc = useRef(new Animated.Value(layer.scale ?? 1)).current;
  const rot = useRef(new Animated.Value(0)).current;
  const op = useRef(new Animated.Value(layer.style?.opacity ?? 1)).current;
  const pathProg = useRef(new Animated.Value(0)).current;
  const pressScale = useRef(new Animated.Value(1)).current;

  const animations = layer.animations ?? [];
  const textAnim = animations.find(a => a.kind === 'text' && !a.paused);
  const elementAnims = animations.filter(a => a.kind === 'element' && !a.paused);
  const elementAnimsKey = elementAnims.length ? JSON.stringify(elementAnims) : '';
  const elementAnimsRef = useRef(elementAnims);
  elementAnimsRef.current = elementAnims;
  const pathAnim = animations.find(a => a.kind === 'path' && !a.paused);
  const activePath = layer.motionPath ?? pathAnim?.path;
  const pathKey = activePath ? JSON.stringify(activePath) : '';
  const pathRef = useRef(activePath);
  pathRef.current = activePath;
  const pathAnimDuration = pathAnim?.durationMs;

  const pathTable = useMemo(() => (pathRef.current ? buildMotionPathTables(pathRef.current, 24) : null), [pathKey]);

  const lottieMeta = layer.type === 'lottie' && layer.assetId ? state.config.assets[layer.assetId] : undefined;
  const lottieIdentity = lottieMeta && lottieMeta.kind !== 'image' && lottieMeta.kind !== 'svg' ? `${lottieMeta.id}:${lottieMeta.sha256}` : '';

  // Load remote Lottie asset once and keep it cached across scroll pause/resume
  useEffect(() => {
    let mounted = true;
    if (!lottieIdentity || !layer.assetId || layer.type !== 'lottie') {
      loadedLottieRef.current = '';
      setLottieJson(null);
      setLottieFailed(false);
      setLottieError('');
      return;
    }
    if (loadedLottieRef.current === lottieIdentity || !live) return;
    const meta = assetsRef.current[layer.assetId];
    if (!meta || meta.kind === 'image' || meta.kind === 'svg') return;
    setLottieFailed(false);
    setLottieError('');
    void loadUIAnimation(meta).then(data => {
      if (mounted) {
        loadedLottieRef.current = lottieIdentity;
        if (__DEV__) console.log('[StudioSceneLayer] Lottie loaded:', layer.assetId, { w: data.w, h: data.h, layers: data.layers?.length, live });
        setLottieJson(data);
      }
    }).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (__DEV__) console.warn('[StudioSceneLayer] Lottie load failed:', layer.assetId, msg);
      if (mounted) { setLottieError(`JS: ${msg}`); setLottieFailed(true); }
    });
    return () => { mounted = false; };
  }, [layer.type, layer.assetId, lottieIdentity, live]);

  // Avoid racing initial async setAnimationFromJson with a premature resume().
  const lottiePausedRef = React.useRef(false);
  const handleLottieLoaded = React.useCallback(() => {
    if (__DEV__) console.log('[StudioSceneLayer] Lottie native loaded:', layer.assetId);
    if (live && !lottiePausedRef.current) {
      lottieRef.current?.play();
    }
  }, [layer.assetId, live]);
  const handleLottieFailure = React.useCallback((err: string) => {
    if (__DEV__) console.warn('[StudioSceneLayer] Lottie native failure:', layer.assetId, err);
    setLottieError(`Native: ${err}`);
    setLottieFailed(true);
  }, [layer.assetId]);

  useEffect(() => {
    lottiePausedRef.current = false;
  }, [lottieIdentity]);

  // Pause/resume mounted Lottie cleanly without destroying or re-parsing on scroll
  useEffect(() => {
    if (!lottieJson || lottieFailed) return;
    if (!live) {
      lottiePausedRef.current = true;
      lottieRef.current?.pause();
    } else if (lottiePausedRef.current) {
      lottiePausedRef.current = false;
      lottieRef.current?.resume();
    } else {
      const frame = requestAnimationFrame(() => {
        if (!lottiePausedRef.current) {
          lottieRef.current?.play();
        }
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [live, lottieJson, lottieFailed]);

  // Run native-driver animations (independent per layer, supporting multiple compatible animations!)
  useEffect(() => {
    tx.setValue(0);
    ty.setValue(0);
    sc.setValue(layer.scale ?? 1);
    rot.setValue(0);
    op.setValue(layer.style?.opacity ?? 1);
    pathProg.setValue(0);

    if (!live) return;
    const running: Animated.CompositeAnimation[] = [];
    const currentElementAnims = elementAnimsRef.current;
    const currentPath = pathRef.current;

    for (const anim of currentElementAnims) {
      if (anim.trigger === 'onPress' || anim.trigger === 'onLongPress' || anim.trigger === 'onScroll') continue;
      const duration = Math.max(150, Math.round(anim.durationMs / Math.max(0.1, anim.speed ?? 1)));
      const delay = anim.delayMs ?? 0;
      const dist = (anim.distance ?? 14) * (anim.intensity ?? 1);
      const angle = (anim.angle ?? 12) * (anim.intensity ?? 1);
      const scaleAmt = anim.scaleAmount ?? 0.14 * (anim.intensity ?? 1);
      const easing = getEasingFn(anim.easing);
      const baseScale = layer.scale ?? 1;
      const loopOpts = { iterations: anim.infinite || anim.loopCount === 0 ? -1 : Math.max(1, anim.loopCount ?? 1) };
      const native = { useNativeDriver: true, isInteraction: false };

      let composite: Animated.CompositeAnimation | null = null;
      switch (anim.name) {
        case 'float':
          composite = Animated.loop(Animated.sequence([
            Animated.timing(ty, { toValue: -dist * 0.55, duration: duration / 2, easing, ...native }),
            Animated.timing(ty, { toValue: dist * 0.55, duration: duration / 2, easing, ...native }),
          ]), loopOpts);
          break;
        case 'bounce':
        case 'jump':
          composite = Animated.loop(Animated.sequence([
            Animated.timing(ty, { toValue: -dist * 0.9, duration: duration / 2, easing: Easing.out(Easing.quad), ...native }),
            Animated.timing(ty, { toValue: 0, duration: duration / 2, easing: Easing.bounce, ...native }),
          ]), loopOpts);
          break;
        case 'pulse':
        case 'breathe':
          composite = Animated.loop(Animated.sequence([
            Animated.timing(sc, { toValue: baseScale * (1 + scaleAmt), duration: duration / 2, easing, ...native }),
            Animated.timing(sc, { toValue: baseScale, duration: duration / 2, easing, ...native }),
          ]), loopOpts);
          break;
        case 'swing':
        case 'rotate':
        case 'wiggle':
          composite = Animated.loop(Animated.sequence([
            Animated.timing(rot, { toValue: angle, duration: duration / 2, easing, ...native }),
            Animated.timing(rot, { toValue: -angle, duration: duration / 2, easing, ...native }),
          ]), loopOpts);
          break;
        case 'spin':
          composite = Animated.loop(
            Animated.timing(rot, { toValue: 360, duration, easing: Easing.linear, ...native }),
            loopOpts,
          );
          break;
        case 'shake':
          composite = Animated.loop(Animated.sequence([
            Animated.timing(tx, { toValue: -dist * 0.45, duration: duration / 4, ...native }),
            Animated.timing(tx, { toValue: dist * 0.45, duration: duration / 2, ...native }),
            Animated.timing(tx, { toValue: 0, duration: duration / 4, ...native }),
          ]), loopOpts);
          break;
        case 'wave':
          composite = Animated.loop(Animated.parallel([
            Animated.sequence([
              Animated.timing(ty, { toValue: -dist * 0.4, duration: duration / 2, easing, ...native }),
              Animated.timing(ty, { toValue: dist * 0.4, duration: duration / 2, easing, ...native }),
            ]),
            Animated.sequence([
              Animated.timing(rot, { toValue: angle * 0.5, duration: duration / 2, easing, ...native }),
              Animated.timing(rot, { toValue: -angle * 0.5, duration: duration / 2, easing, ...native }),
            ]),
          ]), loopOpts);
          break;
        case 'slideUp':
          ty.setValue(dist * 1.4); op.setValue(0);
          composite = Animated.parallel([
            Animated.timing(ty, { toValue: 0, duration, delay, easing, ...native }),
            Animated.timing(op, { toValue: layer.style?.opacity ?? 1, duration, delay, easing, ...native }),
          ]);
          break;
        case 'slideDown':
          ty.setValue(-dist * 1.4); op.setValue(0);
          composite = Animated.parallel([
            Animated.timing(ty, { toValue: 0, duration, delay, easing, ...native }),
            Animated.timing(op, { toValue: layer.style?.opacity ?? 1, duration, delay, easing, ...native }),
          ]);
          break;
        case 'slideLeft':
          tx.setValue(dist * 1.4); op.setValue(0);
          composite = Animated.parallel([
            Animated.timing(tx, { toValue: 0, duration, delay, easing, ...native }),
            Animated.timing(op, { toValue: layer.style?.opacity ?? 1, duration, delay, easing, ...native }),
          ]);
          break;
        case 'slideRight':
          tx.setValue(-dist * 1.4); op.setValue(0);
          composite = Animated.parallel([
            Animated.timing(tx, { toValue: 0, duration, delay, easing, ...native }),
            Animated.timing(op, { toValue: layer.style?.opacity ?? 1, duration, delay, easing, ...native }),
          ]);
          break;
        case 'pop':
        case 'zoomIn':
        case 'elastic':
          sc.setValue(baseScale * 0.45); op.setValue(0);
          composite = Animated.parallel([
            Animated.timing(sc, { toValue: baseScale, duration, delay, easing: anim.name === 'elastic' ? Easing.elastic(1.4) : easing, ...native }),
            Animated.timing(op, { toValue: layer.style?.opacity ?? 1, duration: Math.min(duration, 400), delay, ...native }),
          ]);
          break;
        case 'drop':
          ty.setValue(-dist * 2.2); op.setValue(0);
          composite = Animated.parallel([
            Animated.timing(ty, { toValue: 0, duration, delay, easing: Easing.bounce, ...native }),
            Animated.timing(op, { toValue: layer.style?.opacity ?? 1, duration: 250, delay, ...native }),
          ]);
          break;
        case 'fadeIn':
          op.setValue(0);
          composite = Animated.timing(op, { toValue: layer.style?.opacity ?? 1, duration, delay, easing, ...native });
          break;
        case 'fadeOut':
          composite = Animated.timing(op, { toValue: 0, duration, delay, easing, ...native });
          break;
        case 'shine':
          composite = Animated.loop(Animated.sequence([
            Animated.timing(op, { toValue: 0.72, duration: duration / 2, easing, ...native }),
            Animated.timing(op, { toValue: layer.style?.opacity ?? 1, duration: duration / 2, easing, ...native }),
          ]), loopOpts);
          break;
        default:
          break;
      }

      if (composite) {
        if (delay > 0 && (anim.infinite || ['float', 'bounce', 'pulse', 'breathe', 'swing', 'rotate', 'wiggle', 'spin', 'wave', 'shake', 'shine'].includes(anim.name))) {
          const timer = setTimeout(() => composite?.start(), delay);
          running.push({ stop: () => { clearTimeout(timer); composite?.stop(); }, start: () => {}, reset: () => {} });
        } else {
          composite.start();
          running.push(composite);
        }
      }
    }

    if (currentPath && pathTable) {
      const duration = Math.max(400, Math.round((pathAnimDuration ?? sceneDurationMs) / Math.max(0.1, currentPath.speed ?? 1)));
      const seq = currentPath.autoReverse
        ? Animated.sequence([
            Animated.timing(pathProg, { toValue: 1, duration, easing: Easing.inOut(Easing.ease), useNativeDriver: true, isInteraction: false }),
            Animated.timing(pathProg, { toValue: 0, duration, easing: Easing.inOut(Easing.ease), useNativeDriver: true, isInteraction: false }),
          ])
        : Animated.timing(pathProg, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true, isInteraction: false });
      const pathAnimCtrl = currentPath.loop ? Animated.loop(seq) : seq;
      pathAnimCtrl.start();
      running.push(pathAnimCtrl);
    }

    // Apply keyframe track endpoint summary if no conflicting continuous element animation
    if (layer.keyframes?.length) {
      const kfOpacity = evaluateKeyframes(layer.keyframes, 'opacity', sceneDurationMs, layer.style?.opacity ?? 1);
      if (typeof kfOpacity === 'number' && !currentElementAnims.some(a => a.name === 'fadeIn' || a.name === 'fadeOut')) {
        op.setValue(kfOpacity);
      }
    }

    return () => {
      running.forEach(a => a.stop());
      tx.stopAnimation(); ty.stopAnimation(); sc.stopAnimation(); rot.stopAnimation(); op.stopAnimation(); pathProg.stopAnimation();
    };
  }, [live, layer.id, layer.scale, layer.style?.opacity, layer.keyframes?.length, sceneDurationMs, elementAnimsKey, pathKey, pathAnimDuration, pathTable]);

  // Honor reduced motion & responsive width visibility
  if (layer.hidden) return null;
  if (layer.visibility?.hideWhenReducedMotion && !live) return null;
  if (layer.visibility?.minWidth && sceneWidth < layer.visibility.minWidth) return null;
  if (layer.visibility?.maxWidth && sceneWidth > layer.visibility.maxWidth) return null;

  const left = (layer.x / 100) * sceneWidth;
  const top = (layer.y / 100) * sceneHeight;
  const width = (layer.width / 100) * sceneWidth;
  const height = (layer.height / 100) * sceneHeight;
  const st = layer.style ?? {};
  const labelText = layer.text?.[locale] || layer.text?.en || '';

  const baseRotation = layer.rotation ?? 0;
  const rotateStr = rot.interpolate({
    inputRange: [-360, 360],
    outputRange: [`${baseRotation - 360}deg`, `${baseRotation + 360}deg`],
  });

  const transforms: any[] = [];
  if (activePath && pathTable) {
    transforms.push(
      { translateX: pathProg.interpolate({ inputRange: pathTable.inputRange, outputRange: pathTable.x.map(v => (v / 100) * sceneWidth - left - width / 2) }) },
      { translateY: pathProg.interpolate({ inputRange: pathTable.inputRange, outputRange: pathTable.y.map(v => (v / 100) * sceneHeight - top - height / 2) }) },
    );
    if (activePath.followRotation) {
      transforms.push({ rotate: pathProg.interpolate({ inputRange: pathTable.inputRange, outputRange: pathTable.rotate.map(r => `${r}deg`) }) });
    }
  }
  transforms.push({ translateX: tx }, { translateY: ty }, { scale: Animated.multiply(sc, pressScale) }, { rotate: rotateStr });

  if (scrollY && elementAnims.some(a => a.trigger === 'onScroll')) {
    transforms.push({
      translateY: scrollY.interpolate({ inputRange: [0, 300], outputRange: [0, -24], extrapolate: 'clamp' }),
    });
  }

  const grad = st.gradient && st.gradient.colors.length >= 2 ? gradientPoints(st.gradient.angle) : null;
  const shadowStyle = st.shadow ? {
    shadowColor: st.shadow.color || '#000000',
    shadowOpacity: st.shadow.opacity ?? 0.2,
    shadowRadius: st.shadow.radius ?? 8,
    shadowOffset: { width: st.shadow.offsetX ?? 0, height: st.shadow.offsetY ?? 4 },
    elevation: Math.min(12, Math.round((st.shadow.radius ?? 4) / 2)),
  } : undefined;

  const textStyle: any = {
    color: st.color || '#FFFFFF',
    fontSize: st.fontSize ? Math.round(st.fontSize * Math.min(1.15, Math.max(0.82, sceneWidth / 390))) : 16,
    fontWeight: st.fontWeight || '700',
    fontStyle: st.fontStyle || 'normal',
    textAlign: st.textAlign || 'center',
    letterSpacing: st.letterSpacing ?? 0,
    ...(st.fontFamily && st.fontFamily !== 'default' ? { fontFamily: st.fontFamily === 'serif' ? 'serif' : 'monospace' } : {}),
    ...(st.textTransform && st.textTransform !== 'none' ? { textTransform: st.textTransform } : {}),
    ...(st.textShadowColor ? { textShadowColor: st.textShadowColor, textShadowRadius: st.textShadowRadius ?? 4, textShadowOffset: { width: 0, height: 1 } } : {}),
  };

  let content: React.ReactNode = null;
  switch (layer.type) {
    case 'particles':
      content = layer.particles ? <StudioParticles config={layer.particles} active={active} /> : null;
      break;
    case 'gradient':
    case 'background':
      content = grad ? (
        <LinearGradient colors={st.gradient!.colors as [string, string, ...string[]]} start={grad.start} end={grad.end} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: st.backgroundColor || '#0B4F3F' }]} />
      );
      break;
    case 'svg':
      content = layer.svg ? <StudioSvgView svg={layer.svg} /> : null;
      break;
    case 'shape':
      content = <StudioShapeView shape={layer.shape || 'roundedRect'} fill={st.backgroundColor || st.color || '#FFD166'} stroke={st.borderColor} strokeWidth={st.borderWidth} borderRadius={st.borderRadius} />;
      break;
    case 'sticker':
    case 'decorative':
      content = layer.svg ? <StudioSvgView svg={layer.svg} />
        : layer.assetId ? <UIUploadedImage assetId={layer.assetId} height={Math.max(16, height)} fit={layer.fit === 'cover' ? 'cover' : 'contain'} alt={layer.accessibilityLabel || layer.name} />
          : <Text allowFontScaling={false} style={{ fontSize: Math.min(width, height) * 0.78, textAlign: 'center' }}>{layer.emoji || '✨'}</Text>;
      break;
    case 'icon':
      content = <UINativeIcon name={layer.iconName || 'Sparkles'} size={Math.min(width, height) * 0.8} color={st.color || '#FFD166'} />;
      break;
    case 'image':
    case 'animatedImage':
    case 'productImage':
      content = layer.assetId
        ? <UIUploadedImage assetId={layer.assetId} height={Math.max(16, height)} fit={layer.fit === 'cover' ? 'cover' : 'contain'} alt={layer.accessibilityLabel || layer.name} />
        : null;
      break;
    case 'imageSequence':
      content = layer.imageSequence
        ? <StudioImageSequence sequence={layer.imageSequence} height={Math.max(16, height)} fit={layer.fit === 'cover' ? 'cover' : 'contain'} alt={layer.accessibilityLabel || layer.name} active={active} />
        : null;
      break;
    case 'lottie':
      content = lottieJson && !lottieFailed
        ? (
          <LottieView
            key={lottieIdentity}
            ref={lottieRef}
            autoPlay={live}
            loop={layer.lottieLoop !== false}
            speed={layer.lottieSpeed ?? 1}
            resizeMode={layer.fit === 'cover' ? 'cover' : 'contain'}
            source={lottieJson}
            style={{ width: Math.max(1, Math.round(width || 1)), height: Math.max(1, Math.round(height || 1)) }}
            onAnimationLoaded={handleLottieLoaded}
            onAnimationFailure={handleLottieFailure}
          />
        )
        : __DEV__ && lottieFailed && lottieError
          ? <Text style={{ color: '#FFD166', fontSize: 10, padding: 8, textAlign: 'center' }}>{lottieError}</Text>
          : null;
      break;
    case 'richText':
      content = (
        <Text style={textStyle}>
          {(layer.richSpans ?? []).map((span, i) => (
            <Text key={i} style={{ color: span.color || st.color, fontWeight: span.bold ? '800' : st.fontWeight, fontStyle: span.italic ? 'italic' : 'normal', fontSize: span.size || textStyle.fontSize, backgroundColor: span.highlight }}>
              {span.text}
            </Text>
          ))}
        </Text>
      );
      break;
    case 'text':
    case 'offerBadge':
    case 'discountLabel':
    case 'button':
      content = (
        <StudioTextAnimator
          text={layer.type === 'button' ? (layer.buttonLabel?.[locale] || layer.buttonLabel?.en || labelText) : layer.type === 'offerBadge' ? (layer.badgeText?.[locale] || layer.badgeText?.en || labelText) : labelText}
          rotatingTexts={layer.rotatingTexts}
          countFrom={layer.countFrom}
          countTo={layer.countTo}
          countPrefix={layer.countPrefix}
          countSuffix={layer.countSuffix}
          animation={textAnim}
          style={textStyle}
          active={active}
        />
      );
      break;
    case 'banner':
    case 'promoCard':
      content = (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 6 }}>
          {layer.assetId ? <UIUploadedImage assetId={layer.assetId} height={Math.max(16, height)} fit="cover" alt={labelText || layer.name} /> : null}
          {labelText ? <Text numberOfLines={2} style={textStyle}>{labelText}</Text> : null}
          {layer.priceText ? <Text style={[textStyle, { fontSize: 12 }]}>{layer.priceText}</Text> : null}
        </View>
      );
      break;
    default:
      content = null;
  }

  const isInteractive = Boolean(layer.interactive || (layer.action && layer.action.type !== 'none' && !layer.pointerEventsNone));
  const boxStyle: any = {
    position: 'absolute',
    left,
    top,
    width,
    height,
    borderRadius: st.borderRadius ?? 0,
    borderColor: st.borderColor,
    borderWidth: st.borderWidth ?? 0,
    backgroundColor: layer.type !== 'gradient' && layer.type !== 'background' && layer.type !== 'shape' ? st.backgroundColor : undefined,
    paddingHorizontal: st.paddingX ?? st.padding ?? 0,
    paddingVertical: st.paddingY ?? st.padding ?? 0,
    justifyContent: 'center',
    alignItems: st.textAlign === 'left' ? 'flex-start' : st.textAlign === 'right' ? 'flex-end' : 'center',
    overflow: layer.type === 'particles' || layer.type === 'gradient' || layer.type === 'image' || layer.type === 'imageSequence' ? 'hidden' : 'visible',
    opacity: op,
    transform: transforms,
    ...shadowStyle,
  };

  if (isInteractive && onAction && layer.action) {
    return (
      <Animated.View style={boxStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={layer.accessibilityLabel || labelText || layer.name}
          onPressIn={() => live && Animated.spring(pressScale, { toValue: 0.94, useNativeDriver: true, isInteraction: false }).start()}
          onPressOut={() => live && Animated.spring(pressScale, { toValue: 1, useNativeDriver: true, isInteraction: false }).start()}
          onPress={() => onAction(layer.action!)}
          style={{ width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center' }}
        >
          {content}
        </Pressable>
      </Animated.View>
    );
  }

  return (
    <Animated.View pointerEvents="none" accessible={Boolean(layer.accessibilityLabel)} accessibilityLabel={layer.accessibilityLabel} style={boxStyle}>
      {grad && layer.type !== 'gradient' && layer.type !== 'background' && (
        <LinearGradient colors={st.gradient!.colors as [string, string, ...string[]]} start={grad.start} end={grad.end} style={[StyleSheet.absoluteFill, { borderRadius: st.borderRadius ?? 0 }]} />
      )}
      {content}
    </Animated.View>
  );
};

export const StudioSceneLayer = React.memo(StudioSceneLayerInner);
