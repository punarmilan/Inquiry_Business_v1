import { Motion, useMotionPreference } from '../components/HomeMotion';
import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { OffersNavigator } from './OffersNavigator';
import { ServicesNavigator } from './ServicesNavigator';
import { PostNavigator } from './PostNavigator';
import { MoreNavigator } from './MoreNavigator';
import { ProfileNavigator } from './ProfileNavigator';
import { StitchTabBar } from './StitchTabBar';
import type { MainTabParamList } from './types';
import { useApp } from '../context/AppContext';

const Tab = createBottomTabNavigator<MainTabParamList>();

export const MainTabNavigator: React.FC = () => {
  const { hasApprovedBusiness, t } = useApp();

  const motion = useMotionPreference();
  return <Motion.Provider value={motion}><Tab.Navigator
    tabBar={(props) => <StitchTabBar {...props} />}
    screenOptions={{ headerShown: false, animation: motion ? "shift" : "none" }}
  >
    <Tab.Screen name="OffersTab" component={OffersNavigator} options={{
      title: t('navOffers'), tabBarAccessibilityLabel: t('navOffers'),
    }} />
    <Tab.Screen name="ServicesTab" component={ServicesNavigator} options={{
      title: t('navServices'), tabBarAccessibilityLabel: t('navServices'),
    }} />
    {hasApprovedBusiness ? <Tab.Screen name="PostTab" component={PostNavigator} options={{
      title: t('navPost'), tabBarAccessibilityLabel: t('navPost'),
    }} /> : null}
    <Tab.Screen name="MoreTab" component={MoreNavigator} options={{
      title: t('navMore'), tabBarAccessibilityLabel: t('navMore'),
    }} />
    <Tab.Screen name="ProfileTab" component={ProfileNavigator} options={{
      title: t('navProfile'), tabBarAccessibilityLabel: t('navProfile'),
    }} />
  </Tab.Navigator></Motion.Provider>;
};
