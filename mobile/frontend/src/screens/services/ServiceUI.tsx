import { StatusBar } from 'expo-status-bar';
import LottieView from 'lottie-react-native';
import { useLiveMotion } from '../../components/HomeMotion';
import { marketLights } from '../offers/campaignAnimation';
import { useUIConfig } from '../../hooks/useUIConfig';
import { homeSeason } from '../../utils/homeSeason';
import { homeCards } from '../../utils/uiHome';
import React, { useState } from 'react';
import type { StyleProp, ViewStyle, TextStyle } from 'react-native';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Rect, Circle, Defs, LinearGradient as SvgGradient, Stop } from 'react-native-svg';
import { theme, createThemedStyles, getThemeMode, getThemeOverride } from '../../theme';

// Service-surface palette. Light keeps the original tuned hues; dark switches
// to the night palette. Read through getters so both resolve at render time.
const servicePalettes = {
  light: { background: '#F3FBFD', teal: '#009BA4', darkTeal: '#006978', text: '#11181D', muted: '#697586', border: '#E5F4F7' },
  dark: { background: '#000000', teal: '#00B0BA', darkTeal: '#008B93', text: '#F7FCFD', muted: '#9AADB1', border: '#1A282B' },
};
export const serviceColors = {
  get background() { return getThemeOverride('background') || servicePalettes[getThemeMode()].background; },
  get teal() { return getThemeOverride('primary') || servicePalettes[getThemeMode()].teal; },
  get darkTeal() { return getThemeOverride('primaryDark') || servicePalettes[getThemeMode()].darkTeal; },
  get text() { return getThemeOverride('text') || servicePalettes[getThemeMode()].text; },
  get muted() { return getThemeOverride('textSecondary') || servicePalettes[getThemeMode()].muted; },
  get border() { return getThemeOverride('border') || servicePalettes[getThemeMode()].border; },
};
export type ServiceIconName = keyof typeof MaterialCommunityIcons.glyphMap;
export const safeIcon = (name?: string): ServiceIconName => name && name in MaterialCommunityIcons.glyphMap ? name as ServiceIconName : 'tools';
export const isEmergencyCategory = (name: string) => /ambulance|fire brigade|police|rescue/i.test(name);
const palettes = [
  { ink: '#008A96', light: '#E0F8FA' }, { ink: '#DE2046', light: '#FFE9EF' },
  { ink: '#D7A400', light: '#FFF8DC' }, { ink: '#098F50', light: '#E4FAE7' },
  { ink: '#8555CE', light: '#F0EAFF' }, { ink: '#D57836', light: '#FFF0E4' },
];
export const categoryPalette = (name: string) => {
  if (/ambulance|fire brigade|police/i.test(name)) return palettes[1];
  if (/electric|gas/i.test(name)) return palettes[2];
  if (/animal|gard|yoga|snake/i.test(name)) return palettes[3];
  if (/\bac\b|plumb|water/i.test(name)) return palettes[0];
  return palettes[[...name].reduce((sum, character) => sum + character.charCodeAt(0), 0) % palettes.length];
};

// Service screens use the shared clean backdrop matching Home.
export const ServiceBackdrop = ({ backgroundColor }: { backgroundColor?: string }) => {
  const isDark = getThemeMode() === 'dark';
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={
          backgroundColor
            ? [backgroundColor, backgroundColor]
            : isDark
              ? ['#072228', '#080E10', '#000000']
              : ['#E0F5F4', '#F4FBFB', '#FFFFFF']
        }
        locations={[0, 0.24, 0.5]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
};

export function ServiceJourney({step, children}: {step: 0 | 1 | 2; children: React.ReactNode}) {
  const {state, locale} = useUIConfig();
  const config = state.config;
  const trending = config.enabled && !config.useNativeFallback
    ? homeCards(config.base.pages.offersHome).find(card => card.props.placement === 'trending') : undefined;
  const season = homeSeason(trending?.style?.backgroundColor);
  const motion = useLiveMotion();
  const lights = React.useMemo(() => marketLights(season.accent), [season]);
  const labels = locale === 'hi' ? ['इलाका','सेवा','प्रोवाइडर'] : ['Area','Service','Provider'];
  const insets = useSafeAreaInsets();
  return <LinearGradient colors={[season.sky,season.end,season.base]} style={[ui.journey,{paddingTop:insets.top + 6}]}>
    <StatusBar style="light" />
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[ui.orbit,{borderColor:season.accent+'26'}]} />
      <View style={[ui.orbit,{right:-45,top:-90,borderColor:season.accent+'18'}]} />
      {motion && <LottieView autoPlay loop source={lights} style={StyleSheet.absoluteFill} resizeMode="cover" />}
    </View>
    {children}
    <View style={ui.steps}>
      {labels.map((label,index) => <React.Fragment key={label}>
        {index > 0 && <View style={{height:1,flex:1,backgroundColor:index <= step ? season.accent : '#FFFFFF44'}} />}
        <View style={[ui.step,index === step && {backgroundColor:season.accent}]}>
          <MaterialCommunityIcons name={index < step ? 'check-circle' : index === 0 ? 'map-marker' : index === 1 ? 'tools' : 'account-star'}
            size={14} color={index === step ? season.sky : season.accent} />
          <Text style={{fontWeight:'700',fontSize:11,color:index === step ? season.sky : '#FFFFFF'}}>{label}</Text>
        </View>
      </React.Fragment>)}
    </View>
  </LinearGradient>;
}

