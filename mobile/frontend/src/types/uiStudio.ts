import type { HomeFeed, UILocale, UILocalizedText } from './dynamicUI';

export const STUDIO_SCHEMA_VERSION = 1;
export const STUDIO_LIMITS = {
  maxLayersPerScene: 40,
  maxAnimationsPerLayer: 6,
  maxKeyframesPerTrack: 24,
  maxSequenceFrames: 24,
  maxParticles: 60,
  maxPromoCardsPerTab: 10,
  maxBannersPerTab: 8,
  maxBannerSlides: 8,
  maxSearchSuggestions: 12,
  maxMotionPathPoints: 16,
  maxSvgBytes: 48 * 1024,
  maxSvgElements: 120,
  maxTimelineDurationMs: 30_000,
  maxSceneHeight: 520,
  minSceneHeight: 60,
} as const;

export const STUDIO_DEVICE_WIDTHS = [320, 360, 375, 390, 412, 430] as const;

export const STUDIO_LAYER_TYPES = [
  'text',
  'richText',
  'image',
  'animatedImage',
  'lottie',
  'icon',
  'svg',
  'shape',
  'sticker',
  'button',
  'background',
  'gradient',
  'decorative',
  'offerBadge',
  'discountLabel',
  'banner',
  'productImage',
  'promoCard',
  'imageSequence',
  'particles',
  'group',
] as const;
export type StudioLayerType = typeof STUDIO_LAYER_TYPES[number];

export const STUDIO_TEXT_ANIMATIONS = [
  'typewriter',
  'letterByLetter',
  'wordByWord',
  'charBounce',
  'charWave',
  'fadeIn',
  'fadeOut',
  'slideUp',
  'slideDown',
  'slideLeft',
  'slideRight',
  'scaleIn',
  'scaleOut',
  'glow',
  'shimmer',
  'sparkle',
  'gradientMove',
  'textReveal',
  'staggered',
  'countUp',
  'rotatingWords',
] as const;
export type StudioTextAnimation = typeof STUDIO_TEXT_ANIMATIONS[number];

export const STUDIO_ELEMENT_ANIMATIONS = [
  'bounce',
  'pulse',
  'shake',
  'swing',
  'rotate',
  'spin',
  'float',
  'breathe',
  'zoomIn',
  'zoomOut',
  'pop',
  'flip',
  'wiggle',
  'elastic',
  'slideUp',
  'slideDown',
  'slideLeft',
  'slideRight',
  'drop',
  'jump',
  'orbit',
  'wave',
  'shine',
  'blurReveal',
  'motionPath',
  'fadeIn',
  'fadeOut',
] as const;
export type StudioElementAnimation = typeof STUDIO_ELEMENT_ANIMATIONS[number];

export const STUDIO_PARTICLE_EFFECTS = [
  'snowfall',
  'rain',
  'confetti',
  'fireworks',
  'sparkles',
  'floatingStars',
  'fallingFlowers',
  'fallingLeaves',
  'floatingHearts',
  'floatingBalloons',
  'diwaliLights',
  'glowingParticles',
  'goldenDust',
  'movingClouds',
  'animatedGradients',
  'lightSweeps',
  'holiParticles',
  'floatingCoins',
  'movingPatterns',
] as const;
export type StudioParticleEffect = typeof STUDIO_PARTICLE_EFFECTS[number];

export const STUDIO_EASINGS = [
  'linear',
  'easeIn',
  'easeOut',
  'easeInOut',
  'easeOutCubic',
  'easeInOutCubic',
  'bounce',
  'elastic',
  'spring',
  'cubicBezier',
] as const;
export type StudioEasing = typeof STUDIO_EASINGS[number];

export const STUDIO_TRIGGERS = [
  'onLoad',
  'onAppOpen',
  'onViewport',
  'onScroll',
  'onTabSelect',
  'onPress',
  'onLongPress',
  'onBannerChange',
  'onCampaignStart',
  'onCountdownComplete',
  'afterAnimation',
  'atTime',
] as const;
export type StudioTrigger = typeof STUDIO_TRIGGERS[number];

