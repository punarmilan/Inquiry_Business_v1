import { Reveal, TrendingFlame } from '../../components/HomeMotion';
import { homeSeason } from '../../utils/homeSeason';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ScreenContainer } from '../../components/ScreenContainer';
import { OfferGridSkeleton } from '../../components/SkeletonPresets';
import { HyperlocalHeader } from '../../components/HyperlocalHeader';
import { CityPickerModal } from '../../components/CityPickerModal';
import { OfferCard } from '../../components/OfferCard';
import { DynamicRenderer } from '../../components/DynamicRenderer';
import { UIHomeBanner } from '../../components/UIHomeBanner';
import { StudioBanner } from '../../components/studio/StudioBanner';
import { executeStudioAction, type StudioActionHandlers } from '../../services/studioActions';
import type { StudioAction, StudioBannerPlacement } from '../../types/uiStudio';
import { homeCards, homeCopy } from '../../utils/uiHome';
import type { UIHomeCard } from '../../types/dynamicUI';
import { useUIConfig } from '../../hooks/useUIConfig';
import type { UIActions, UIBusinessData } from '../../components/ComponentRegistry';
import { useHyperlocalLocation } from '../../hooks/useHyperlocalLocation';
import { getHomeShowcase, listNearbyOffers, listSavedOffers, listServiceCategories, toggleSavedOffer } from '../../services/api';
import type { HomeShowcaseBanner } from '../../services/api';
import type { Offer, ServiceCategory } from '../../types/hyperlocal';
import type { MainTabParamList, OffersStackParamList } from '../../navigation/types';
import { useApp } from '../../context/AppContext';
import { optimizeCloudinaryUrl } from '../../utils/mediaUrl';
import { offerCategories } from './OfferUI';
import { HomeCampaign } from './HomeCampaign';
import { openHomeLink } from '../../services/homeLinks';
import { showTabBar } from '../../navigation/hideTabBarOnScroll';
import { theme, createThemedStyles } from '../../theme';
import type { TranslationKey } from '../../i18n/translations';

type Props = NativeStackScreenProps<OffersStackParamList, 'OffersHome'>;
type RadiusKm = number;
type FeedFilter = 'all' | 'popular' | 'offers' | 'nearby';
const NEARBY_KM = 5;
const BIG_DISCOUNT = 30;

const MORE_LOCAL_DEALS_PHOTO = require('../../../assets/reference-home/more-local-deals.png');
const BANNER_MARGIN = 14;

const FALLBACK_LOCAL_SERVICES: Array<{ key: string; name: string; basePrice: number; unit: string; icon: React.ComponentProps<typeof MaterialCommunityIcons>['name']; tint: string; iconColor: string; badge: string; badgeBg: string; badgeIcon: React.ComponentProps<typeof MaterialCommunityIcons>['name'] }> = [
  { key: 'ac-repair', name: 'AC Repair & Service', basePrice: 499, unit: 'Doorstep visit', icon: 'air-conditioner', tint: '#E0F2FE', iconColor: '#0369A1', badge: 'Verified', badgeBg: '#0F766E', badgeIcon: 'check-decagram' },
  { key: 'home-clean', name: 'Home Cleaning', basePrice: 299, unit: 'Same-day slot', icon: 'spray-bottle', tint: '#DCFCE7', iconColor: '#15803D', badge: 'Popular', badgeBg: '#2563EB', badgeIcon: 'lightning-bolt' },
];

// Feed ordering. 'Top Offers' ranks by discount, 'This Week' by newest, and
// 'Near You' by distance when the API returned one.
const sortTabs = ['topOffers', 'thisWeek', 'sortNearYou'] as const;
type SortTab = typeof sortTabs[number];

const filterCategories = offerCategories;