export const ServiceSearch = ({ value, onChangeText, placeholder, plain = false, style }: { value: string; onChangeText: (text: string) => void; placeholder: string; plain?: boolean; style?: StyleProp<ViewStyle> }) => (
  <View style={[ui.search, plain && ui.plainSearch, style]}>
    <LinearGradient
      colors={['#007A78', '#0F766E', '#0284C7']}
      start={{ x: 0, y: 1 }}
      end={{ x: 1, y: 0 }}
      style={ui.searchBadge}
    >
      <MaterialCommunityIcons name="magnify" size={16} color="#FFFFFF" />
    </LinearGradient>
    <TextInput
      accessibilityLabel={placeholder}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={serviceColors.muted}
      style={ui.searchInput}
      returnKeyType="search"
    />
    {value ? (
      <Pressable onPress={() => onChangeText('')} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10}>
        <MaterialCommunityIcons name="close-circle" size={19} color={serviceColors.muted} />
      </Pressable>
    ) : null}
  </View>
);

export const ServiceHeader = ({ title, subtitle, onBack, icon = 'map-marker-radius', onAction, compact = false, plain = false, style, titleStyle, locationStyle, iconColor }: { iconColor?: string; title: string; subtitle?: string; onBack?: () => void; icon?: ServiceIconName; onAction?: () => void; compact?: boolean; plain?: boolean; style?: StyleProp<ViewStyle>; titleStyle?: StyleProp<TextStyle>; locationStyle?: StyleProp<ViewStyle> }) => {
  const isDark = getThemeMode() === 'dark';
  return (
    <View style={[ui.header, plain && ui.plainHeader, style]}>
      {onBack ? (
        <Pressable accessibilityLabel="Go back" accessibilityRole="button" onPress={onBack} style={ui.back}>
          <MaterialCommunityIcons name="arrow-left" size={22} color={iconColor || theme.colors.text} />
        </Pressable>
      ) : (
        <LinearGradient
          colors={['#FFFFFF36', '#FFFFFF16']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={ui.brandPin}
        >
          <MaterialCommunityIcons name="map-marker-star" size={23} color="#FFFFFF" />
        </LinearGradient>
      )}
      <View style={ui.headerCopy}>
        <Text style={[ui.title, !onBack && { fontSize: 22, lineHeight: 26 }, compact && { fontSize: 18, lineHeight: 22 }, titleStyle, {color:"#FFFFFF"}]} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[ui.subtitle, !onBack && ui.homeSubtitle, plain && ui.plainSubtitle,{color:'#FFFFFFCC'}]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {onAction ? (
        <Pressable onPress={onAction} accessibilityLabel="Change location" accessibilityRole="button" style={[ui.locationButton, plain && ui.plainLocationButton, locationStyle]}>
          <MaterialCommunityIcons name={icon} size={22} color={iconColor || (isDark ? '#7AD6D3' : '#005F5E')} />
        </Pressable>
      ) : null}
    </View>
  );
};

export const ServiceImage = ({ uri, style, fallback }: { uri?: string; style: React.ComponentProps<typeof Image>['style']; fallback: React.ReactNode }) => {
  const [failedUri, setFailedUri] = useState<string>();
  return uri && /^(https?:\/\/|data:image\/)/i.test(uri) && failedUri !== uri ? <Image source={{ uri }} style={style} onError={() => setFailedUri(uri)} /> : <>{fallback}</>;
};

// Native vector artwork stays crisp on every phone and needs no remote asset.
export const CoolingArtwork = ({ width = 90 }: { width?: number }) => <Svg width={width} height={68} viewBox="0 0 140 95">
  <Defs><SvgGradient id="ac" x1="0" y1="0" x2="0.8" y2="1"><Stop offset="0" stopColor="#FFFFFF" /><Stop offset="1" stopColor="#C9E8F4" /></SvgGradient></Defs>
  <Circle cx="85" cy="45" r="49" fill="#DAF7F9" />
  <Rect x="24" y="15" width="108" height="43" rx="10" fill="#B9DDEB" opacity="0.5" />
  <Rect x="18" y="9" width="108" height="43" rx="9" fill="url(#ac)" stroke="#FFFFFF" strokeWidth="2" />
  <Path d="M29 38H114 M30 43H113" stroke="#7BAAC5" strokeWidth="2.5" strokeLinecap="round" />
  <Circle cx="113" cy="22" r="2" fill="#7BBCEE" />
  <Path d="M50 57Q54 70 44 79 M69 57Q76 73 66 88 M90 57Q96 71 86 80" fill="none" stroke="#6BCFF1" strokeWidth="2.5" strokeLinecap="round" />
  <Path d="M10 52v16 M3 56l14 8 M3 64l14-8" stroke="#6BCFF1" strokeWidth="2" />
</Svg>;

export const ui = createThemedStyles((c) => ({
  journey: {overflow:'hidden',borderBottomLeftRadius:24,borderBottomRightRadius:24,marginBottom:14},
  orbit: {position:'absolute',width:230,height:230,borderRadius:115,borderWidth:1,right:-70,top:-70},
  steps: {flexDirection:'row',alignItems:'center',gap:5,paddingHorizontal:16,paddingBottom:13},
  step: {flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:8,paddingVertical:6,borderRadius:18},
  header: { minHeight: 58, paddingHorizontal: 16, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 11 },
  plainHeader: { minHeight: 54, borderBottomWidth: 0 },
  back: { height: 38, width: 38, borderRadius: 12, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center' },
  brandPin: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  headerCopy: { flex: 1, minWidth: 0 },
  title: { fontSize: 20, lineHeight: 24, fontWeight: '800', letterSpacing: -0.35, color: c.text },
  plainTitle: { color: c.text },
  subtitle: { fontSize: 12.5, fontWeight: '600', color: c.primaryDark, marginTop: 1 },
  plainSubtitle: { fontSize: 12.5, fontWeight: '500', color: c.textSecondary },
  homeSubtitle: { fontSize: 12, lineHeight: 16, fontWeight: '400', color: c.textSecondary },
  locationButton: { height: 38, width: 38, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', shadowColor: '#005F5E', shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  plainLocationButton: { width: 38, height: 38, borderRadius: 12, borderWidth: 1, borderColor: c.border },
  search: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 9, marginHorizontal: 16, marginTop: 2, marginBottom: 14, paddingLeft: 7, paddingRight: 12, backgroundColor: c.surface, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(0,122,120,0.2)', shadowColor: '#005F5E', shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  searchBadge: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  plainSearch: { height: 42, marginTop: 4, marginBottom: 12, borderColor: c.border },
  searchInput: { flex: 1, fontSize: 13.5, color: c.text, paddingVertical: 0, textAlignVertical: 'center', minWidth: 0 },
  shadow: { shadowColor: '#003736', shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
  sectionTitle: { fontSize: 17, lineHeight: 22, fontWeight: '800', letterSpacing: -0.3, color: c.text },
  pill: { minHeight: 32, paddingHorizontal: 11, borderRadius: 999, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  pillText: { color: c.primaryDark, fontSize: 11.5, fontWeight: '700' },
  pressed: { opacity: 0.72 },
  empty: { padding: 30, alignItems: 'center', gap: 12 },
  emptyText: { fontSize: 15, color: serviceColors.muted, textAlign: 'center', lineHeight: 22 },
}));