export const STUDIO_BANNER_PLACEMENTS = [
  'belowLocationHeader',
  'belowMainTabs',
  'belowSearchBar',
  'belowQuickFilters',
  'campaignHeadline',
  'belowPromoCards',
  'aboveTrending',
  'betweenOfferSections',
  'belowCategories',
  'aboveBottomNav',
] as const;
export type StudioBannerPlacement = typeof STUDIO_BANNER_PLACEMENTS[number];

export type StudioGradient = {
  type?: 'linear' | 'radial';
  colors: string[];
  angle?: number;
  locations?: number[];
};

export type StudioShadow = {
  color?: string;
  opacity?: number;
  radius?: number;
  offsetX?: number;
  offsetY?: number;
};

export type StudioResponsive = {
  anchorX?: 'left' | 'center' | 'right' | 'stretch';
  anchorY?: 'top' | 'center' | 'bottom' | 'stretch';
  minWidth?: number;
  maxWidth?: number;
  keepAspect?: boolean;
  hideOnCompact?: boolean;
};

export type StudioCrop = {
  zoom?: number;
  x?: number;
  y?: number;
};

export type StudioRichSpan = {
  text: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  size?: number;
  highlight?: string;
};

export type StudioShapeKind =
  | 'rect'
  | 'roundedRect'
  | 'circle'
  | 'ellipse'
  | 'pill'
  | 'star'
  | 'heart'
  | 'triangle'
  | 'diamond'
  | 'burst'
  | 'ribbon'
  | 'line'
  | 'ring';

export type StudioLayerStyle = {
  opacity?: number;
  backgroundColor?: string;
  gradient?: StudioGradient;
  borderColor?: string;
  borderWidth?: number;
  borderStyle?: 'solid' | 'dashed' | 'dotted';
  borderRadius?: number;
  shadow?: StudioShadow;
  padding?: number;
  paddingX?: number;
  paddingY?: number;
  margin?: number;
  color?: string;
  fontSize?: number;
  fontWeight?: '400' | '500' | '600' | '700' | '800' | '900';
  fontFamily?: 'default' | 'serif' | 'monospace';
  fontStyle?: 'normal' | 'italic';
  textAlign?: 'left' | 'center' | 'right';
  letterSpacing?: number;
  lineHeight?: number;
  textTransform?: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
  textShadowColor?: string;
  textShadowRadius?: number;
};

export type StudioMotionPoint = {
  x: number; // normalized 0..100
  y: number; // normalized 0..100
  cx1?: number;
  cy1?: number;
  cx2?: number;
  cy2?: number;
};

export type StudioMotionPath = {
  mode: 'line' | 'curved' | 'circular' | 'bezier';
  points: StudioMotionPoint[];
  radius?: number;
  autoReverse?: boolean;
  loop?: boolean;
  followRotation?: boolean;
  speed?: number;
  closed?: boolean;
};

export type StudioAnimationSpec = {
  id: string;
  kind: 'text' | 'element' | 'particle' | 'path';
  name: string;
  durationMs: number;
  delayMs?: number;
  speed?: number;
  intensity?: number; // 0.1..3
  direction?: 'up' | 'down' | 'left' | 'right' | 'normal' | 'reverse' | 'alternate';
  distance?: number; // px
  angle?: number; // deg
  scaleAmount?: number; // 0.1..3
  particleCount?: number; // 1..60
  color?: string;
  secondaryColor?: string;
  opacity?: number;
  easing?: StudioEasing;
  bezier?: [number, number, number, number];
  loopCount?: number; // 0 = infinite
  infinite?: boolean;
  reverse?: boolean;
  alternate?: boolean;
  trigger?: StudioTrigger;
  afterLayerId?: string;
  afterAnimationId?: string;
  atTimeMs?: number;
  paused?: boolean;
  path?: StudioMotionPath;
};

export type StudioKeyframeProperty =
  | 'x'
  | 'y'
  | 'scale'
  | 'rotation'
  | 'opacity'
  | 'color'
  | 'width'
  | 'height'
  | 'pathProgress';

export type StudioKeyframe = {
  id: string;
  property: StudioKeyframeProperty;
  timeMs: number;
  value: number | string;
  easing?: StudioEasing;
};

