import { TabArt } from './TabArt';
import { MotionTab } from '../components/HomeMotion';
import React from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../context/AppContext';
import { useUIConfig } from '../hooks/useUIConfig';
import { createThemedStyles, theme } from '../theme';
import { setTabBarHeight, tabBarTranslateY } from './hideTabBarOnScroll';

const BAR_HEIGHT = 60;
const TAPER_WIDTH = 12;


export const StitchTabBar: React.FC<BottomTabBarProps> = ({ state, descriptors, navigation }) => {
  const { themeMode } = useApp();
  const { state: uiState } = useUIConfig();
  const isDark = themeMode === 'dark';
  const navStyle = uiState?.config.enabled && !uiState.config.useNativeFallback ? uiState.config.base.pages.offersHome.studio?.sections?.bottomNav : undefined;
  const insets = useSafeAreaInsets();
  const totalHeight = BAR_HEIGHT + insets.bottom;
  React.useEffect(() => {
    setTabBarHeight(totalHeight + 4);
  }, [totalHeight]);

  const accent = navStyle?.activeColor || (isDark ? '#FF8EB6' : '#E11D74');
  const hasPost = state.routes.some(route => route.name === 'PostTab');

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.outer, { transform: [{ translateY: tabBarTranslateY }] }]}
    >
      <View
        style={[
          styles.bar,
          {
            height: totalHeight,
            paddingBottom: insets.bottom,
            ...(navStyle?.backgroundColor ? { backgroundColor: navStyle.backgroundColor } : {}),
            ...(navStyle?.borderColor ? { borderTopColor: navStyle.borderColor } : {}),
          },
        ]}
      >
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const isFocused = state.index === index;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name, route.params);
            }
          };

          const onLongPress = () => {
            navigation.emit({
              type: 'tabLongPress',
              target: route.key,
            });
          };

          const a11yLabel =
            options.tabBarAccessibilityLabel ||
            (typeof options.title === 'string' ? options.title : route.name);

          const home = route.name === 'OffersTab';
          const services = route.name === 'ServicesTab';
          const profile = route.name === 'ProfileTab';
          const post = route.name === 'PostTab';
          const title = post ? 'POST' : 'EXPLORE';
          const subtitle = post ? 'Create Deal' : 'Deals & More';
          const label = services ? 'Near you' : home ? 'Home' : profile ? 'Profile' : 'More';
          const elevated = hasPost ? post : route.name === 'MoreTab';
          const fill = isFocused ? (isDark ? '#6F795F' : '#4E5840') : (isDark ? '#59634A' : '#657056');
          const wing = { borderTopWidth: BAR_HEIGHT - 2, borderTopColor: fill };
          const iconName = home ? (isFocused ? 'home' : 'home-outline')
            : profile ? (isFocused ? 'account' : 'account-outline')
            : (isFocused ? 'view-grid' : 'view-grid-outline');
          const color = isFocused ? accent : theme.colors.text;
          return (
            <MotionTab selected={isFocused}
              key={route.key}
              accessibilityRole="button"
              accessibilityState={isFocused ? { selected: true } : {}}
              accessibilityLabel={a11yLabel}
              testID={options.tabBarButtonTestID}
              onPress={onPress}
              onLongPress={onLongPress}
              style={elevated ? styles.elevatedSlot : styles.tabSlot}
            >
              {elevated ? (
                <View pointerEvents="none" style={styles.taperWrap}>
                  <View style={[styles.left, wing]} />
                  <View style={[styles.body, { backgroundColor: fill }]}>
                    <TabArt active={isFocused} label={title} color="#FFFFFF">
                      <Text style={styles.title} numberOfLines={1}>{title}</Text>
                    </TabArt>
                    <TabArt active={isFocused} label={subtitle} color="#FFFFFF">
                      <Text style={[styles.sub, { color: isFocused ? '#FFFFFF' : isDark ? '#EBF5D2' : '#F3EBD8' }]} numberOfLines={1}>
                        {subtitle}
                      </Text>
                    </TabArt>
                  </View>
                  <View style={[styles.right, wing]} />
                </View>
              ) : (
                <>
                  {isFocused && (
                    <LinearGradient colors={isDark ? ['rgba(255,142,182,0.22)', 'rgba(24,28,28,0)'] : ['rgba(244,114,182,0.22)', 'rgba(255,255,255,0)']} style={StyleSheet.absoluteFill}>
                      <View style={{ height: 3, backgroundColor: accent }} />
                    </LinearGradient>
                  )}
                  <TabArt active={isFocused} label={services ? 'services' : label} icon={!services} color={accent}>
                    {services ? <Text style={[styles.script, { color }]} numberOfLines={1}>services</Text>
                      : <MaterialCommunityIcons name={iconName} size={24} color={color} />}
                  </TabArt>
                  <TabArt active={isFocused} label={label} color={accent}>
                    <Text style={[services ? styles.near : styles.tabLabel, isFocused && { color, fontWeight: '700' }]} numberOfLines={1}>
                      {label}
                    </Text>
                  </TabArt>
                </>
              )}
            </MotionTab>
          );
        })}
      </View>
    </Animated.View>
  );
};

const styles = createThemedStyles((c) => ({
  outer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: c.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.border,
    shadowColor: '#000000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: -2 },
    elevation: 10,
  },
  tabSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 4,
    position: 'relative',
  },
  script: { fontSize: 15, lineHeight: 18, fontWeight: '900', fontStyle: 'italic', letterSpacing: -0.4 },
  near: { color: c.text, fontSize: 10, lineHeight: 13, fontWeight: '600' },
  tabLabel: { color: c.text, fontSize: 11, lineHeight: 14, fontWeight: '500' },
  elevatedSlot: { flex: 1.15, alignItems: 'stretch', justifyContent: 'flex-start', zIndex: 5 },
  taperWrap: { flexDirection: 'row', height: BAR_HEIGHT - 2, marginHorizontal: -4, marginTop: -1 },
  left: { width: 0, height: 0, borderLeftWidth: TAPER_WIDTH, borderLeftColor: 'transparent' },
  right: { width: 0, height: 0, borderRightWidth: TAPER_WIDTH, borderRightColor: 'transparent' },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 2 },
  title: { color: '#FFFFFF', fontSize: 13.5, lineHeight: 16, fontWeight: '800', letterSpacing: 1.3 },
  sub: { fontSize: 9.5, lineHeight: 12, fontWeight: '600' },
}));
