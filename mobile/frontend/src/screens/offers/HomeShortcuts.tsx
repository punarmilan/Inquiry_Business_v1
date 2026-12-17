import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { createThemedStyles, theme } from '../../theme';

import { HOME_SHORTCUTS, type HomeShortcut } from '../../utils/homeShortcuts';

export type StitchShortcutItem = {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  color: string;
  bg: string;
  active?: boolean;
  onPress: () => void;
};

export const HomeShortcuts = ({ onSelect, stitchCategories }: {
  onSelect: (shortcut: HomeShortcut) => void;
  stitchCategories?: StitchShortcutItem[];
}) => {
  const { t } = useApp();
  if (stitchCategories && stitchCategories.length > 0) {
    return (
      <View style={styles.stitchRow}>
        {stitchCategories.map(item => (
          <Pressable
            key={item.key}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            accessibilityState={item.active ? { selected: true } : undefined}
            onPress={item.onPress}
            style={({ pressed }) => [styles.stitchItem, pressed && styles.stitchPressed]}
          >
            <View style={[styles.stitchTile, item.active && styles.stitchTileActive]}>
              <View style={[styles.stitchIconWell, { backgroundColor: item.bg }]}>
                <MaterialCommunityIcons name={item.icon} size={21} color={item.color} />
              </View>
            </View>
            <Text style={[styles.stitchLabel, item.active && styles.stitchLabelActive]} adjustsFontSizeToFit minimumFontScale={0.82} numberOfLines={1}>
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>
    );
  }
  return <View style={styles.row}>
    {HOME_SHORTCUTS.map(item => <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={t(item.labelKey)}
      onPress={() => onSelect(item.key)} style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}>
      <MaterialCommunityIcons name={item.icon} size={28} color={theme.colors.text} />
      <Text style={styles.label} numberOfLines={2}>{t(item.labelKey)}</Text>
    </Pressable>)}
  </View>;
};

const styles = createThemedStyles(c => ({
  stitchRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 6,
    gap: 6,
    backgroundColor: 'transparent',
  },
  stitchItem: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: 5,
  },
  stitchTile: {
    width: 50,
    height: 50,
    borderRadius: 14,
    backgroundColor: 'transparent',
    borderWidth: 0,
    padding: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stitchTileActive: {
    borderWidth: 1.5,
    borderColor: '#FFD477',
  },
  stitchIconWell: {
    width: '100%',
    height: '100%',
    borderRadius: 12,
    shadowColor: '#581C87',
    shadowOpacity: 0.1,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
    alignItems: 'center',
    justifyContent: 'center',

  },
  stitchLabel: {
    color: '#FFFFFF',
    textAlign: 'center',
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '600',
  },
  stitchLabelActive: {
    color: '#FFD477',
    fontWeight: '800',
  },
  stitchPressed: {
    opacity: 0.72,
    transform: [{ scale: 0.96 }],
  },
  row: { marginHorizontal: 14, paddingBottom: 6, flexDirection: 'row', gap: 8 },
  shortcut: { flex: 1, minWidth: 0, minHeight: 64, borderRadius: 12, paddingHorizontal: 2, paddingVertical: 6, alignItems: 'center', gap: 6 },
  label: { color: c.text, textAlign: 'center', fontSize: 11, lineHeight: 16, fontWeight: '600' },
  pressed: { backgroundColor: c.surface, opacity: 0.65 },
}));
