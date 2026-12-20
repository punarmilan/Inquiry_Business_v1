import { homeSeason } from '../utils/homeSeason';
import { FolderHighlight, MotionTab, SearchHint } from './HomeMotion';
import React from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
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
  seasonColor?: string;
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
  feedFilter = 'all',
  seasonColor,
  onFeedFilterChange,
  onVoicePress,
  onCameraPress,
}) => {
  const { t, themeMode } = useApp();
  const isDark = themeMode === 'dark';
  const season = homeSeason(seasonColor);

  const [editing, setEditing] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  if (stitchStyle) {
    const segments: Array<{ key: StitchFeedFilter; label: string }> = [
      { key: 'all', label: t('filterAll') },
      { key: 'popular', label: t('filterPopular') },
      { key: 'offers', label: t('chipOffers') },
      { key: 'nearby', label: t('filterNearby') },
    ];
    const tabFill = season.base;
    const icons = ['🛍️', '🔥', '🎁', '📍'];
    return (
      <View style={{ backgroundColor: season.sky, paddingTop: 3 }}>
        <View style={styles.stitchTopRow}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('changeCityArea')}
            onPress={onLocationPress} style={{flex:1}}>
            <View style={{flexDirection:'row',alignItems:'center'}}>
              <Text numberOfLines={1} style={{color:'white',fontWeight:'800',fontSize:16,flexShrink:1}}>{cityLabel}</Text>
              <MaterialCommunityIcons name="chevron-right" color="white" size={18} />
            </View>
            <Text numberOfLines={1} style={{color:'#C6B8D9',fontSize:12}}>{locationLabel || t('changeCityArea')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Menu" accessibilityState={{expanded:menuOpen}}
            onPress={() => setMenuOpen(open => !open)} style={styles.menuButton} hitSlop={5}>
            <MaterialCommunityIcons name={menuOpen ? 'close' : 'menu'} size={19} color="white" />
            {!menuOpen && unreadCount > 0 && <View style={styles.stitchRedDot} />}
          </Pressable>
        </View>
        {menuOpen && <View style={[styles.stitchTopRow, {backgroundColor:theme.colors.surface,borderRadius:16,padding:6}]}>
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
        </View>}
        <View accessibilityRole="tablist" style={styles.stitchFolderTabs}>
          <FolderHighlight index={segments.findIndex(item => item.key === feedFilter)} fill={tabFill} />
          {segments.map(({key,label},index) => (
            <MotionTab key={key} selected={key === feedFilter} accessibilityRole="tab"
              accessibilityState={{selected:key === feedFilter}} accessibilityLabel={label}
              onPress={() => onFeedFilterChange?.(key)} style={[styles.stitchFolderTab,
                key === feedFilter && {borderColor:season.accent,backgroundColor:'transparent'}]}>
              <Text allowFontScaling={false} style={{fontSize:23}}>{icons[index]}</Text>
              <Text numberOfLines={1} style={[styles.stitchFolderText,key === feedFilter && {color:'white',fontWeight:'800'}]}>{label}</Text>
            </MotionTab>
          ))}
        </View>
        <View style={{backgroundColor:tabFill,paddingHorizontal:14,paddingTop:12,paddingBottom:6}}>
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
              <MaterialCommunityIcons name="microphone" size={21} color="#F56524" />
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

        </View>
      </View>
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
  stitchTopRow: {flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginHorizontal:15,gap:8,marginBottom:10,minHeight:40},
  menuButton: {width:38,height:32,borderRadius:18,borderWidth:1,borderColor:'#58476D',alignItems:'center',justifyContent:'center'},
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
    height: 44,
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
  stitchFolderTabs: {flexDirection:'row',marginHorizontal:6},
  stitchFolderTab: {flex:1,minHeight:59,borderWidth:1,borderBottomWidth:0,borderColor:'#38234E',borderTopLeftRadius:15,borderTopRightRadius:15,backgroundColor:'#FFFFFF08',alignItems:'center',justifyContent:'center'},
  stitchFolderText: {fontSize:11,color:'#CDBDE0',fontWeight:'600'},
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
