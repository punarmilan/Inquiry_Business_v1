import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { DynamicRenderer } from '../../components/DynamicRenderer';
import { useUIPage } from '../../hooks/useUIPage';
import { ScreenContainer } from '../../components/ScreenContainer';
import { AreaListSkeleton } from '../../components/SkeletonPresets';
import { CityPickerModal } from '../../components/CityPickerModal';
import { useHyperlocalLocation } from '../../hooks/useHyperlocalLocation';
import { listSupportedCities } from '../../services/api';
import type { City } from '../../types/hyperlocal';
import type { ServicesStackParamList } from '../../navigation/types';
import { ServiceBackdrop, ServiceHeader, ServiceImage, ServiceSearch, serviceColors as colors, ui } from './ServiceUI';
import { tabBarScrollProps } from '../../navigation/hideTabBarOnScroll';
import { theme, createThemedStyles } from '../../theme';

type Props = NativeStackScreenProps<ServicesStackParamList, 'ServicesHome'>;
const normalize = (value: string) => value.trim().toLocaleLowerCase('en-IN');

export const ServicesHomeScreen: React.FC<Props> = ({ navigation }) => {
  const locationState = useHyperlocalLocation({ autoDetect: true });
  const [search, setSearch] = useState('');
  const [descending, setDescending] = useState(false);
  const [showAllRecent, setShowAllRecent] = useState(false);
  const [liveCities, setLiveCities] = useState<City[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [opening, setOpening] = useState('');
  const appearance = useUIPage('servicesHome');
  const insets = useSafeAreaInsets();
  const { refreshStoredLocation } = locationState;
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await listSupportedCities();
      setLiveCities(response.data);
      await refreshStoredLocation();
      setError('');
    } catch { setError('Could not refresh areas. Pull down to try again.'); }
    finally { setRefreshing(false); }
  }, [refreshStoredLocation]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const cities = liveCities || locationState.cities;
  const storedCity = locationState.location?.city;
  const city = cities.find((item) => item._id === storedCity?._id) || (liveCities ? null : storedCity);
  const allAreas = useMemo(() => {
    const areas = city?.localities?.length ? [...city.localities] : city ? [city.name] : [];
    const current = locationState.location?.locality;
    if (current && city && !areas.some((area) => normalize(area) === normalize(current))) areas.push(current);
    return areas;
  }, [city, locationState.location?.locality]);
  const matchesSearch = (area: string) => normalize(area + ' ' + (city?.name || '')).includes(normalize(search));
  const visibleAreas = allAreas.filter(matchesSearch).sort((a, b) => (descending ? -1 : 1) * a.localeCompare(b, 'en-IN'));
  const recentAreas = [...new Set([
    locationState.location?.locality || '',
    ...locationState.savedLocations.filter((item) => item.city?._id === city?._id).map((item) => item.locality),
  ].filter((area) => area && allAreas.includes(area)))].filter(matchesSearch);

  const openArea = async (area: string) => {
    if (!city || opening) return;
    setOpening(area);
    try {
      await locationState.chooseManual(city, area);
      navigation.navigate('ServiceCategories', { cityId: city._id, cityName: city.name, locality: area });
    } catch { Alert.alert('Could not select area', 'Please try again.'); }
    finally { setOpening(''); }
  };
  const card = (area: string, recent = false) => <AreaCard key={(recent ? 'recent-' : 'all-') + city?._id + area} area={area} city={city!} recent={recent} appearance={appearance} loading={opening === area} onPress={() => void openArea(area)} />;

  return <ScreenContainer edges={['left', 'right']} backgroundColor={colors.background} dynamicBackgroundColor={appearance.backgroundColor}>
    <ServiceBackdrop backgroundColor={appearance.backgroundColor} />
    <ServiceHeader iconColor={appearance.option('iconTone') !== 'default' ? appearance.iconColor : undefined} style={appearance.header} titleStyle={appearance.title} locationStyle={appearance.selector} title="Local Services" subtitle={city ? `${city.name} · Choose your area` : 'Verified experts near you'} icon="crosshairs-gps" onAction={() => locationState.setPickerVisible(true)} />
    <ServiceSearch style={appearance.selector} value={search} onChangeText={setSearch} placeholder="Search by area, locality or city" />
    {locationState.loadingLocation && !city ? <AreaListSkeleton count={3} /> : <ScrollView contentContainerStyle={[styles.content, appearance.content, { paddingBottom: 108 + insets.bottom }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.teal} colors={[colors.teal]} />} {...tabBarScrollProps}>
      <DynamicRenderer pageKey="servicesHome" slot="beforeContent" />
      <LinearGradient
        colors={['#005F5E', '#0F766E', '#0369A1']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.heroBanner}
      >
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(255,255,255,0.22)', 'rgba(255,255,255,0)']}
          style={styles.heroGloss}
        />
        <View style={styles.heroLeft}>
          <View style={styles.heroBadge}>
            <MaterialCommunityIcons name="shield-check" size={11} color="#CCFBF1" />
            <Text style={styles.heroBadgeText}>DOORSTEP EXPERTS</Text>
          </View>
          <Text style={styles.heroHeadline}>Trusted Local{'\n'}Professionals</Text>
          <View style={styles.trustRow}>
            <View style={styles.trustPill}><Text style={styles.trustPillText}>Verified</Text></View>
            <View style={styles.trustPill}><Text style={styles.trustPillText}>Direct Call</Text></View>
          </View>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="View my bookings" onPress={() => navigation.navigate('MyBookings')} style={styles.heroCta}>
          <MaterialCommunityIcons name="calendar-check-outline" size={16} color="#005F5E" />
          <Text style={styles.heroCtaText}>Bookings</Text>
        </Pressable>
      </LinearGradient>

      {error ? <Text style={ui.emptyText}>{error}</Text> : null}
      {city && recentAreas.length > 0 ? <>
        <View style={styles.sectionRow}>
          <View style={styles.sectionTitleGroup}>
            <View style={styles.sectionIconTeal}><MaterialCommunityIcons name="history" size={15} color="#0F766E" /></View>
            <Text style={ui.sectionTitle}>Recent Area</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => setShowAllRecent(!showAllRecent)} style={ui.pill}>
            <Text style={ui.pillText}>{showAllRecent ? 'Show less' : 'See all'}</Text>
            <MaterialCommunityIcons name={showAllRecent ? 'chevron-up' : 'chevron-right'} size={16} color={colors.darkTeal} />
          </Pressable>
        </View>
        {(showAllRecent ? recentAreas : recentAreas.slice(0, 1)).map((area) => card(area, true))}
      </> : null}
      <View style={[styles.sectionRow, recentAreas.length > 0 && { marginTop: 6 }]}>
        <View style={styles.sectionTitleGroup}>
          <View style={styles.sectionIconBlue}><MaterialCommunityIcons name="map-marker-radius" size={15} color="#0284C7" /></View>
          <Text style={ui.sectionTitle}>All Areas</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={descending ? 'Sort areas A to Z' : 'Sort areas Z to A'} style={ui.pill} onPress={() => setDescending(!descending)}>
          <MaterialCommunityIcons name="sort-alphabetical-ascending" size={16} color={colors.darkTeal} />
          <Text style={ui.pillText}>{descending ? 'Z–A' : 'A–Z'}</Text>
        </Pressable>
      </View>
      {city ? visibleAreas.map((area) => card(area)) : null}
      {!visibleAreas.length ? <View style={ui.empty}><MaterialCommunityIcons name="map-marker-off-outline" size={42} color={colors.teal} /><Text style={ui.emptyText}>{appearance.copy('emptyMessage', city ? 'No areas match your search.' : 'Choose a city to view service areas.')}</Text>{!city ? <Pressable style={ui.pill} onPress={() => locationState.setPickerVisible(true)}><Text style={ui.pillText}>Choose city</Text></Pressable> : null}</View> : null}

      <View style={styles.benefitsStrip}>
        <View style={styles.benefitItem}>
          <MaterialCommunityIcons name="check-decagram" size={17} color="#0F766E" />
          <Text style={styles.benefitText}>Verified Pros</Text>
        </View>
        <View style={styles.benefitDivider} />
        <View style={styles.benefitItem}>
          <MaterialCommunityIcons name="phone-outline" size={17} color="#0284C7" />
          <Text style={styles.benefitText}>Direct Contact</Text>
        </View>
        <View style={styles.benefitDivider} />
        <View style={styles.benefitItem}>
          <MaterialCommunityIcons name="map-marker-check-outline" size={17} color="#7C3AED" />
          <Text style={styles.benefitText}>Local Areas</Text>
        </View>
      </View>
      <DynamicRenderer pageKey="servicesHome" slot="afterContent" />
    </ScrollView>}
    <CityPickerModal visible={locationState.pickerVisible} cities={cities.filter((item) => item.servicesEnabled)} onSelect={async (nextCity, locality) => { await locationState.chooseManual(nextCity, locality); setSearch(''); setShowAllRecent(false); }} onUseCurrentLocation={() => locationState.detect({ force: true })} currentLocationLoading={locationState.loadingLocation} currentLocationError={locationState.locationError} onClose={() => locationState.setPickerVisible(false)} />
  </ScreenContainer>;
};