export type StudioSequenceFrame = {
  id: string;
  assetId: string;
  durationMs?: number;
  label?: string;
};

export type StudioImageSequence = {
  mode: 'slideshow' | 'frames';
  frames: StudioSequenceFrame[];
  fps?: number;
  speed?: number;
  loop?: boolean;
  reverse?: boolean;
  pingPong?: boolean;
  transition?: 'instant' | 'crossfade' | 'slide' | 'zoom';
  transitionMs?: number;
  autoPlay?: boolean;
  transparentBg?: boolean;
};

export type StudioParticleConfig = {
  effect: StudioParticleEffect;
  count?: number;
  speed?: number;
  intensity?: number;
  color?: string;
  secondaryColor?: string;
  opacity?: number;
  direction?: 'up' | 'down' | 'left' | 'right';
  size?: number;
  paused?: boolean;
};

export type StudioAction =
  | { type: 'none' }
  | { type: 'openOffer'; offerId: string }
  | { type: 'openBusiness'; businessId: string }
  | { type: 'openService'; categoryId?: string; categoryName?: string }
  | { type: 'openCategory'; category: string }
  | { type: 'openSearch'; query?: string }
  | {
      type: 'openTab';
      tab:
        | 'all'
        | 'popular'
        | 'offers'
        | 'nearby'
        | 'offersTab'
        | 'servicesTab'
        | 'postTab'
        | 'moreTab'
        | 'profileTab';
    }
  | { type: 'openSavedOffers' }
  | { type: 'openWallet' }
  | { type: 'openProfile' }
  | { type: 'applyFilter'; quickFilter?: 'all' | 'deals' | 'budget'; category?: string; radiusKm?: number }
  | { type: 'applyCoupon'; code: string }
  | { type: 'openUrl'; url: string }
  | { type: 'openCampaign'; campaignIdentifier: string }
  | { type: 'openCreatePost' }
  | { type: 'openEvents' }
  | { type: 'openAllOffers' };

export type StudioLayer = {
  id: string;
  name: string;
  type: StudioLayerType;
  parentId?: string; // for grouping
  order: number;
  hidden?: boolean;
  locked?: boolean;
  interactive?: boolean;
  pointerEventsNone?: boolean;
  accessibilityLabel?: string;
  // Normalized coordinates (0..100 relative to scene width & height)
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number; // degrees -360..360
  scale?: number; // 0.1..5
  responsive?: StudioResponsive;
  style?: StudioLayerStyle;
  // Content payloads (kept flat & validated)
  text?: UILocalizedText;
  richSpans?: StudioRichSpan[];
  rotatingTexts?: string[];
  countFrom?: number;
  countTo?: number;
  countPrefix?: string;
  countSuffix?: string;
  assetId?: string;
  fit?: 'contain' | 'cover' | 'fill';
  crop?: StudioCrop;
  iconName?: string;
  emoji?: string;
  svg?: string; // sanitized SVG markup
  shape?: StudioShapeKind;
  badgeText?: UILocalizedText;
  priceText?: string;
  originalPriceText?: string;
  buttonLabel?: UILocalizedText;
  subtitle?: UILocalizedText;
  lottieSpeed?: number;
  lottieLoop?: boolean;
  lottieLoopCount?: number;
  imageSequence?: StudioImageSequence;
  particles?: StudioParticleConfig;
  // Motion & timeline
  animations?: StudioAnimationSpec[];
  keyframes?: StudioKeyframe[];
  motionPath?: StudioMotionPath;
  trackStartMs?: number;
  trackEndMs?: number;
  action?: StudioAction;
  visibility?: {
    hideWhenReducedMotion?: boolean;
    minWidth?: number;
    maxWidth?: number;
    platforms?: ('android' | 'ios')[];
  };
};

export type StudioScene = {
  height: number; // reference height at 390px viewport (scaled proportionally)
  aspectRatio?: number;
  durationMs: number;
  loop?: boolean;
  autoPlay?: boolean;
  backgroundColor?: string;
  gradient?: StudioGradient;
  backgroundAssetId?: string;
  backgroundFit?: 'cover' | 'contain';
  layers: StudioLayer[];
  borderRadius?: number;
  overflow?: 'hidden' | 'visible';
};

