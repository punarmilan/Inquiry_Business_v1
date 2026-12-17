import React from 'react';
import { ActivityIndicator, StyleProp, View, ViewStyle } from 'react-native';
import { createThemedStyles, theme } from '../theme';

interface LogoLoaderProps {
  size?: number;
  style?: StyleProp<ViewStyle>;
}

export const LogoLoader: React.FC<LogoLoaderProps> = ({ size = 44, style }) => {
  return (
    <View style={[styles.wrap, { width: size * 1.4, height: size * 1.4 }, style]}>
      <ActivityIndicator size="large" color={theme.colors.primary} />
    </View>
  );
};

const styles = createThemedStyles(() => ({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
