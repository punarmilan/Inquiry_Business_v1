import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useCursorList } from '../../hooks/useCursorList';
import { PaginationFooter } from '../../components/PaginationFooter';
import React, { useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, Linking, Pressable, Share, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { DynamicRenderer } from '../../components/DynamicRenderer';
import { useUIPage } from '../../hooks/useUIPage';
import { ScreenContainer } from '../../components/ScreenContainer';
import { ProviderListSkeleton } from '../../components/SkeletonPresets';
import { listServiceProviders } from '../../services/api';
import type { ServiceProvider } from '../../types/hyperlocal';
import type { ServicesStackParamList } from '../../navigation/types';
import { ServiceHeader, ServiceImage, ServiceSearch, serviceColors as colors, ui } from './ServiceUI';
import type { ServiceIconName } from './ServiceUI';
import { theme, createThemedStyles } from '../../theme';

type Props = NativeStackScreenProps<ServicesStackParamList, 'ServiceProviders'>;
const normalize = (value: string) => value.trim().toLocaleLowerCase('en-IN');
const digits = (value?: string) => String(value || '').replace(/\D/g, '');
const whatsappDigits = (value?: string) => { const clean = digits(value); return clean.length === 10 ? '91' + clean : clean; };

export const ServiceProvidersScreen: React.FC<Props> = ({ route, navigation }) => {
  const [search, setSearch] = useState('');
  const settledSearch = useDebouncedValue(search.trim());
  const appearance = useUIPage('serviceProviders');
  const insets = useSafeAreaInsets();
  const { cityId, categoryId, categoryName, locality } = route.params;
  const page = useCursorList<ServiceProvider>('/services/providers', undefined, { cityId, categoryId, locality, search: settledSearch });
  const { items: providers, loading, error, refresh: load } = page;
  const visible = useMemo(() => providers.filter((provider) => normalize(provider.name + ' ' + (provider.serviceAreas?.join(' ') || '')).includes(normalize(search))), [providers, search]);
  const call = async (provider: ServiceProvider) => {
    const number = digits(provider.phone);
    if (!number) return Alert.alert('Call unavailable', 'This provider has not added a phone number.');
    try { await Linking.openURL('tel:' + (provider.phone?.startsWith('+') ? '+' : '') + number); }
    catch { Alert.alert('Call unavailable', 'Could not open the phone dialer.'); }
  };
  const whatsapp = async (provider: ServiceProvider) => {
    const number = whatsappDigits(provider.whatsapp);
    if (!number) return Alert.alert('WhatsApp unavailable', 'This provider has not added a WhatsApp number.');
    try { await Linking.openURL('https://wa.me/' + number + '?text=' + encodeURIComponent('Hi, I am looking for ' + categoryName + ' in ' + locality + '.')); }
    catch { Alert.alert('WhatsApp unavailable', 'Could not open WhatsApp.'); }
  };
  const share = async (provider: ServiceProvider) => {
    try { await Share.share({ message: [provider.name + ' - ' + categoryName, provider.phone ? 'Call: ' + provider.phone : '', provider.whatsapp ? 'WhatsApp: ' + provider.whatsapp : '', 'Area: ' + locality + ', ' + route.params.cityName].filter(Boolean).join('\n') }); }
    catch { Alert.alert('Share unavailable', 'Could not open the share sheet. Please try again.'); }
  };
  const cooling = /\bac\b|air condition/i.test(categoryName);

  return <ScreenContainer edges={['left', 'right']} dynamicBackgroundColor={appearance.backgroundColor}>
    <ServiceHeader iconColor={appearance.option('iconTone') !== 'default' ? appearance.iconColor : undefined} style={appearance.header} titleStyle={appearance.title} locationStyle={appearance.selector} title={categoryName} subtitle={locality} onBack={navigation.goBack} compact plain />
    <ServiceSearch style={appearance.selector} value={search} onChangeText={setSearch} placeholder="Search providers" plain />
    <FlatList onEndReached={page.loadMore} onEndReachedThreshold={0.4} data={visible} keyExtractor={(item) => item._id} contentContainerStyle={[styles.content, appearance.content, { paddingBottom: 108 + insets.bottom }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" refreshing={loading} onRefresh={load}
      ListHeaderComponent={<>
        <DynamicRenderer pageKey="serviceProviders" slot="beforeContent" />
        <LinearGradient colors={['#005F5E', '#0F766E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.banner}>
          <View style={styles.bannerIcon}><MaterialCommunityIcons name="shield-check" size={22} color="#CCFBF1" /></View>
          <View style={styles.bannerCopy}>
            <Text style={styles.bannerTitle}>{cooling ? 'Stay Cool, Stay Comfortable' : 'Find Help, Close to Home'}</Text>
            <Text style={styles.bannerText}>{cooling ? 'Local AC service professionals' : categoryName + ' providers'} in {locality}</Text>
          </View>
        </LinearGradient>
        {error ? <View style={ui.empty}><Text style={ui.emptyText}>{error}</Text><Pressable onPress={load} style={ui.pill}><Text style={ui.pillText}>Retry</Text></Pressable></View> : null}
      </>}
      renderItem={({ item }) => <ProviderCard appearance={appearance} provider={item} categoryName={categoryName} locality={locality} onCall={() => void call(item)} onWhatsapp={() => void whatsapp(item)} onShare={() => void share(item)} />}
      ListFooterComponent={<><PaginationFooter {...page} /><DynamicRenderer pageKey="serviceProviders" slot="afterContent" /></>}
      ListEmptyComponent={loading ? <ProviderListSkeleton count={3} /> : !error ? <View style={ui.empty}><MaterialCommunityIcons name="account-search-outline" size={46} color={colors.teal} /><Text style={styles.emptyTitle}>No provider found</Text><Text style={ui.emptyText}>{appearance.copy('emptyMessage', search ? 'Try another name or area.' : 'Providers for this service will appear here when added.')}</Text></View> : null}
    />
  </ScreenContainer>;
};

const ProviderCard = ({ provider, categoryName, locality, onCall, onWhatsapp, onShare, appearance }: { appearance: ReturnType<typeof useUIPage>; provider: ServiceProvider; categoryName: string; locality: string; onCall: () => void; onWhatsapp: () => void; onShare: () => void }) => {
  const initials = provider.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  const rated = Number.isFinite(provider.ratingAverage) && provider.ratingCount > 0;
  const available = provider.availability === 'available';
  return <View style={[styles.card, appearance.card, appearance.option('providerVariant') === 'compact' && { padding: 12 }]}>
    <View style={styles.identity}>
      <View style={styles.avatarRing}>
        <ServiceImage uri={provider.photoUrl} style={styles.photo} fallback={<View style={[styles.photo, styles.initialsCircle]}><Text style={styles.initials}>{initials}</Text></View>} />
        {available ? <View accessibilityLabel="Available" style={styles.availableDot} /> : null}
      </View>
      <View style={styles.identityCopy}>
        <View style={styles.nameRow}>
          <Text style={styles.name}>{provider.name}</Text>
          {rated ? <View style={styles.rating}><MaterialCommunityIcons name="star" size={13} color="#D97706" /><Text style={styles.ratingValue}>{provider.ratingAverage.toFixed(1)}<Text style={styles.ratingCount}> ({provider.ratingCount})</Text></Text></View> : null}
        </View>
        <Text style={styles.category}>{categoryName}</Text>
        <View style={styles.areaLine}><MaterialCommunityIcons name="map-marker-outline" size={14} color={theme.colors.textMuted} /><Text style={styles.areaText}>Home Visit Available in {locality}</Text></View>
        {provider.verificationStatus === 'verified' ? <View accessibilityLabel="Verified provider" style={styles.verifiedBadge}><MaterialCommunityIcons name="check-decagram" size={13} color="#0F766E" /><Text style={styles.verifiedText}>Verified provider</Text></View> : null}
      </View>
    </View>
    <Text style={styles.description}>Local {categoryName.toLowerCase()} professional available for service in your area.</Text>
    <View style={styles.actions}>
      <ContactButton icon="phone-outline" label="Call" tone="primary" onPress={onCall} disabled={!digits(provider.phone)} />
      <ContactButton icon="whatsapp" label="WhatsApp" tone="whatsapp" onPress={onWhatsapp} disabled={!whatsappDigits(provider.whatsapp)} />
      <ContactButton icon="share-variant-outline" label="Share" tone="neutral" onPress={onShare} />
    </View>
  </View>;
};
const ContactButton = ({ icon, label, onPress, disabled, tone = 'neutral' }: { icon: ServiceIconName; label: string; onPress: () => void; disabled?: boolean; tone?: 'primary' | 'whatsapp' | 'neutral' }) => {
  const iconColor = tone === 'primary' ? '#FFFFFF' : tone === 'whatsapp' ? '#15803D' : theme.colors.text;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.action, tone === 'primary' && styles.actionPrimary, tone === 'whatsapp' && styles.actionWhatsapp, disabled && { opacity: 0.38 }, pressed && ui.pressed]}>
    <MaterialCommunityIcons name={icon} size={17} color={iconColor} />
    <Text style={[styles.actionLabel, tone === 'primary' && styles.actionLabelPrimary, tone === 'whatsapp' && styles.actionLabelWhatsapp]}>{label}</Text>
  </Pressable>;
};

const styles = createThemedStyles((c) => ({
  content: { paddingHorizontal: 16 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 15, paddingVertical: 14, borderRadius: 18, marginBottom: 14, minHeight: 68, shadowColor: '#003736', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
  bannerIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  bannerCopy: { flex: 1, minWidth: 0 },
  bannerTitle: { fontSize: 15, lineHeight: 19, fontWeight: '800', color: '#FFFFFF' },
  bannerText: { fontSize: 11.5, lineHeight: 15, color: '#CCFBF1', marginTop: 2 },
  card: { backgroundColor: c.surface, borderRadius: 20, padding: 15, marginBottom: 12, borderWidth: 1, borderColor: c.border, shadowColor: '#003736', shadowOpacity: 0.08, shadowRadius: 7, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  identity: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  avatarRing: { position: 'relative' },
  photo: { width: 64, height: 64, borderRadius: 32 },
  initialsCircle: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#CCFBF1' },
  initials: { fontSize: 22, fontWeight: '800', color: '#005F5E' },
  availableDot: { position: 'absolute', width: 15, height: 15, borderRadius: 8, backgroundColor: '#22C55E', right: 1, bottom: 2, borderWidth: 2.5, borderColor: c.surface },
  identityCopy: { flex: 1 },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  name: { flexGrow: 1, flexShrink: 1, flexBasis: 130, fontSize: 16.5, lineHeight: 21, fontWeight: '800', color: c.text },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#FEF3C7', paddingHorizontal: 7, paddingVertical: 2.5, borderRadius: 999 },
  ratingValue: { fontSize: 11.5, fontWeight: '800', color: '#92400E' },
  ratingCount: { fontSize: 10, color: '#B45309', fontWeight: '600' },
  category: { fontSize: 12.5, fontWeight: '600', color: c.primaryDark, lineHeight: 17, marginTop: 2 },
  areaLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 3, marginTop: 3 },
  areaText: { flex: 1, fontSize: 11.5, lineHeight: 16, color: c.textMuted },
  verifiedBadge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, marginTop: 6, backgroundColor: '#ECFDF5', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  verifiedText: { color: '#0F766E', fontSize: 10.5, fontWeight: '700' },
  description: { fontSize: 12.5, color: c.textSecondary, lineHeight: 17, marginTop: 12 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: c.divider, marginTop: 12, paddingTop: 11 },
  action: { flex: 1, minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 6, borderRadius: 999, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  actionPrimary: { backgroundColor: '#005F5E', borderColor: '#005F5E' },
  actionWhatsapp: { backgroundColor: '#DCFCE7', borderColor: '#86EFAC' },
  actionLabel: { fontSize: 12, fontWeight: '700', color: c.text, flexShrink: 1 },
  actionLabelPrimary: { color: '#FFFFFF' },
  actionLabelWhatsapp: { color: '#15803D' },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
}));