export type StudioPromoCard = {
  id: string;
  title: UILocalizedText;
  subtitle?: UILocalizedText;
  discountBadge?: UILocalizedText;
  price?: string;
  originalPrice?: string;
  ctaLabel?: UILocalizedText;
  backgroundColor?: string;
  gradient?: StudioGradient;
  textColor?: string;
  borderRadius?: number;
  borderColor?: string;
  borderWidth?: number;
  shadow?: StudioShadow;
  width?: number; // px reference
  height?: number; // px reference
  imageAssetId?: string;
  cutoutAssetId?: string;
  imageFit?: 'cover' | 'contain';
  lottieAssetId?: string;
  lottieSpeed?: number;
  lottieLoopCount?: number;
  scene?: StudioScene;
  action?: StudioAction;
  entranceAnimation?: StudioElementAnimation;
  continuousAnimation?: StudioElementAnimation;
  pressAnimation?: 'scale' | 'bounce' | 'pulse' | 'opacity' | 'none';
  hidden?: boolean;
};

export type StudioBannerSlide = {
  id: string;
  assetId?: string;
  lottieAssetId?: string;
  title?: UILocalizedText;
  subtitle?: UILocalizedText;
  ctaLabel?: UILocalizedText;
  couponCode?: string;
  discountLabel?: UILocalizedText;
  backgroundColor?: string;
  gradient?: StudioGradient;
  textColor?: string;
  action?: StudioAction;
};

export type StudioBanner = {
  id: string;
  name: string;
  placement: StudioBannerPlacement;
  kind: 'static' | 'animated' | 'carousel' | 'lottie' | 'layered' | 'coupon' | 'discount' | 'countdown';
  height?: number;
  borderRadius?: number;
  marginX?: number;
  marginY?: number;
  backgroundColor?: string;
  gradient?: StudioGradient;
  textColor?: string;
  assetId?: string;
  lottieAssetId?: string;
  title?: UILocalizedText;
  subtitle?: UILocalizedText;
  ctaLabel?: UILocalizedText;
  couponCode?: string;
  discountText?: UILocalizedText;
  countdownEndsAt?: string; // ISO UTC
  countdownExpiredText?: UILocalizedText;
  slides?: StudioBannerSlide[];
  autoPlay?: boolean;
  intervalMs?: number;
  showDots?: boolean;
  scene?: StudioScene;
  animation?: StudioElementAnimation;
  action?: StudioAction;
  hidden?: boolean;
};

export type StudioHeaderConfig = {
  height?: number;
  backgroundColor?: string;
  gradient?: StudioGradient;
  backgroundAssetId?: string;
  textColor?: string;
  subTextColor?: string;
  locationIconName?: string;
  locationIconColor?: string;
  menuIconName?: string;
  menuIconColor?: string;
  menuBorderColor?: string;
  decorativeSvg?: string;
  decorativeAssetId?: string;
  particleEffect?: StudioParticleEffect;
  particleOpacity?: number;
  festiveArtworkEmoji?: string;
};

export type StudioTabStyleConfig = {
  label?: UILocalizedText;
  emoji?: string;
  iconAssetId?: string;
  lottieAssetId?: string;
  iconSize?: number;
  labelFontSize?: number;
  labelFontWeight?: '500' | '600' | '700' | '800';
  labelFontFamily?: 'default' | 'serif' | 'monospace';
  activeColor?: string;
  inactiveColor?: string;
  activeBackground?: string;
  inactiveBackground?: string;
  shape?: 'folder' | 'pill' | 'rounded' | 'underline' | 'card';
  borderRadius?: number;
  borderColor?: string;
  activeIndicatorColor?: string;
  activeIndicatorStyle?: 'top' | 'bottom' | 'border' | 'fill' | 'none';
  selectionAnimation?: 'none' | 'bounce' | 'pulse' | 'scale' | 'wiggle' | 'spin' | 'pop';
  backgroundThemeColor?: string;
  backgroundGradient?: StudioGradient;
  scene?: StudioScene;
  decorativeLayers?: StudioLayer[];
  promoCards?: StudioPromoCard[];
  promoLayout?: 'horizontal' | 'carousel' | 'grid';
  promoAutoPlay?: boolean;
  promoIntervalMs?: number;
  promoShowDots?: boolean;
  hideDefaultShortcuts?: boolean;
  banners?: StudioBanner[];
};