export const OffersHomeScreen: React.FC<Props> = ({ navigation }) => {
  const { accessToken, currentUser, unreadNotificationCount, t, themeMode, hasApprovedBusiness } = useApp();
  const isDark = themeMode === 'dark';
  const { refresh: refreshUI, state: uiState, locale: uiLocale = 'en' } = useUIConfig();
  const managedHome = useMemo(() => uiState?.config.enabled && !uiState.config.useNativeFallback ? homeCards(uiState.config.base.pages.offersHome) : [], [uiState?.config]);
  const homeControlled = managedHome.length > 0;
  const topBanner = managedHome.find(({ props }) =>
    props.placement === 'aboveTrending' && !(props.media === 'bundled' && props.bundled === 'support')
  );
  const bottomBanner = managedHome.find(card => card.props.placement === 'belowTrending');
  const trendingSettings = managedHome.find(card => card.props.placement === 'trending');
  const feedTabs = uiState?.config.enabled && !uiState.config.useNativeFallback ? uiState.config.base.pages.offersHome.feedTabs : undefined;
  const studio = uiState?.config.enabled && !uiState.config.useNativeFallback ? uiState.config.base.pages.offersHome.studio : undefined;
  const showTrending = !homeControlled || Boolean(trendingSettings && !trendingSettings.hidden);
  const locationState = useHyperlocalLocation();
  const { width: windowWidth } = useWindowDimensions();
  const gridCardWidth = Math.max(130, (windowWidth - 28 - 10) / 2);
  const bannerWidth = windowWidth - BANNER_MARGIN * 2;
  const [offers, setOffers] = useState<Offer[]>([]);
  const [serviceCategories, setServiceCategories] = useState<ServiceCategory[]>([]);
  const serviceCatRequestId = useRef(0);
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [radiusKm, setRadiusKm] = useState<RadiusKm>(10);
  const [draftCategory, setDraftCategory] = useState('All');
  const [draftRadiusKm, setDraftRadiusKm] = useState<RadiusKm>(10);
  const [draftRadiusInput, setDraftRadiusInput] = useState('10');
  const [filterVisible, setFilterVisible] = useState(false);
  const [quickFilter, setQuickFilter] = useState<'all' | 'deals' | 'budget'>('all');
  const budgetOnly = quickFilter === 'budget';
  const [sortTab, setSortTab] = useState<SortTab>('topOffers');
  const [feedFilter, setFeedFilter] = useState<FeedFilter>('all');
  const selectedTab = feedTabs?.[feedFilter];
  const selectedStudioTab = studio?.tabs?.[feedFilter];
  const season = homeSeason(selectedStudioTab?.backgroundThemeColor ?? selectedTab?.color ?? trendingSettings?.style?.backgroundColor);
  const allStudioBanners = useMemo(() => [...(studio?.globalBanner ?? []), ...(selectedStudioTab?.banners ?? [])].filter(b => !b.hidden), [studio?.globalBanner, selectedStudioTab?.banners]);
  const bannersAt = (placement: StudioBannerPlacement) => {
    const items = allStudioBanners.filter(b => b.placement === placement);
    if (!items.length) return null;
    return items.map(banner => <StudioBanner key={banner.id} banner={banner} locale={uiLocale} width={windowWidth} active={!pastCampaign} onAction={handleStudioAction} />);
  };
  const [homeShowcase, setHomeShowcase] = useState<{ configured: boolean; banner: HomeShowcaseBanner | null; trendingOffers: Offer[] } | null>(null);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const savedRequestId = useRef(0);
  const savingIds = useRef(new Set<string>());
  const [loading, setLoading] = useState(false);
  const moreInFlight = useRef(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [comingSoon, setComingSoon] = useState(false);
  const [error, setError] = useState('');
  const nextCursor = useRef<string | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const requestId = useRef(0);
  const showcaseRequestId = useRef(0);
  const showcaseLocationKey = useRef('');
  const scrollRef = useRef<ScrollView>(null);
  const campaign = useRef({ bottom: Infinity, offset: 0, past: false });
  const [pastCampaign, setPastCampaign] = useState(false);
  const syncCampaign = () => {
    const position = campaign.current;
    const past = position.offset >= position.bottom;
    if (past !== position.past) {
      position.past = past;
      setPastCampaign(past);
    }
  };
  const searchRef = useRef<TextInput>(null);

  useFocusEffect(useCallback(() => {
    const current = ++savedRequestId.current;
    let active = true;
    if (!accessToken) setSavedIds([]);
    else void listSavedOffers(accessToken).then(result => {
      if (active && current === savedRequestId.current) setSavedIds(result.data.map(offer => offer._id));
    }).catch(() => {});
    return () => { active = false; };
  }, [accessToken]));

  useFocusEffect(useCallback(() => {
    const cityId = locationState.location?.city?._id;
    const current = ++serviceCatRequestId.current;
    let active = true;
    if (!cityId || typeof listServiceCategories !== 'function') {
      if (!cityId) setServiceCategories([]);
      return () => { active = false; };
    }
    void listServiceCategories(cityId).then(result => {
      if (active && current === serviceCatRequestId.current) {
        setServiceCategories(Array.isArray(result.data) ? result.data : []);
      }
    }).catch(() => {
      // Keep any previously loaded categories during transient network errors.
    });
    return () => { active = false; };
  }, [locationState.location?.city?._id]));

  const loadHomeShowcase = useCallback(async () => {
    if (!locationState.location) {
      showcaseRequestId.current += 1;
      showcaseLocationKey.current = '';
      setHomeShowcase(null);
      return;
    }
    const locationKey = `${locationState.location.latitude},${locationState.location.longitude},${locationState.location.city?._id || ''}`;
    if (showcaseLocationKey.current !== locationKey) {
      showcaseLocationKey.current = locationKey;
      setHomeShowcase(null);
    }
    const currentRequest = ++showcaseRequestId.current;
    try {
      const result = await getHomeShowcase({
        latitude: locationState.location.latitude,
        longitude: locationState.location.longitude,
        cityId: locationState.location.city?._id,
        radiusKm,
      });
      if (currentRequest === showcaseRequestId.current) setHomeShowcase({ configured: result.configured, banner: result.banner, trendingOffers: result.trendingOffers });
    } catch {
      // Keep the last successful showcase during a transient network failure.
    }
  }, [locationState.location, radiusKm]);

  useFocusEffect(useCallback(() => {
    loadHomeShowcase();
    const refresh = setInterval(loadHomeShowcase, 60_000);
    return () => { clearInterval(refresh); showcaseRequestId.current += 1; };
  }, [loadHomeShowcase]));

  const load = useCallback(async () => {
    if (!locationState.location) { setRefreshing(false); return; }
    const currentRequest = ++requestId.current;
    moreInFlight.current = false; setLoadingMore(false);
    setLoading(true);
    setError('');
    try {
      const response = await listNearbyOffers({
        latitude: locationState.location.latitude,
        longitude: locationState.location.longitude,
        cityId: locationState.location.city?._id,
        radiusKm,
        category: category === 'All' ? undefined : category,
        search: search || undefined,
        paginationMode: 'cursor',
        page: 1,
        limit: 40,
      });
      if (currentRequest !== requestId.current) return;
      setOffers(response.data);
      setComingSoon(response.comingSoon);
      setPage(1);
      nextCursor.current = response.pagination.nextCursor || undefined;
      setHasMore(!!response.pagination.hasMore);
    } catch (e: any) {
      if (currentRequest === requestId.current) { setOffers([]); setError(e.message || 'Could not load offers. Please try again.'); setHasMore(false); }
    } finally {
      if (currentRequest === requestId.current) { setLoading(false); setRefreshing(false); }
    }
  }, [category, locationState.location, radiusKm, search]);

  useFocusEffect(useCallback(() => { const timer = setTimeout(load, 300); return () => { clearTimeout(timer); requestId.current += 1; }; }, [load]));

  // The feed keeps paging in more offers for the current location as the user
  // reaches the end of the horizontal list, instead of stopping at the first
  // page's 40 results.
  const loadMore = useCallback(async () => {
    if (moreInFlight.current || !hasMore || loadingMore || loading || !locationState.location) return;
    const currentRequest = requestId.current;
    const nextPage = page + 1;
    moreInFlight.current = true;
    setLoadingMore(true);
    try {
      const response = await listNearbyOffers({
        latitude: locationState.location.latitude,
        longitude: locationState.location.longitude,
        cityId: locationState.location.city?._id,
        radiusKm,
        category: category === 'All' ? undefined : category,
        search: search || undefined,
        paginationMode: 'cursor',
        cursor: nextCursor.current,
        page: nextPage,
        limit: 40,
      });
      if (currentRequest !== requestId.current) return;
      setOffers((prev) => {
        const seen = new Set(prev.map((offer) => offer._id));
        return [...prev, ...response.data.filter((offer) => !seen.has(offer._id))];
      });
      setPage(nextPage);
      nextCursor.current = response.pagination.nextCursor || undefined;
      setHasMore(!!response.pagination.hasMore);
    } catch {
      // Leave hasMore as-is — scrolling to the end again will just retry.
    } finally {
      if (currentRequest === requestId.current) { moreInFlight.current = false; setLoadingMore(false); }
    }
  }, [category, hasMore, loading, loadingMore, locationState.location, page, radiusKm, search]);

  const onFeedScroll = (event: { nativeEvent: { contentOffset: { y: number }; layoutMeasurement: { height: number }; contentSize: { height: number } } }) => {
    const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
    campaign.current.offset = contentOffset.y;
    syncCampaign();
    if (homeShowcase?.configured && !hasFeedFilters) return;
    if (contentOffset.y + layoutMeasurement.height >= contentSize.height - 260) loadMore();
  };

  const save = async (offerId: string) => {
    if (!accessToken || savingIds.current.has(offerId)) return;
    savingIds.current.add(offerId);
    savedRequestId.current += 1;
    const wasSaved = savedIds.includes(offerId);
    // Flip the heart immediately, then reconcile with whatever the server says.
    setSavedIds((ids) => ids.includes(offerId) ? ids.filter((id) => id !== offerId) : [...ids, offerId]);
    const result = await toggleSavedOffer(accessToken, offerId).catch(() => null);
    const saved = result ? result.saved : wasSaved;
    setSavedIds((ids) => saved ? [...ids.filter((id) => id !== offerId), offerId] : ids.filter((id) => id !== offerId));
    savingIds.current.delete(offerId);
  };

  const openFilter = () => {
    setDraftCategory(category);
    setDraftRadiusKm(radiusKm);
    setDraftRadiusInput(String(radiusKm));
    setFilterVisible(true);
  };

  const applyFilters = () => {
    const enteredRadius = Number(draftRadiusInput);
    const nextRadius = Number.isFinite(enteredRadius) ? Math.min(25, Math.max(0.1, Number(enteredRadius.toFixed(1)))) : draftRadiusKm;
    setCategory(draftCategory);
    setRadiusKm(nextRadius);
    setFilterVisible(false);
  };

  const resetFilters = () => {
    setDraftCategory('All');
    setDraftRadiusKm(10);
    setDraftRadiusInput('10');
  };

  const updateDraftRadius = (value: number) => {
    const nextRadius = Math.min(25, Math.max(0.1, Number(value.toFixed(1))));
    setDraftRadiusKm(nextRadius);
    setDraftRadiusInput(String(nextRadius));
  };

  const updateDraftRadiusInput = (value: string) => {
    setDraftRadiusInput(value);
    const enteredRadius = Number(value);
    if (Number.isFinite(enteredRadius) && value.trim() !== '') {
      setDraftRadiusKm(Math.min(25, Math.max(0.1, Number(enteredRadius.toFixed(1)))));
    }
  };

  const filterCount = (category !== 'All' ? 1 : 0) + (radiusKm !== 10 ? 1 : 0);
  // Filtering and sorting are both presentational, so they stay client-side and
  // never trigger a refetch.
  const sortedOffers = useMemo(() => {
    const list = offers.filter((offer) => {
      if (quickFilter === 'deals' && offer.discountPercentage < BIG_DISCOUNT) return false;
      if (budgetOnly && offer.offerPrice >= 299) return false;
      if (feedFilter === 'popular') return offer.isFeatured;
      if (feedFilter === 'offers') return offer.discountPercentage >= BIG_DISCOUNT;
      if (feedFilter === 'nearby') return offer.distanceKm != null && offer.distanceKm <= NEARBY_KM;
      return true;
    });
    if (sortTab === 'topOffers') return list.sort((a, b) => b.discountPercentage - a.discountPercentage);
    if (sortTab === 'thisWeek') return list.sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime());
    return list.sort((a, b) => (a.distanceKm ?? Number.POSITIVE_INFINITY) - (b.distanceKm ?? Number.POSITIVE_INFINITY));
  }, [offers, sortTab, feedFilter, budgetOnly, quickFilter]);
  const hasFeedFilters = Boolean(quickFilter !== 'all' || sortTab !== 'topOffers' || search.trim() || category !== 'All' || feedFilter !== 'all');
  const heroOffers = useMemo(() => homeShowcase?.configured && !hasFeedFilters ? homeShowcase.trendingOffers : sortedOffers, [hasFeedFilters, homeShowcase, sortedOffers]);
  const visibleHeroOffers = heroOffers.filter(offer => !managedHome.some(card => card.props.placement === 'offer' && card.props.offerId === offer._id && card.hidden)).slice(0, trendingSettings?.props.limit || 40);
  useFocusEffect(useCallback(() => { showTabBar(); }, []));

  const showUpcoming = (title: TranslationKey) => {
    Alert.alert(t('postStatusUpcoming'), `${t(title)} ${t('postOptionComingSoon')}`);
  };
  const openOffer = (offerId: string) => navigation.navigate('OfferDetails', { offerId, latitude: locationState.location?.latitude, longitude: locationState.location?.longitude });
  const openAllOffers = () => {
    if (!locationState.location) { locationState.setPickerVisible(true); return; }
    navigation.navigate('AllOffers', {
      latitude: locationState.location.latitude,
      longitude: locationState.location.longitude,
      cityId: locationState.location.city?._id,
      locality: locationState.location.locality,
    });
  };
  const openWishlist = () => navigation.getParent<NavigationProp<MainTabParamList>>()?.navigate('MoreTab', { screen: 'SavedOffers' });
  const openProfile = () => navigation.getParent<NavigationProp<MainTabParamList>>()?.navigate('ProfileTab', { screen: 'ProfileMain' });
  const openWallet = () => navigation.getParent<NavigationProp<MainTabParamList>>()?.navigate('ProfileTab', { screen: 'Wallet' });
  const openServiceCategory = (cat: ServiceCategory) => {
    const tabs = navigation.getParent<NavigationProp<MainTabParamList>>();
    if (locationState.location?.city) {
      tabs?.navigate('ServicesTab', {
        screen: 'ServiceProviders',
        params: {
          cityId: locationState.location.city._id,
          cityName: locationState.location.city.name,
          locality: locationState.location.locality || '',
          categoryId: cat._id,
          categoryName: cat.name,
        },
      });
    } else {
      tabs?.navigate('ServicesTab', { screen: 'ServicesHome' });
    }
  };
  // Presentation only: the same APIs, location/search filters, saved state and
  // route gates used by the native homepage remain authoritative.
  const uiActions: UIActions = {
    'offers.openAll': openAllOffers,
    'business.openCenter': () => navigation.getParent<NavigationProp<MainTabParamList>>()?.navigate('MoreTab', { screen: 'BusinessCenter' }),
    'profile.openSettings': () => navigation.getParent<NavigationProp<MainTabParamList>>()?.navigate('ProfileTab', { screen: 'Settings' }),
  };
  const uiData: UIBusinessData = {
    offers: { nearby: sortedOffers, showcase: homeShowcase?.trendingOffers || [] },
    savedOfferIds: savedIds, onOfferPress: openOffer, onOfferSave: (id) => { void save(id); },
  };

  const cityLabel = locationState.location ? `${locationState.location.locality}${locationState.location.city ? `, ${locationState.location.city.name}` : ''}` : t('chooseLocation');
  const openServices = () => navigation.getParent<NavigationProp<MainTabParamList>>()?.navigate('ServicesTab', { screen: 'ServicesHome' });
  const openPost = () => {
    const tabs = navigation.getParent<NavigationProp<MainTabParamList>>();
    if (hasApprovedBusiness) tabs?.navigate('PostTab', { screen: 'PostMenu' });
    else tabs?.navigate('MoreTab', { screen: 'BusinessCenter' });
  };

  const homeAction = (card: UIHomeCard) => {
    if (card.props.homeAction === 'link') { void openHomeLink(card.props.linkUrl, uiLocale); }
    else if (card.props.homeAction === 'post') openPost();
    else if (card.props.homeAction === 'services') openServices();
    else if (card.props.homeAction === 'events') showUpcoming('quickTileEvent');
    else openAllOffers();
  };
  const studioHandlers: StudioActionHandlers = {
    openOffer,
    openBusiness: (businessId) => navigation.navigate('BusinessDetails', { businessId }),
    openService: (categoryId, categoryName) => {
      if (categoryId && categoryName && locationState.location?.city) {
        navigation.getParent<NavigationProp<MainTabParamList>>()?.navigate('ServicesTab', {
          screen: 'ServiceProviders',
          params: { cityId: locationState.location.city._id, cityName: locationState.location.city.name, locality: locationState.location.locality || '', categoryId, categoryName },
        });
      } else openServices();
    },
    openCategory: (cat) => { setCategory(cat); scrollRef.current?.scrollTo({ y: Math.max(0, campaign.current.bottom - 46), animated: true }); },
    openSearch: (q) => { if (q) setSearch(q); searchRef.current?.focus(); },
    openTab: (tab) => {
      if (tab === 'all' || tab === 'popular' || tab === 'offers' || tab === 'nearby') setFeedFilter(tab);
      else if (tab === 'servicesTab') openServices();
      else if (tab === 'postTab') openPost();
      else if (tab === 'profileTab') openProfile();
      else if (tab === 'moreTab') navigation.getParent<NavigationProp<MainTabParamList>>()?.navigate('MoreTab', { screen: 'MoreHome' });
    },
    openSavedOffers: openWishlist, openWallet, openProfile,
    applyFilter: (opts) => { if (opts.quickFilter) setQuickFilter(opts.quickFilter); if (opts.category) setCategory(opts.category); if (opts.radiusKm) setRadiusKm(opts.radiusKm); },
    applyCoupon: (code) => setSearch(code),
    openCreatePost: openPost, openEvents: () => showUpcoming('quickTileEvent'), openAllOffers, onFeedChange: setFeedFilter,
  };
  const handleStudioAction = (action: StudioAction) => { void executeStudioAction(action, studioHandlers, uiLocale); };

  const bargains = visibleHeroOffers.filter(offer => offer.offerPrice < 299);
  const splitRows = quickFilter === 'all' && bargains.length >= 2 && visibleHeroOffers.length > bargains.length;
  const rows = splitRows
    ? [visibleHeroOffers.filter(offer => offer.offerPrice >= 299), bargains]
    : [visibleHeroOffers];
  const displayedServiceCards = serviceCategories.slice(0, 4);

  return (
    <ScreenContainer edges={['top', 'left', 'right']} topInsetColor={pastCampaign ? theme.colors.surface : season.sky} dynamicBackgroundColor={isDark ? theme.colors.background : '#FFFFFF'}>
      <StatusBar style={pastCampaign && !isDark ? 'dark' : 'light'} />
      <ScrollView
        ref={scrollRef}
        stickyHeaderIndices={[1]}
        onScroll={onFeedScroll}
        scrollEventThrottle={32}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={studio?.sections?.refreshTintColor || theme.colors.primary} progressBackgroundColor={studio?.sections?.refreshBackgroundColor} onRefresh={() => { setRefreshing(true); load(); loadHomeShowcase(); void refreshUI(); }} />}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <HyperlocalHeader
        stitchStyle
        cityLabel={locationState.location?.city?.name || locationState.location?.locality || t('chooseLocation')}
        locationLabel={cityLabel}
        onLocationPress={() => locationState.setPickerVisible(true)}
        onNotifications={() => navigation.navigate('Notifications')}
        unreadCount={unreadNotificationCount}
        onWishlist={openWishlist}
        wishlistHasItems={savedIds.length > 0}
        onAvatarPress={openProfile}
        avatarUri={currentUser?.avatar}
        avatarName={currentUser?.name}
        searchValue={search}
        onSearchChange={setSearch}
        searchRef={searchRef}
        walletBalance={currentUser?.wallet?.balance ?? 0}
        onWalletPress={openWallet}
        onFilterPress={openFilter}
        filterCount={filterCount}
        feedTabs={feedTabs}
        studioHeader={studio?.header}
        studioSearch={studio?.search}
        studioTabs={studio?.tabs}
        belowLocationSlot={bannersAt('belowLocationHeader')}
        belowTabsSlot={bannersAt('belowMainTabs')}
        belowSearchSlot={bannersAt('belowSearchBar')}
        feedLocale={uiLocale}
        feedFilter={feedFilter}
        pastCampaign={pastCampaign}
        seasonColor={season.base}
        onFeedFilterChange={setFeedFilter}
        onVoicePress={() => Alert.alert('Voice Search', 'Type in the search bar to find offers and services near you.')}
        onCameraPress={() => Alert.alert('Visual Search', 'Type in the search bar to find offers and services near you.')}
      />
        {/* ScrollView transfers the sticky child's style to its wrapper. Keep row layout one level inside. */}
        <View>
          <View style={[styles.quickRow, { backgroundColor: pastCampaign ? theme.colors.surface : season.base }]}>
            {(['all','deals','budget'] as const).map(key => {
              const selected = quickFilter === key;
              const qf = studio?.quickFilters;
              const qfItem = qf?.items?.[key];
              const color = pastCampaign ? (selected ? theme.colors.primary : theme.colors.textSecondary) : (selected ? (qf?.activeColor || season.accent) : (qf?.inactiveColor || '#FFFFFFCB'));
              const qfLabel = qfItem?.label?.[uiLocale] || qfItem?.label?.en || (key === 'all' ? t('filterAll') : key === 'deals' ? '30%+ OFF' : uiLocale === 'hi' ? '₹299 से कम' : 'Under ₹299');
              return <Pressable key={key} accessibilityRole="tab" accessibilityState={{selected}}
                style={[styles.quickItem, qf?.indicatorStyle === 'pill' ? { borderBottomWidth: 0, borderRadius: qf.borderRadius ?? 99, backgroundColor: selected ? (qf.activeBackground || season.tile) : (qf.inactiveBackground || 'transparent'), marginVertical: 5, marginHorizontal: 2 } : { borderBottomColor: selected ? (qf?.indicatorColor || color) : 'transparent' }]}
                onPress={() => setQuickFilter(key)}>
                {qfItem?.emoji ? <Text allowFontScaling={false} style={{ fontSize: 13 }}>{qfItem.emoji}</Text> : !pastCampaign && windowWidth >= 360 && (
                  <MaterialCommunityIcons name={key === 'all' ? 'view-grid' : key === 'deals' ? 'lightning-bolt' : 'tag-outline'} size={16} color={color} />
                )}
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={{flexShrink:1,fontSize:pastCampaign ? 12 : 11,fontWeight:'700',color}}>{qfLabel}</Text>
              </Pressable>;
            })}
            <Pressable accessibilityRole="button" accessibilityLabel={t('openFilters')} onPress={openFilter} style={styles.quickSettings}>
              <MaterialCommunityIcons name="tune-variant" size={19} color={pastCampaign ? theme.colors.text : 'white'} />
              {filterCount > 0 && <Text style={{color:pastCampaign ? theme.colors.text : 'white',fontSize:10}}>{filterCount}</Text>}
            </Pressable>
          </View>
        </View>
        {bannersAt('belowQuickFilters')}
        <DynamicRenderer pageKey="offersHome" slot="beforeContent" actions={uiActions} data={uiData}
          isVisible={(block) => block.type !== 'offerRail' || Boolean(locationState.location && !loading && !error && !comingSoon)} />
        <LinearGradient
          colors={(selectedStudioTab?.backgroundGradient?.colors?.length ? selectedStudioTab.backgroundGradient.colors : [season.base, season.end]) as [string, string, ...string[]]}
          onLayout={({ nativeEvent: { layout } }) => {
            campaign.current.bottom = layout.y + layout.height;
            syncCampaign();
          }}
          style={{ borderBottomLeftRadius: 26, borderBottomRightRadius: 26, paddingBottom: 12 }}
        >
          {bannersAt('campaignHeadline')}
          <HomeCampaign
            feed={feedFilter}
            seasonColor={season.base}
            tab={selectedTab}
            studioTab={selectedStudioTab}
            windowWidth={windowWidth}
            onStudioAction={handleStudioAction}
            effect={selectedTab?.effect}
            headline={homeCopy(selectedTab?.headline ?? (feedFilter === 'all' ? trendingSettings?.props.badge : undefined), uiLocale)}
            active={!pastCampaign}
            locale={uiLocale}
            offers={showTrending && locationState.location && !loading && !error && !comingSoon ? visibleHeroOffers : []}
            cards={managedHome.filter(card => card.props.placement === 'promo')}
            onCardPress={homeAction}
            onOffer={openOffer}
            onSelect={action => ({
              offers: openAllOffers, services: openServices, post: openPost, saved: openWishlist,
              wallet: openWallet, filter: openFilter, city: () => locationState.setPickerVisible(true),
            })[action]()}
          />
        </LinearGradient>
        {bannersAt('belowPromoCards')}
        {bannersAt('aboveTrending')}
        {homeControlled && topBanner ? (
          <Reveal delay={105} style={styles.managedBannerWrap}>
            <UIHomeBanner card={topBanner} locale={uiLocale} width={bannerWidth} onPress={() => homeAction(topBanner)} />
          </Reveal>
        ) : null}

        {!homeControlled && (
          <Pressable accessibilityRole="button" accessibilityLabel={`${t('homeMoreDealsTitle')} ${t('navExplore')}`} onPress={openAllOffers} style={styles.dealsBanner}>
            <Image source={MORE_LOCAL_DEALS_PHOTO} resizeMode="stretch" style={[StyleSheet.absoluteFill, {width:'100%',height:'100%'}]} />
            <LinearGradient colors={['#D83708','#E74809','#E7480900']} locations={[0,0.46,0.68]}
              start={{x:0,y:0}} end={{x:1,y:0}} style={{padding:14,minHeight:106,justifyContent:'center'}}>
              <Text style={styles.dealsHeadline}>{t('homeMoreDealsTitle')}</Text>
              <Text style={styles.dealsCaption}>{t('homeMoreDealsCaption')}</Text>
            </LinearGradient>
          </Pressable>
        )}
        {showTrending && (
          <View style={styles.sortRow}>
            {(['topOffers','sortNearYou'] as const).map(key => (
              <Pressable key={key} accessibilityRole="button" accessibilityState={{selected:sortTab === key}}
                onPress={() => setSortTab(key)} style={[styles.sortOption,sortTab === key && {backgroundColor:'#FFF'}]}>
                <Text style={{fontSize:11,fontWeight:'800',color:sortTab === key ? '#C54209' : '#44414C'}}>{t(key)}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {showTrending ? (
          <Reveal change={feedFilter + category} delay={70} style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <View style={[styles.sectionIconCircle, styles.offersIconCircle]}>
                  <TrendingFlame />
                </View>
                <View style={styles.sectionTitleTextWrap}>
                  <Text style={styles.sectionTitle} numberOfLines={1}>
                    {homeCopy(studio?.sections?.trending?.title, uiLocale, trendingSettings ? homeCopy(trendingSettings.props.title, uiLocale) : 'Local Offers')}
                  </Text>
                  <Text style={styles.sectionSubtitle} numberOfLines={1}>
                    Amazing deals from nearby businesses
                  </Text>
                </View>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={t('viewAll')} onPress={openAllOffers} style={styles.viewAllPill}>
                <Text style={styles.viewAllText}>View All →</Text>
              </Pressable>
            </View>

            {visibleHeroOffers.length ? rows.map((row, index) => (
              <View key={index} style={index ? styles.bargainShelf : undefined}>
                {index === 1 && <Text style={[styles.sectionTitle,{marginBottom:10}]}>{uiLocale === 'hi' ? '₹299 से कम' : 'Under ₹299'}</Text>}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:10,paddingBottom:6}}
                  onScroll={({nativeEvent:e}) => {
                    if (e.contentOffset.x + e.layoutMeasurement.width >= e.contentSize.width - 120 && (!homeShowcase?.configured || hasFeedFilters)) loadMore();
                  }} scrollEventThrottle={120}>
                {row.map((offer, idx) => (
                  <View key={offer._id} style={{ width: Math.min(180,gridCardWidth) }}>
                    <OfferCard
                      offer={offer}
                      variant="stitch"
                      badgeColor={idx % 2 === 0 ? '#DC2626' : '#2563EB'}
                      homeMedia={managedHome.find(card => card.props.placement === 'offer' && card.props.offerId === offer._id) || (trendingSettings?.props.media !== 'none' ? trendingSettings : undefined)}
                      onPress={() => openOffer(offer._id)}
                      onSave={() => save(offer._id)}
                      saved={savedIds.includes(offer._id)}
                    />
                  </View>
                ))}
                </ScrollView>
              </View>
            )) : null}
            {loading && !offers.length ? <OfferGridSkeleton count={4} /> : null}
            {loadingMore ? <ActivityIndicator color={theme.colors.primary} style={styles.feedLoader} /> : null}
            {error ? <Pressable onPress={load} style={styles.emptyCard}><Text style={styles.emptyText}>{error}</Text><Text style={styles.chooseText}>Tap to retry</Text></Pressable> : null}
            {!error && (comingSoon || (!loading && !sortedOffers.length)) && (
              <View style={styles.emptyCard}>
                <MaterialCommunityIcons name="map-marker-alert-outline" size={38} color={theme.colors.primary} />
                <Text style={[styles.emptyTitle, studio?.sections?.emptyStateColor ? { color: studio.sections.emptyStateColor } : null]}>{comingSoon ? t('offerComingSoon') : hasFeedFilters ? t('noOffersMatch') : homeCopy(studio?.sections?.emptyStateTitle, uiLocale, t('noNearbyOffers'))}</Text>
                <Text style={styles.emptyText}>{t(hasFeedFilters && !comingSoon ? 'noOffersMatchHint' : 'tryAnotherEnabledCity')}</Text>
                <Pressable accessibilityRole="button" onPress={() => {
                  if (hasFeedFilters && !comingSoon) { setQuickFilter('all'); setSortTab('topOffers'); setSearch(''); setCategory('All'); setFeedFilter('all'); setRadiusKm(10); }
                  else locationState.setPickerVisible(true);
                }} style={styles.chooseButton}><Text style={styles.chooseText}>{t(hasFeedFilters && !comingSoon ? 'resetFilters' : 'seeAvailableCities')}</Text></Pressable>
              </View>
            )}
          </Reveal>
        ) : null}

        {bannersAt('betweenOfferSections')}
        {showTrending && <View style={styles.sectionBlock}>
          <Text style={[styles.sectionTitle, studio?.sections?.categories?.headingColor ? { color: studio.sections.categories.headingColor } : null]}>{homeCopy(studio?.sections?.categories?.title, uiLocale, uiLocale === 'hi' ? 'क्या ढूँढ रहे हैं?' : 'Explore by category')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:6,paddingVertical:10}}>
            {offerCategories.map(item => (
              <Pressable key={item.label} accessibilityRole="button" accessibilityState={{selected:category === item.label}}
                onPress={() => { setCategory(item.label); scrollRef.current?.scrollTo({y:Math.max(0,campaign.current.bottom - 46),animated:true}); }}
                style={{width:76,alignItems:'center',gap:6}}>
                <View style={[styles.categoryIcon,{backgroundColor:category === item.label ? item.color : item.color+'1A'}]}>
                  <MaterialCommunityIcons name={item.icon} size={24} color={category === item.label ? 'white' : item.color} />
                </View>
                <Text numberOfLines={1} style={{fontSize:11,fontWeight:'600',color:theme.colors.text}}>{t(item.translationKey)}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>}

        {bannersAt('belowCategories')}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
              <View style={[styles.sectionIconCircle, styles.servicesIconCircle]}>
                <MaterialCommunityIcons name="wrench" size={16} color="#FFFFFF" />
              </View>
              <View style={styles.sectionTitleTextWrap}>
                <Text style={styles.sectionTitle} numberOfLines={1}>Local Services</Text>
                <Text style={styles.sectionSubtitle} numberOfLines={1}>Reliable experts for everyday needs</Text>
              </View>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="View all services" onPress={openServices} style={styles.viewAllPill}>
              <Text style={styles.viewAllText}>View All →</Text>
            </Pressable>
          </View>

          <View style={styles.gridRow}>
            {displayedServiceCards.length > 0
              ? displayedServiceCards.map((cat, idx) => {
                  const isVerified = idx % 2 === 0;
                  const img = cat.imageUrl ? optimizeCloudinaryUrl(cat.imageUrl, { width: 420 }) : undefined;
                  return (
                    <Pressable
                      key={cat._id}
                      accessibilityRole="button"
                      accessibilityLabel={`${cat.name}, starts at ₹${Math.floor(cat.basePrice)}`}
                      onPress={() => openServiceCategory(cat)}
                      style={({ pressed }) => [styles.serviceCard, { width: gridCardWidth }, pressed && styles.pressed]}
                    >
                      <View style={[styles.serviceImageWrap, { backgroundColor: isVerified ? (isDark ? '#142F33' : '#E0F2FE') : (isDark ? '#1A2D24' : '#DCFCE7') }]}>
                        {img ? (
                          <Image source={{ uri: img }} style={styles.serviceImage} resizeMode="cover" />
                        ) : (
                          <MaterialCommunityIcons
                            name={isVerified ? 'air-conditioner' : 'spray-bottle'}
                            size={38}
                            color={isVerified ? '#0369A1' : '#15803D'}
                          />
                        )}
                        <View style={[styles.serviceBadge, { backgroundColor: isVerified ? '#0F766E' : '#2563EB' }]}>
                          <MaterialCommunityIcons name={isVerified ? 'check-decagram' : 'lightning-bolt'} size={11} color="#FFFFFF" />
                          <Text style={styles.serviceBadgeText}>{isVerified ? 'Verified' : 'Popular'}</Text>
                        </View>
                      </View>
                      <View style={styles.serviceBody}>
                        <Text style={styles.serviceTitle} numberOfLines={1}>{cat.name}</Text>
                        <Text style={styles.servicePrice} numberOfLines={1}>{`Starts at ₹${Math.floor(cat.basePrice)}`}</Text>
                        <View style={styles.serviceFooter}>
                          <View style={styles.serviceMetaLeft}>
                            <MaterialCommunityIcons name="shield-check" size={12} color="#0F766E" />
                            <Text style={styles.serviceMetaText} numberOfLines={1}>{cat.priceUnit || 'Doorstep'}</Text>
                          </View>
                          <Text style={styles.serviceArrowText}>Book</Text>
                        </View>
                      </View>
                    </Pressable>
                  );
                })
              : FALLBACK_LOCAL_SERVICES.map((item) => (
                  <Pressable
                    key={item.key}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.name}, starts at ₹${item.basePrice}`}
                    onPress={openServices}
                    style={({ pressed }) => [styles.serviceCard, { width: gridCardWidth }, pressed && styles.pressed]}
                  >
                    <View style={[styles.serviceImageWrap, { backgroundColor: isDark ? '#1A2B2B' : item.tint }]}>
                      <MaterialCommunityIcons name={item.icon} size={38} color={item.iconColor} />
                      <View style={[styles.serviceBadge, { backgroundColor: item.badgeBg }]}>
                        <MaterialCommunityIcons name={item.badgeIcon} size={11} color="#FFFFFF" />
                        <Text style={styles.serviceBadgeText}>{item.badge}</Text>
                      </View>
                    </View>
                    <View style={styles.serviceBody}>
                      <Text style={styles.serviceTitle} numberOfLines={1}>{item.name}</Text>
                      <Text style={styles.servicePrice} numberOfLines={1}>{`Starts at ₹${item.basePrice}`}</Text>
                      <View style={styles.serviceFooter}>
                        <View style={styles.serviceMetaLeft}>
                          <MaterialCommunityIcons name="shield-check" size={12} color="#0F766E" />
                          <Text style={styles.serviceMetaText} numberOfLines={1}>{item.unit}</Text>
                        </View>
                        <Text style={styles.serviceArrowText}>Explore</Text>
                      </View>
                    </View>
                  </Pressable>
                ))}
          </View>
        </View>

        {homeControlled && bottomBanner ? (
          <View style={styles.managedBannerWrap}>
            <UIHomeBanner card={bottomBanner} locale={uiLocale} width={bannerWidth} onPress={() => homeAction(bottomBanner)} />
          </View>
        ) : null}

        {bannersAt('aboveBottomNav')}
        <DynamicRenderer pageKey="offersHome" slot="afterContent" actions={uiActions} data={uiData}
          isVisible={(block) => block.type !== 'offerRail' || Boolean(locationState.location && !loading && !error && !comingSoon)} />
      </ScrollView>
      <CityPickerModal
        visible={locationState.pickerVisible}
        cities={locationState.cities}
        onSelect={locationState.chooseManual}
        onUseCurrentLocation={locationState.detect}
        currentLocationLoading={locationState.loadingLocation}
        currentLocationError={locationState.locationError}
        onClose={() => locationState.setPickerVisible(false)}
      />
      <Modal visible={filterVisible} transparent animationType="slide" onRequestClose={() => setFilterVisible(false)}>
        <View style={styles.modalRoot}>
          <Pressable style={styles.modalBackdrop} onPress={() => setFilterVisible(false)} />
          <View style={styles.filterSheet}>
            <View style={styles.filterHeader}>
              <Text style={styles.filterTitle}>{t('filterOffers')}</Text>
              <Pressable onPress={() => setFilterVisible(false)} style={styles.closeButton} accessibilityLabel="Close filters"><MaterialCommunityIcons name="close" size={23} color={theme.colors.text} /></Pressable>
            </View>
            <Text style={styles.filterSectionTitle}>{t('searchRadius')}</Text>
            <View style={styles.filterRadiusRow}>
              {([2, 5, 10, 25] as const).map((radius) => <Pressable key={radius} onPress={() => updateDraftRadius(radius)} style={[styles.filterRadiusOption, draftRadiusKm === radius && styles.filterRadiusOptionActive]}><MaterialCommunityIcons name="map-marker-radius" size={18} color={draftRadiusKm === radius ? '#FFFFFF' : theme.colors.primary} /><Text style={[styles.filterRadiusText, draftRadiusKm === radius && styles.filterRadiusTextActive]}>{radius} KM</Text></Pressable>)}
            </View>
            <View style={styles.customRadiusRow}>
              <Text style={styles.customRadiusLabel}>{t('customRadius')}</Text>
              <View style={styles.customRadiusInputWrap}><TextInput value={draftRadiusInput} onChangeText={updateDraftRadiusInput} onBlur={() => setDraftRadiusInput(String(draftRadiusKm))} keyboardType="decimal-pad" style={styles.customRadiusInput} maxLength={4} /></View>
              <Text style={styles.customRadiusUnit}>KM</Text>
            </View>
            <Slider
              minimumValue={0.1}
              maximumValue={25}
              step={0.1}
              value={draftRadiusKm}
              onValueChange={updateDraftRadius}
              minimumTrackTintColor={theme.colors.primary}
              maximumTrackTintColor={theme.colors.border}
              thumbTintColor={theme.colors.primary}
              style={styles.radiusSlider}
            />
            <Text style={styles.filterSectionTitle}>{t('category')}</Text>
            <View style={styles.filterCategoryWrap}>
              {filterCategories.map((item) => <Pressable key={item.label} onPress={() => setDraftCategory(item.label)} style={[styles.filterCategoryOption, draftCategory === item.label && styles.filterCategoryOptionActive]}><MaterialCommunityIcons name={item.icon || 'tag-outline'} size={17} color={draftCategory === item.label ? '#FFFFFF' : item.color} /><Text style={[styles.filterCategoryText, draftCategory === item.label && styles.filterCategoryTextActive]}>{t(item.translationKey)}</Text></Pressable>)}
            </View>
            <View style={styles.filterActions}>
              <Pressable onPress={resetFilters} style={styles.resetButton}><Text style={styles.resetButtonText}>{t('resetFilters')}</Text></Pressable>
              <Pressable onPress={applyFilters} style={styles.applyButton}><Text style={styles.applyButtonText}>{t('applyFilters')}</Text><MaterialCommunityIcons name="arrow-right" size={20} color="#FFFFFF" /></Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScreenContainer>
  );
};

const styles = createThemedStyles((c) => ({
  categoryIcon: {width:52,height:52,borderRadius:20,alignItems:'center',justifyContent:'center'},
  bargainShelf: {marginTop:14,padding:12,borderRadius:20,backgroundColor:c.surfaceAlt},
  quickRow: {flexDirection:'row',paddingHorizontal:6,alignItems:'center',height:46,width:'100%'},
  quickItem: {flex:1,minHeight:46,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:4,borderBottomWidth:3},
  quickSettings: {width:44,minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center'},
  content: { paddingBottom: 108 },
  pressed: { opacity: 0.88 },
  managedBannerWrap: { paddingHorizontal: 14, marginTop: 10 },
  sectionBlock: { paddingHorizontal: 14, marginTop: 16 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 11,
  },
  sectionTitleGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  sectionIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offersIconCircle: {
    backgroundColor: '#FEE2E2',
  },
  servicesIconCircle: {
    backgroundColor: '#005F5E',
  },
  sectionTitleTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  sectionTitle: {
    color: c.text,
    fontSize: 16.5,
    lineHeight: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  sectionSubtitle: {
    color: c.textSecondary,
    fontSize: 11,
    lineHeight: 14,
  },
  viewAllPill: { paddingHorizontal: 8, paddingVertical: 10, borderRadius: 14 },
  viewAllText: { color: c.primary, fontSize: 12, fontWeight: '700' },
  gridRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  serviceCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    overflow: 'hidden',
    shadowColor: c.cardGlow,
    shadowOpacity: 0.16,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  serviceImageWrap: {
    width: '100%',
    height: 106,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  serviceImage: {
    width: '100%',
    height: '100%',
  },
  serviceBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  serviceBadgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    lineHeight: 12,
    fontWeight: '800',
  },
  serviceBody: {
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 9,
    gap: 2,
  },
  serviceTitle: {
    color: c.text,
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '700',
  },
  servicePrice: {
    color: c.textSecondary,
    fontSize: 11,
    lineHeight: 14,
  },
  serviceFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 5,
    gap: 6,
  },
  serviceMetaLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 1,
    minWidth: 0,
  },
  serviceMetaText: {
    color: c.text,
    fontSize: 10.5,
    fontWeight: '600',
  },
  serviceArrowText: {
    color: '#0F766E',
    fontSize: 10.5,
    fontWeight: '800',
  },
  dealsBanner: { marginHorizontal: 14, marginTop: 15, borderRadius: 16, overflow: 'hidden', backgroundColor:'#FFDCBE' },
  dealsHeadline: { width:'55%', color:'#FFEA79', fontSize:19, lineHeight:21, fontWeight:'900', letterSpacing:-0.6 },
  dealsCaption: { width:'54%', color:'#FFF', fontSize:11, lineHeight:14, marginTop:4 },
  sortRow: {flexDirection:'row', marginHorizontal:14, marginTop:14, padding:4, borderRadius:22, backgroundColor:'#F0EFF4'},
  sortOption: {flex:1, minHeight:31, alignItems:'center', justifyContent:'center', borderRadius:18},
  loader: { marginVertical: 26 },
  feedLoader: { marginVertical: 14 },
  emptyCard: { marginTop: 4, padding: 18, backgroundColor: c.surfaceAlt, borderRadius: 20, alignItems: 'center' },
  emptyTitle: { ...theme.typography.bodyBold, color: c.text, marginTop: 8, textAlign: 'center' }, emptyText: { ...theme.typography.caption, color: c.textSecondary, textAlign: 'center', marginTop: 5 },
  chooseButton: { marginTop: 14, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 99, backgroundColor: c.primaryLight }, chooseText: { ...theme.typography.caption, color: c.primaryDark, fontWeight: '800' },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: c.overlay },
  filterSheet: { maxHeight: '78%', paddingHorizontal: 20, paddingTop: 17, paddingBottom: 20, borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: c.surface, shadowColor: c.shadowStrong, shadowOpacity: 1, shadowRadius: 18, shadowOffset: { width: 0, height: -7 }, elevation: 12 },
  filterHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 },
  filterTitle: { ...theme.typography.h2, color: c.text },
  closeButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21, backgroundColor: c.surfaceAlt },
  filterSectionTitle: { ...theme.typography.bodyBold, color: c.text, marginBottom: 9 },
  filterRadiusRow: { flexDirection: 'row', gap: 9, marginBottom: 20 },
  filterRadiusOption: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 16, backgroundColor: c.surfaceAlt, borderWidth: 1, borderColor: c.border },
  filterRadiusOptionActive: { backgroundColor: c.primary, borderColor: c.primary, shadowColor: c.primary, shadowOpacity: 0.28, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  filterRadiusText: { ...theme.typography.caption, color: c.text, fontWeight: '800' },
  filterRadiusTextActive: { color: c.textInverse },
  customRadiusRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 1 },
  customRadiusLabel: { flex: 1, ...theme.typography.caption, color: c.textSecondary, fontWeight: '800' },
  customRadiusInputWrap: { minWidth: 78, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: c.surfaceAlt, borderWidth: 1, borderColor: c.border },
  customRadiusInput: { width: 70, paddingVertical: 0, textAlign: 'center', ...theme.typography.bodyBold, color: c.text },
  customRadiusUnit: { width: 27, ...theme.typography.caption, color: c.textSecondary, fontWeight: '900' },
  radiusSlider: { width: '100%', height: 34, marginTop: 1, marginBottom: 17 },
  filterCategoryWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 21 },
  filterCategoryOption: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, borderRadius: 20, backgroundColor: c.surfaceAlt, borderWidth: 1, borderColor: c.border },
  filterCategoryOptionActive: { backgroundColor: c.primary, borderColor: c.primary },
  filterCategoryText: { ...theme.typography.tiny, color: c.text, fontWeight: '800' },
  filterCategoryTextActive: { color: c.textInverse },
  filterActions: { flexDirection: 'row', gap: 10, borderTopWidth: 1, borderTopColor: c.divider, paddingTop: 15 },
  resetButton: { flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 25, backgroundColor: c.surfaceAlt, borderWidth: 1, borderColor: c.border },
  resetButtonText: { ...theme.typography.button, color: c.textSecondary },
  applyButton: { flex: 1.6, minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 25, backgroundColor: c.primary, shadowColor: c.primary, shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 4 },
  applyButtonText: { ...theme.typography.button, color: c.textInverse },
}));
