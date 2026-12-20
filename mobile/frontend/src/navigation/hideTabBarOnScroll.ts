import { Animated } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

// Keep main navigation visible while any tab's content scrolls.
const tabBarShift = new Animated.Value(0);
let resetPending = true;

export function setTabBarHeight(_height: number) {
  showTabBar();
}

export function showTabBar() {
  if (!resetPending) return;
  resetPending = false;
  tabBarShift.stopAnimation();
  tabBarShift.setValue(0);
}

export const tabBarTranslateY = tabBarShift;

export function handleTabBarScroll(_event: NativeSyntheticEvent<NativeScrollEvent>) {
  showTabBar();
}

// Spread this onto any ScrollView/FlatList that scrolls under the tab bar.
export const tabBarScrollProps = {
  onScroll: handleTabBarScroll,
  scrollEventThrottle: 16,
};