export type StudioSearchConfig = {
  backgroundColor?: string;
  textColor?: string;
  placeholderColor?: string;
  borderColor?: string;
  borderRadius?: number;
  height?: number;
  searchIconName?: string;
  searchIconColor?: string;
  micIconName?: string;
  micIconColor?: string;
  cameraIconName?: string;
  cameraIconColor?: string;
  showMic?: boolean;
  showCamera?: boolean;
  placeholderAnimation?: 'slide' | 'fade' | 'typewriter' | 'static';
  suggestions?: string[];
  rotationIntervalMs?: number;
  decorationEmoji?: string;
  decorationSvg?: string;
};

export type StudioQuickFilterItem = {
  label?: UILocalizedText;
  iconName?: string;
  emoji?: string;
  iconAssetId?: string;
};

export type StudioQuickFiltersConfig = {
  items?: Partial<Record<'all' | 'deals' | 'budget', StudioQuickFilterItem>>;
  filterButtonIcon?: string;
  activeColor?: string;
  inactiveColor?: string;
  activeBackground?: string;
  inactiveBackground?: string;
  indicatorColor?: string;
  indicatorStyle?: 'underline' | 'pill' | 'border';
  selectionAnimation?: 'none' | 'bounce' | 'pulse' | 'scale';
  borderRadius?: number;
};

export type StudioSectionStyle = {
  title?: UILocalizedText;
  subtitle?: UILocalizedText;
  headingColor?: string;
  subtitleColor?: string;
  backgroundColor?: string;
  cardBackgroundColor?: string;
  cardBorderColor?: string;
  cardBorderRadius?: number;
  viewAllLabel?: UILocalizedText;
  viewAllColor?: string;
  viewAllBackground?: string;
  badgeBackground?: string;
  badgeColor?: string;
  accentColor?: string;
  hidden?: boolean;
};

export type StudioBottomNavConfig = {
  backgroundColor?: string;
  borderColor?: string;
  activeColor?: string;
  inactiveColor?: string;
  centerButtonColor?: string;
  centerButtonActiveColor?: string;
  centerButtonTextColor?: string;
  indicatorColor?: string;
};

export type StudioSectionsConfig = {
  topOffers?: StudioSectionStyle;
  nearYou?: StudioSectionStyle;
  trending?: StudioSectionStyle;
  categories?: StudioSectionStyle;
  services?: StudioSectionStyle;
  offerCard?: StudioSectionStyle;
  businessCard?: StudioSectionStyle;
  serviceCard?: StudioSectionStyle;
  bottomNav?: StudioBottomNavConfig;
  refreshTintColor?: string;
  refreshBackgroundColor?: string;
  loadingAccentColor?: string;
  emptyStateTitle?: UILocalizedText;
  emptyStateSubtitle?: UILocalizedText;
  emptyStateColor?: string;
  emptyStateEmoji?: string;
};

export type UIStudioConfig = {
  schemaVersion: 1;
  activeTemplateId?: string;
  activeTemplateName?: string;
  header?: StudioHeaderConfig;
  search?: StudioSearchConfig;
  quickFilters?: StudioQuickFiltersConfig;
  tabs?: Partial<Record<HomeFeed, StudioTabStyleConfig>>;
  sections?: StudioSectionsConfig;
  globalBanner?: StudioBanner[];
};

export type StudioTemplateCategory = 'festival' | 'sale' | 'seasonal' | 'minimal' | 'luxury' | 'custom';

export type StudioTemplate = {
  id: string;
  name: string;
  description: string;
  category: StudioTemplateCategory;
  accentColor: string;
  previewGradient: [string, string];
  badge?: string;
  emoji?: string;
  builtIn: boolean;
  studio: UIStudioConfig;
  feedColors?: Partial<Record<HomeFeed, string>>;
  createdAt?: string;
  updatedAt?: string;
};

export type StudioPreviewLocale = UILocale;