const AreaCard = ({ area, city, recent, loading, onPress, appearance }: { appearance: ReturnType<typeof useUIPage>; area: string; city: City; recent: boolean; loading: boolean; onPress: () => void }) => {
  const uri = city.localityImages?.find((item) => normalize(item.name) === normalize(area))?.imageUrl;
  return <Pressable accessibilityRole="button" accessibilityLabel={'View services in ' + area + ', ' + city.name} onPress={onPress} disabled={loading} style={({ pressed }) => [styles.card, ui.shadow, appearance.card, pressed && ui.pressed]}>
    <View style={[styles.cardClip, recent && { aspectRatio: 2.35 }]}>
      <ServiceImage uri={uri} style={StyleSheet.absoluteFill} fallback={<LinearGradient colors={['#99DFDC', '#389EA4', '#0F5E66']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, styles.placeholder]}><MaterialCommunityIcons name="city-variant-outline" size={96} color="rgba(255,255,255,0.45)" /></LinearGradient>} />
      <LinearGradient colors={['transparent', 'rgba(4,31,36,0.2)', 'rgba(2,24,28,0.88)']} locations={[0, 0.42, 1]} style={StyleSheet.absoluteFill} />
      {recent ? <View style={styles.recentBadge}><Text style={styles.recentBadgeText}>RECENT</Text></View> : null}
      <View style={styles.cardFooter}>
        <View style={styles.pinBubble}><MaterialCommunityIcons name="map-marker" size={18} color="#FFFFFF" /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.areaName} numberOfLines={1}>{area}</Text>
          <Text style={styles.areaDetail} numberOfLines={1}>{city.name}, {city.state}</Text>
        </View>
        <View style={styles.arrow}>{loading ? <ActivityIndicator color="#005F5E" /> : <MaterialCommunityIcons name="arrow-right" size={20} color="#005F5E" />}</View>
      </View>
    </View>
  </Pressable>;
};

