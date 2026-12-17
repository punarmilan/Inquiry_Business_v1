import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ChevronRight, Siren, X } from 'lucide-react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { DynamicRenderer } from '../../components/DynamicRenderer';
import { useUIPage } from '../../hooks/useUIPage';
import { ScreenContainer } from '../../components/ScreenContainer';
import { CategoryListSkeleton } from '../../components/SkeletonPresets';
import { listServiceCategories } from '../../services/api';
import type { ServiceCategory } from '../../types/hyperlocal';
import type { ServicesStackParamList } from '../../navigation/types';
import { ServiceHeader, ServiceSearch, isEmergencyCategory, safeIcon, serviceColors as colors, ui } from './ServiceUI';
import { theme, createThemedStyles } from '../../theme';

const TONES = [
  { ink: '#008A96', light: '#E0F8FA' }, { ink: '#DE2046', light: '#FFE9EF' },
  { ink: '#D7A400', light: '#FFF8DC' }, { ink: '#098F50', light: '#E4FAE7' },
  { ink: '#8555CE', light: '#F0EAFF' }, { ink: '#D57836', light: '#FFF0E4' },
];
const getCategoryTone = (name: string) => {
  if (/ambulance|fire brigade|police/i.test(name)) return TONES[1];
  if (/electric|gas/i.test(name)) return TONES[2];
  if (/animal|gard|yoga|snake/i.test(name)) return TONES[3];
  if (/\bac\b|plumb|water/i.test(name)) return TONES[0];
  return TONES[[...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % TONES.length];
};

type Props = NativeStackScreenProps<ServicesStackParamList, 'ServiceCategories'>;
const normalize = (value: string) => value.trim().toLocaleLowerCase('en-IN');

export const ServiceCategoriesScreen: React.FC<Props> = ({ route, navigation }) => {
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [emergencyOnly, setEmergencyOnly] = useState(false);
  const appearance = useUIPage('serviceCategories');
  const insets = useSafeAreaInsets();
  const load = useCallback(async () => {
    setLoading(true);
    try { const response = await listServiceCategories(route.params.cityId); setCategories(response.data || []); setError(response.comingSoon ? response.message || 'Services are not available in this city yet.' : ''); }
    catch { setError('Could not load services. Tap Retry or pull down to refresh.'); }
    finally { setLoading(false); }
  }, [route.params.cityId]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const visibleCategories = useMemo(() => categories.filter((category) => (!emergencyOnly || isEmergencyCategory(category.name)) && normalize(category.name + ' ' + (category.description || '')).includes(normalize(search))), [categories, search, emergencyOnly]);

  const columns = appearance.option('categoryLayout') === 'twoColumns' ? 2 : appearance.option('categoryLayout') === 'threeColumns' ? 3 : 1;
  return <ScreenContainer edges={['left', 'right']} dynamicBackgroundColor={appearance.backgroundColor}>
    <ServiceHeader iconColor={appearance.option('iconTone') !== 'default' ? appearance.iconColor : undefined} style={appearance.header} titleStyle={appearance.title} locationStyle={appearance.selector} title={route.params.locality} subtitle={route.params.cityName} onBack={navigation.goBack} icon="map-marker-radius" onAction={() => navigation.navigate('ServicesHome')} plain />
    <ServiceSearch style={appearance.selector} value={search} onChangeText={setSearch} placeholder="Search services you are looking for" plain />
    <FlatList key={columns} numColumns={columns} columnWrapperStyle={columns > 1 ? { gap: 10 } : undefined} data={visibleCategories} keyExtractor={(item) => item._id} contentContainerStyle={[styles.content, appearance.content, { paddingBottom: 108 + insets.bottom }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" refreshing={loading} onRefresh={load}
      ListHeaderComponent={<>
        <DynamicRenderer pageKey="serviceCategories" slot="beforeContent" />
        <Pressable accessibilityRole="button" accessibilityLabel={emergencyOnly ? 'Show all services' : 'Show local emergency contacts'} onPress={() => { setEmergencyOnly(!emergencyOnly); setSearch(''); }} style={({ pressed }) => [styles.emergency, emergencyOnly && styles.emergencyActive, pressed && styles.pressed]}>
          <View style={styles.emergencyIconWrap}><Siren size={22} color="#DC2626" strokeWidth={2} /></View>
          <View style={styles.emergencyCopy}>
            <Text style={styles.emergencyTitle}>Local Emergency Contacts</Text>
            <Text style={styles.emergencyText}>Ambulance, Fire Brigade, Police…</Text>
          </View>
          <View style={styles.emergencyAction}>
            {emergencyOnly ? <X size={16} color="#DC2626" strokeWidth={2.2} /> : <ChevronRight size={17} color="#DC2626" strokeWidth={2.2} />}
          </View>
        </Pressable>
        <View style={styles.sectionRow}>
          <View style={styles.sectionTitleGroup}>
            <View style={styles.sectionDot}><MaterialCommunityIcons name={emergencyOnly ? 'alert-circle' : 'wrench'} size={14} color="#FFFFFF" /></View>
            <Text style={ui.sectionTitle}>{emergencyOnly ? 'Emergency Contacts' : 'Services'}</Text>
          </View>
          {emergencyOnly ? <Pressable onPress={() => setEmergencyOnly(false)} style={ui.pill}><Text style={ui.pillText}>Show all</Text></Pressable> : <Text style={styles.countText}>{visibleCategories.length ? `${visibleCategories.length} categories` : ''}</Text>}
        </View>
        {error ? <View style={ui.empty}><Text style={ui.emptyText}>{error}</Text><Pressable onPress={load} style={ui.pill}><Text style={ui.pillText}>Retry</Text></Pressable></View> : null}
      </>}
      renderItem={({ item: category }) => {
        const pal = getCategoryTone(category.name);
        return <Pressable
          accessibilityRole="button"
          accessibilityLabel={'View ' + category.name + ' providers'}
          onPress={() => navigation.navigate('ServiceProviders', { cityId: route.params.cityId, cityName: route.params.cityName, locality: route.params.locality, categoryId: category._id, categoryName: category.name })}
          style={({ pressed }) => [
            columns > 1 ? styles.categoryTile : styles.categoryRow,
            appearance.card,
            pressed && styles.pressed,
          ]}
        >
          <View style={[styles.iconWell, { backgroundColor: pal.light }]}>
            <MaterialCommunityIcons name={safeIcon(category.icon)} size={columns > 1 ? 25 : 22} color={pal.ink} />
          </View>
          <View style={columns > 1 ? styles.tileCopy : styles.rowCopy}>
            <Text style={columns > 1 ? styles.tileName : styles.categoryName} numberOfLines={columns > 1 ? 2 : 1}>{category.name}</Text>
            {category.basePrice > 0 ? <Text style={styles.priceHint} numberOfLines={1}>{`Starts at ₹${Math.floor(category.basePrice)}`}</Text> : null}
          </View>
          {columns === 1 ? (
            <View style={styles.chevronPill}>
              <ChevronRight size={17} color={theme.colors.primaryDark} strokeWidth={2.2} />
            </View>
          ) : null}
        </Pressable>;
      }}
      ListFooterComponent={<DynamicRenderer pageKey="serviceCategories" slot="afterContent" />}
      ListEmptyComponent={loading ? <CategoryListSkeleton count={6} /> : !error ? <View style={ui.empty}><Text style={ui.emptyText}>{appearance.copy('emptyMessage', emergencyOnly ? 'No emergency contacts have been added for this city yet.' : 'No services match your search.')}</Text></View> : null}
    />
  </ScreenContainer>;
};

const styles = createThemedStyles((c) => ({
  content: { paddingHorizontal: 16 },
  emergency: { minHeight: 68, borderRadius: 18, borderWidth: 1, borderColor: '#FECACA', backgroundColor: '#FEF2F2', flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  emergencyActive: { borderColor: '#DC2626', backgroundColor: '#FEE2E2' },
  emergencyIconWrap: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#FEE2E2', alignItems: 'center', justifyContent: 'center' },
  emergencyCopy: { flex: 1, minWidth: 0 },
  emergencyTitle: { fontSize: 14.5, lineHeight: 19, fontWeight: '800', color: '#991B1B' },
  emergencyText: { fontSize: 11.5, lineHeight: 15, color: '#B91C1C', marginTop: 1 },
  emergencyAction: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  sectionRow: { marginTop: 18, marginBottom: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#005F5E', alignItems: 'center', justifyContent: 'center' },
  countText: { fontSize: 11.5, fontWeight: '600', color: c.textMuted },
  categoryRow: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 16, marginBottom: 10, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, shadowColor: '#003736', shadowOpacity: 0.06, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  categoryTile: { flex: 1, minHeight: 118, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 14, borderRadius: 16, marginBottom: 10, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, shadowColor: '#003736', shadowOpacity: 0.06, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  iconWell: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  rowCopy: { flex: 1, minWidth: 0, gap: 2 },
  tileCopy: { alignItems: 'center', gap: 2 },
  categoryName: { fontSize: 14.5, lineHeight: 19, fontWeight: '700', color: c.text },
  tileName: { fontSize: 12.5, lineHeight: 16, fontWeight: '700', color: c.text, textAlign: 'center' },
  priceHint: { fontSize: 11, lineHeight: 14, fontWeight: '600', color: c.textSecondary },
  chevronPill: { width: 28, height: 28, borderRadius: 14, backgroundColor: c.primaryLight, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8 },
}));
