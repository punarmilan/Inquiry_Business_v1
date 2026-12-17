import { feedPalette } from '../utils/feedPalette';
import { FolderHighlight, MotionTab, SearchHint } from './HomeMotion';
import React from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme, createThemedStyles } from '../theme';
import { useApp } from '../context/AppContext';
import { Avatar } from './Avatar';

export type StitchFeedFilter = 'all' | 'popular' | 'offers' | 'nearby';

export const HyperlocalHeader: React.FC<{
  cityLabel: string;
  onLocationPress: () => void;
  onNotifications: () => void;
  unreadCount?: number;
  locationLabel?: string;
  offersStyle?: boolean;
  discoveryStyle?: boolean;
  stitchStyle?: boolean;
  /** Optional third line naming the neighbouring areas covered by this city. */
  areaLine?: string;
  /** Wishlist/saved-offers shortcut shown before the bell icon. */
  onWishlist?: () => void;
  wishlistHasItems?: boolean;
  /** Profile shortcut rendered as an avatar after the bell icon. */
  onAvatarPress?: () => void;
  avatarUri?: string;
  avatarName?: string;
  /** Optional Stitch-style search, wallet, and segment bar controls. */
  searchValue?: string;
  onSearchChange?: (text: string) => void;
  searchPlaceholder?: string;
  searchRef?: React.RefObject<TextInput | null>;
  walletBalance?: number;
  onWalletPress?: () => void;
  onFilterPress?: () => void;
  filterCount?: number;
  feedFilter?: StitchFeedFilter;
  pastCampaign?: boolean;
  onFeedFilterChange?: (next: StitchFeedFilter) => void;
  onVoicePress?: () => void;
  onCameraPress?: () => void;
}> = ({
  cityLabel,
  onLocationPress,
  onNotifications,
  unreadCount = 0,
  locationLabel,
  offersStyle = false,
  discoveryStyle = false,
  stitchStyle = false,
  areaLine,
  onWishlist,
  wishlistHasItems,
  onAvatarPress,
  avatarUri,
  avatarName,
  searchValue = '',
  onSearchChange,
  searchPlaceholder,
  searchRef,
  walletBalance = 0,
  onWalletPress,
  onFilterPress,
  filterCount = 0,
  feedFilter = 'all',
  pastCampaign = false,
  onFeedFilterChange,
  onVoicePress,
  onCameraPress,
}) => {
  const { t, themeMode } = useApp();
  const isDark = themeMode === 'dark';
  const insets = useSafeAreaInsets();

  const [editing, setEditing] = React.useState(false);
  if (stitchStyle) {
    const segments: Array<{ key: StitchFeedFilter; label: string }> = [
      { key: 'all', label: t('filterAll') },
      { key: 'popular', label: t('filterPopular') },
      { key: 'offers', label: t('chipOffers') },
      { key: 'nearby', label: t('filterNearby') },
    ];
    const headerGrad: [string, string, string, string] = isDark
      ? ['#100721', '#1B093C', '#220952', '#170734']
      : ['#F4D8E8', '#E2C4F6', '#EEE2FB', '#FFFFFF'];
    const tabFill = feedPalette[feedFilter].gradient[0];

    return (
      <LinearGradient
        colors={headerGrad}
        locations={[0, 0.42, 0.82, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0.9 }}
        style={[styles.stitchWrap, { paddingTop: insets.top + 6 }]}
      >
        <View style={styles.stitchTopRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('changeCityArea')}
            onPress={onLocationPress}
            style={styles.stitchLocationBtn}
          >
            <MaterialCommunityIcons name="map-marker" size={16} color={isDark ? '#E9D5FF' : '#153C3B'} />
            <Text style={styles.stitchLocationText} numberOfLines={1}>
              {cityLabel || t('chooseLocation')}
            </Text>
            <MaterialCommunityIcons name="chevron-down" size={16} color={theme.colors.text} />
          </Pressable>

          {onWalletPress ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Wallet ₹${Math.floor(walletBalance)}`}
              onPress={onWalletPress}
              style={styles.stitchWalletChip}
            >
              <Text style={styles.stitchWalletText} numberOfLines={1}>
                {`₹${Math.floor(walletBalance)}`}
              </Text>
              <View style={styles.stitchWalletIconBadge}>
                <MaterialCommunityIcons name="cash" size={13} color="#FFFFFF" />
              </View>
            </Pressable>
          ) : null}
          <View style={styles.stitchBareIconsRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('notificationsLabel')}
              onPress={onNotifications}
              hitSlop={4}
              style={styles.stitchBareIconBtn}
            >
              <MaterialCommunityIcons name="bell-outline" size={23} color={theme.colors.text} />
              {unreadCount > 0 ? (
                unreadCount > 1 ? (
                  <View style={styles.stitchCountBadge}>
                    <Text style={styles.stitchCountBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
                  </View>
                ) : (
                  <View style={styles.stitchRedDot} />
                )
              ) : null}
            </Pressable>

            {onWishlist ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('savedOffersTitle')}
                onPress={onWishlist}
                hitSlop={4}
                style={styles.stitchBareIconBtn}
              >
                <MaterialCommunityIcons
                  name={wishlistHasItems ? 'heart' : 'heart-outline'}
                  size={23}
                  color={wishlistHasItems ? (isDark ? '#FF88B7' : '#E11D48') : theme.colors.text}
                />
              </Pressable>
            ) : null}

            {onAvatarPress ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('navProfile')}
                onPress={onAvatarPress}
                hitSlop={4}
                style={styles.stitchBareIconBtn}
              >
                {avatarUri ? (
                  <View style={styles.stitchAvatarRing}>
                    <Avatar uri={avatarUri} name={avatarName} size={25} />
                  </View>
                ) : (
                  <MaterialCommunityIcons name="account-circle-outline" size={24} color={theme.colors.text} />
                )}
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={styles.stitchSearchRow}>
          <View style={styles.stitchSearchPill}>
            <MaterialCommunityIcons name="magnify" size={22} color={theme.colors.primary} />
            <View style={{ flex: 1, minWidth: 0, height: 44, justifyContent: 'center' }}>
              {!editing && !searchValue && <SearchHint labels={searchPlaceholder ? [searchPlaceholder] : [t('homeSearchPlaceholder'), t('searchOffers'), t('searchLocalServices'), t('searchLocalEvents')]} />}
            <TextInput
              ref={searchRef}
              value={searchValue}
              onChangeText={onSearchChange}
              accessibilityLabel={t('searchOffers')}
              onFocus={() => setEditing(true)}
              onBlur={() => setEditing(false)}
              placeholder={editing ? searchPlaceholder || t('homeSearchPlaceholder') : ''}
              placeholderTextColor={theme.colors.textSecondary}
              style={styles.stitchSearchInput}
              multiline={false}
              returnKeyType="search"
            />
            </View>
            {searchValue ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('clearSearch')}
                hitSlop={6}
                onPress={() => {
                  onSearchChange?.('');
                  searchRef?.current?.focus();
                }}
              >
                <MaterialCommunityIcons name="close-circle" size={16} color={theme.colors.textSecondary} />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Voice search"
              hitSlop={5}
              onPress={onVoicePress}
              style={styles.stitchInlineTool}
            >
              <MaterialCommunityIcons name="microphone-outline" size={19} color={theme.colors.textSecondary} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Visual search"
              hitSlop={5}
              onPress={onCameraPress}
              style={styles.stitchInlineTool}
            >
              <MaterialCommunityIcons name="camera-outline" size={19} color={theme.colors.textSecondary} />
            </Pressable>
          </View>


        </View>

        <View style={styles.stitchFolderRow} accessibilityRole="tablist">
          {!pastCampaign && <View style={[styles.folderLine, { backgroundColor: tabFill }]} />}
          <View style={styles.stitchFolderTabs}>
            {!pastCampaign && <FolderHighlight index={Math.max(0, segments.findIndex(item => item.key === feedFilter))} fill={tabFill} />}
            {segments.map((seg) => {
              const active = feedFilter === seg.key;
              return (
                <MotionTab selected={active}
                  key={seg.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => onFeedFilterChange?.(seg.key)}
                  style={[
                    styles.stitchFolderTab,
                  ]}
                >
                  <Text
                    style={[
                      styles.stitchFolderText,
                      { color: isDark ? feedPalette[seg.key].light : feedPalette[seg.key].ink },
                      active && { fontWeight: '800' },
                      active && !pastCampaign && { color: '#FFFFFF' },
                    ]}
                    numberOfLines={1}
                  >
                    {seg.label.toUpperCase()}
                  </Text>
                </MotionTab>
              );
            })}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('openFilters')}
            onPress={onFilterPress}
            style={[styles.stitchGridFilterBtn, { backgroundColor: isDark ? '#F5D0FE' : '#181C1C' }]}
          >
            <MaterialCommunityIcons name="view-grid" size={16} color={isDark ? '#181C1C' : '#FFFFFF'} />
            {filterCount > 0 ? (
              <View style={styles.stitchFilterBadge}>
                <Text style={styles.stitchFilterBadgeText}>{filterCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </LinearGradient>
    );
  }

  return <View style={[styles.row, offersStyle && styles.offersRow, discoveryStyle && styles.discoveryRow]}>
    {discoveryStyle ? <View style={[styles.locationCopy, styles.discoveryCopy]}>
      <Text style={styles.discoveryEyebrow}>{t('appName')}</Text>
      <Text style={styles.discoveryTitle}>{t('homeDiscoverTitle')}</Text>
    </View> : <Pressable accessibilityRole="button" onPress={onLocationPress} style={[styles.location, offersStyle && styles.offersLocation]} accessibilityLabel={t('changeCityArea')}>
      {offersStyle ? <View style={styles.locationMarker}><MaterialCommunityIcons name="map-marker" size={24} color="#FFFFFF" /></View> : <MaterialCommunityIcons name="map-marker" size={42} color={theme.colors.primary} />}
      <View style={styles.locationCopy}>
        <Text style={[styles.nearby, offersStyle && styles.offersNearby]}>{locationLabel || t('nearYou')}</Text>
        <View style={styles.cityRow}>
          <Text style={[styles.city, offersStyle && styles.offersCity]} numberOfLines={1}>{cityLabel || t('chooseLocation')}</Text>
          <MaterialCommunityIcons name="chevron-down" size={23} color={theme.colors.text} />
        </View>
        {areaLine ? <Text style={styles.areaLine} numberOfLines={1}>{areaLine}</Text> : null}
      </View>
    </Pressable>}
    {onWishlist ? <Pressable accessibilityRole="button" onPress={onWishlist} style={styles.iconButton} accessibilityLabel={t('savedOffersTitle')}>
      <MaterialCommunityIcons name="heart-outline" size={19} color={theme.colors.text} />
      {wishlistHasItems ? <View style={styles.dot} /> : null}
    </Pressable> : null}
    <Pressable accessibilityRole="button" onPress={onNotifications} style={styles.iconButton} accessibilityLabel={t('notificationsLabel')}>
      <MaterialCommunityIcons name="bell-outline" size={20} color={theme.colors.text} />
      {unreadCount > 0 ? <View style={styles.badge}><Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text></View> : null}
    </Pressable>
    {onAvatarPress ? <Pressable accessibilityRole="button" onPress={onAvatarPress} style={styles.avatarButton} accessibilityLabel={t('navProfile')}>
      <Avatar uri={avatarUri} name={avatarName} size={34} />
    </Pressable> : null}
  </View>
};

const styles = createThemedStyles((c) => ({
  stitchWrap: {
    paddingHorizontal: 14,
    paddingBottom: 0,
    gap: 10,
  },
  stitchTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stitchLocationBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 0,
  },
  stitchLocationText: {
    flexShrink: 1,
    fontSize: 16,
    lineHeight: 18,
    fontWeight: '600',
    color: c.text,
  },
  stitchWalletChip: {
    maxWidth: '29%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingLeft: 10,
    paddingRight: 4,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: c.surface,
    shadowColor: '#075652',
    shadowOpacity: 0.16,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  stitchWalletText: {
    flexShrink: 1,
    fontSize: 12.5,
    lineHeight: 15,
    fontWeight: '800',
    color: c.text,
    fontVariant: ['tabular-nums'],
  },
  stitchWalletIconBadge: {
    width: 20,
    height: 16,
    borderRadius: 4,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stitchSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stitchSearchPill: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    paddingLeft: 12,
    paddingRight: 8,
    gap: 7,
    borderRadius: 12,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: 'rgba(12,115,105,0.16)',
    shadowColor: '#075652',
    shadowOpacity: 0.1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  stitchSearchInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 0,
    fontSize: 13.5,
    color: c.text,
    textAlignVertical: 'center',
  },
  stitchInlineTool: {
    paddingHorizontal: 3,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stitchBareIconsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stitchBareIconBtn: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 26,
    minHeight: 36,
  },
  stitchRedDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#E11D48',
  },
  stitchCountBadge: {
    position: 'absolute',
    top: -4,
    right: -5,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    backgroundColor: '#E11D48',
    borderWidth: 1.5,
    borderColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stitchCountBadgeText: {
    fontSize: 8.5,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  stitchAvatarRing: {
    width: 27,
    height: 27,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(126,34,206,0.35)',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stitchFolderRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginHorizontal: -14, paddingHorizontal: 10, paddingTop: 4 },
  folderLine: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: 'rgba(126,34,206,0.38)' },
  stitchFolderTabs: { flex: 1, flexDirection: 'row' },
  stitchFolderTab: { flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderTopLeftRadius: 15, borderTopRightRadius: 15, borderWidth: 1.25, borderColor: 'transparent' },
  stitchFolderText: { fontSize: 12, fontWeight: '600', letterSpacing: 0.25, color: c.text },
  stitchGridFilterBtn: { width: 28, height: 28, borderRadius: 8, marginBottom: 6, marginRight: 4, alignItems: 'center', justifyContent: 'center' },
  stitchFilterBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 15,
    height: 15,
    paddingHorizontal: 3,
    borderRadius: 8,
    backgroundColor: '#E11D48',
    borderWidth: 1.5,
    borderColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stitchFilterBadgeText: {
    fontSize: 8.5,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  // The discovery variant pairs a compact brand row with a separate location strip.
  discoveryRow: { paddingHorizontal: 14, paddingTop: 8, paddingBottom: 9, backgroundColor: c.marketHeader },
  discoveryCopy: { justifyContent: 'center', minHeight: 41 },
  discoveryEyebrow: { color: c.marketInk, fontSize: 10, lineHeight: 14, fontWeight: '700', letterSpacing: 0.3 },
  discoveryTitle: { color: c.marketInk, fontSize: 20, lineHeight: 25, fontWeight: '800', letterSpacing: -0.5 },
  offersRow: { backgroundColor: 'transparent', paddingTop: 13, paddingBottom: 7, paddingLeft: 21, paddingRight: 16 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 12, backgroundColor: c.background },
  location: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 60 },
  offersLocation: { minHeight: 54, gap: 9 },
  locationMarker: { width: 34, height: 34, borderRadius: 17, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' },
  offersNearby: { fontSize: 10, lineHeight: 14, fontWeight: '500', letterSpacing: 0, color: c.textSecondary },
  locationCopy: { flex: 1, minWidth: 0 },
  nearby: { fontSize: 13, fontWeight: '900', letterSpacing: 0.8, color: c.primary },
  cityRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  city: { flexShrink: 1, fontSize: 24, lineHeight: 29, fontWeight: '800', color: c.text, marginTop: 1 },
  offersCity: { fontSize: 20, lineHeight: 25, fontWeight: '800', letterSpacing: -0.5 },
  areaLine: { fontSize: 12, lineHeight: 17, color: c.textSecondary, marginTop: 1 },
  // White pill chips, matching the circular actions in the design.
  iconButton: { width: 34, height: 34, borderRadius: 17, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', marginLeft: 4, shadowColor: c.cardGlow, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  badge: { position: 'absolute', top: -3, right: -4, minWidth: 19, height: 19, paddingHorizontal: 4, borderRadius: 10, backgroundColor: c.danger, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: c.surface },
  badgeText: { fontSize: 10, lineHeight: 13, fontWeight: '900', color: '#FFFFFF' },
  dot: { position: 'absolute', top: 1, right: 1, width: 9, height: 9, borderRadius: 5, backgroundColor: c.danger, borderWidth: 1.5, borderColor: c.surface },
  avatarButton: { marginLeft: 4 },
}));