const styles = createThemedStyles((c) => ({
  content: { paddingHorizontal: 16 },
  heroBanner: {
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    overflow: 'hidden',
    position: 'relative',
    shadowColor: '#003736',
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  heroGloss: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: '55%',
  },
  heroLeft: {
    flex: 1,
    gap: 6,
  },
  heroBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  heroBadgeText: {
    color: '#CCFBF1',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  heroHeadline: {
    color: '#FFFFFF',
    fontSize: 19,
    lineHeight: 22,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  trustRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 2,
  },
  trustPill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  trustPillText: {
    color: '#F0FDFA',
    fontSize: 9.5,
    fontWeight: '700',
  },
  heroCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 9,
    shadowColor: '#000000',
    shadowOpacity: 0.14,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  heroCtaText: {
    color: '#005F5E',
    fontSize: 12,
    fontWeight: '800',
  },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 11, gap: 10 },
  sectionTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionIconTeal: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#CCFBF1', alignItems: 'center', justifyContent: 'center' },
  sectionIconBlue: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#E0F2FE', alignItems: 'center', justifyContent: 'center' },
  card: { width: '100%', borderRadius: 20, marginBottom: 14, backgroundColor: c.primaryLight, borderWidth: 1, borderColor: c.cardBorder },
  cardClip: { width: '100%', overflow: 'hidden', borderRadius: 19, aspectRatio: 2.55 },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  recentBadge: { position: 'absolute', top: 10, left: 10, backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  recentBadgeText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5, color: '#005F5E' },
  cardFooter: { position: 'absolute', bottom: 12, left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  pinBubble: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.2)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', alignItems: 'center', justifyContent: 'center' },
  areaName: { fontSize: 18, fontWeight: '800', color: '#FFFFFF', lineHeight: 22 },
  areaDetail: { fontSize: 11.5, color: 'rgba(255,255,255,0.88)', marginTop: 1 },
  arrow: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  benefitsStrip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, paddingVertical: 12, paddingHorizontal: 10, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  benefitItem: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  benefitText: { fontSize: 10.5, fontWeight: '700', color: c.text },
  benefitDivider: { width: 1, height: 18, backgroundColor: c.border },
}));
