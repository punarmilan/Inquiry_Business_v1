import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { getCityAvailability, listSupportedCities } from '../services/api';
import type { City } from '../types/hyperlocal';
import { setUICity } from '../services/uiCampaignLocation';
import { useApp } from '../context/AppContext';
import { needsManualLocationRepair, resolveManualCoordinates } from '../services/manualLocation';

const STORAGE_KEY = 'inquiryexperts_hyperlocal_location';
const SAVED_LOCATIONS_KEY = 'inquiryexperts_saved_locations';
const INTRO_KEY = 'inquiryexperts_hyperlocal_location_intro_seen';
const LEGACY_STORAGE_KEY = 'anywork_hyperlocal_location';
const LEGACY_INTRO_KEY = 'anywork_hyperlocal_location_intro_seen';

const readStoredItem = async (key: string, legacyKey: string): Promise<string | null> => {
  const current = await AsyncStorage.getItem(key);
  if (current !== null) return current;
  const legacy = await AsyncStorage.getItem(legacyKey);
  if (legacy !== null) {
    await AsyncStorage.setItem(key, legacy).catch(() => undefined);
    await AsyncStorage.removeItem(legacyKey).catch(() => undefined);
  }
  return legacy;
};

// Repeat GPS + reverse-geocode + availability calls inside this window reuse
// the last fix instead of hitting the device and the server again. Explicit
// user taps and failure retries always go fresh (failures never update the
// timestamp below).
const LOCATION_REUSE_WINDOW_MS = 30_000;

export interface HyperlocalLocation {
  city: City | null;
  locality: string;
  latitude: number;
  longitude: number;
  source: 'gps' | 'manual';
}

export const useHyperlocalLocation = ({
  autoDetect = false,
  promptOnEmpty = true,
}: { autoDetect?: boolean; promptOnEmpty?: boolean } = {}) => {
  const { accessToken } = useApp();
  const [location, setLocation] = useState<HyperlocalLocation | null>(null);
  const [savedLocations, setSavedLocations] = useState<HyperlocalLocation[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [loadingLocation, setLoadingLocation] = useState(true);
  const [locationError, setLocationError] = useState<string | null>(null);
  const detectingRef = useRef(false);
  const lastGpsAtRef = useRef(0);

  const persistLocation = useCallback(async (next: HyperlocalLocation) => {
    setUICity(next.city?._id);
    const raw = await AsyncStorage.getItem(SAVED_LOCATIONS_KEY);
    let saved: HyperlocalLocation[] = [];
    try { saved = raw ? JSON.parse(raw) : []; } catch { saved = []; }
    if (!Array.isArray(saved)) saved = [];
    const key = `${next.city?._id || ''}:${next.locality.trim().toLocaleLowerCase('en-IN')}`;
    const updated = [next, ...saved.filter((item) => `${item.city?._id || ''}:${String(item.locality || '').trim().toLocaleLowerCase('en-IN')}` !== key)];
    setSavedLocations(updated);
    await Promise.all([
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)),
      AsyncStorage.setItem(SAVED_LOCATIONS_KEY, JSON.stringify(updated)),
      AsyncStorage.removeItem(LEGACY_STORAGE_KEY),
    ]);
  }, []);

  const chooseManual = useCallback(async (city: City, locality?: string) => {
    setLocationError(null);
    const coordinates = await resolveManualCoordinates(city, locality, accessToken);
    if (!coordinates) {
      setLocationError('Could not locate this area. Try again or choose another area.');
      return;
    }
    const next: HyperlocalLocation = {
      city,
      locality: locality || city.name,
      ...coordinates,
      source: 'manual',
    };
    setLocation(next);
    setPickerVisible(false);
    await persistLocation(next);
  }, [accessToken, persistLocation]);

  const selectCoordinates = useCallback(async (coordinates: { latitude: number; longitude: number }) => {
    const [place, availability] = await Promise.all([
      Location.reverseGeocodeAsync(coordinates).then((items) => items[0]).catch(() => undefined),
      getCityAvailability(coordinates),
    ]);
    const next: HyperlocalLocation = {
      city: availability.city,
      locality: place?.district || place?.name || place?.city || availability.city?.name || 'Current location',
      ...coordinates,
      source: 'gps',
    };
    setLocation(next);
    setPickerVisible(false);
    setLocationError(null);
    await persistLocation(next);
    return { place, availability };
  }, [persistLocation]);

  const selectSavedLocation = useCallback(async (next: HyperlocalLocation) => {
    setLocation(next);
    setPickerVisible(false);
    setLocationError(null);
    await persistLocation(next);
  }, [persistLocation]);

  const removeSavedLocation = useCallback(async (target: HyperlocalLocation) => {
    const key = `${target.city?._id || ''}:${target.locality.trim().toLocaleLowerCase('en-IN')}`;
    const updated = savedLocations.filter((item) => `${item.city?._id || ''}:${item.locality.trim().toLocaleLowerCase('en-IN')}` !== key);
    setSavedLocations(updated);
    await AsyncStorage.setItem(SAVED_LOCATIONS_KEY, JSON.stringify(updated));
    if (location && `${location.city?._id || ''}:${location.locality.trim().toLocaleLowerCase('en-IN')}` === key) {
      const next = updated[0] || null;
      setLocation(next);
      if (next) await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      else await AsyncStorage.removeItem(STORAGE_KEY);
    }
  }, [location, savedLocations]);

  const clearLocation = useCallback(async () => {
    await Promise.all([
      AsyncStorage.removeItem(STORAGE_KEY),
      AsyncStorage.removeItem(LEGACY_STORAGE_KEY),
    ]).catch(() => undefined);
    setLocation(null);
    setLocationError(null);
    setPickerVisible(false);
    setLoadingLocation(false);
  }, []);

  const detect = useCallback(async (opts?: { force?: boolean }) => {
    if (detectingRef.current) return;
    // A fresh fix already exists: reuse it instead of firing GPS +
    // reverse-geocode + availability requests all over again.
    if (!opts?.force && Date.now() - lastGpsAtRef.current < LOCATION_REUSE_WINDOW_MS) {
      const stored = await readStoredItem(STORAGE_KEY, LEGACY_STORAGE_KEY);
      if (stored) {
        try {
          const saved = JSON.parse(stored) as HyperlocalLocation;
          if (saved.city && Number.isFinite(saved.latitude) && Number.isFinite(saved.longitude)) {
            setLocation(saved);
            setLocationError(null);
            setPickerVisible(false);
            setLoadingLocation(false);
            return;
          }
        } catch {
          // Fall through to a fresh detection below.
        }
      }
    }
    detectingRef.current = true;
    setLocationError(null);
    setLoadingLocation(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setLocationError('Location permission is required to detect your current position.');
        setPickerVisible(true);
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const coordinates = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      await selectCoordinates(coordinates);
      lastGpsAtRef.current = Date.now();
      // A GPS selection replaces the manual city-centre fallback. This keeps
      // the offer feed anchored to the user's real 10 KM discovery area.
    } catch (error) {
      setLocationError(error instanceof Error && error.message ? error.message : 'Unable to detect your location. Try again or choose a city manually.');
      setPickerVisible(true);
    } finally {
      setLoadingLocation(false);
      detectingRef.current = false;
    }
  }, [selectCoordinates]);

  // Screens inside the tab navigator can stay mounted while another tab changes
  // the persisted location. Re-read that state on focus instead of keeping a
  // stale location in the mounted Services screen. A GPS request is only started
  // when no location exists, and detectingRef still prevents concurrent requests.
  const refreshStoredLocation = useCallback(async (preloadedCities?: City[]) => {
    const stored = await readStoredItem(STORAGE_KEY, LEGACY_STORAGE_KEY);
    if (!stored) {
      if (autoDetect && !detectingRef.current) await detect();
      else {
        setLocation(null);
        setLoadingLocation(false);
      }
      return;
    }
    try {
      const saved = JSON.parse(stored) as HyperlocalLocation;
      if (!Number.isFinite(saved.latitude) || !Number.isFinite(saved.longitude)) return;
      // A location saved against an empty or different database can retain valid
      // coordinates but no city, or an obsolete city ID. Resolve it on focus.
      const citiesList = Array.isArray(preloadedCities) ? preloadedCities : (await listSupportedCities()).data;
      setCities(citiesList);
      const currentCity = citiesList.find(city => city._id === saved.city?._id
        || (saved.city?.slug && city.slug === saved.city.slug));
      const city = currentCity || (await getCityAvailability({
        latitude: saved.latitude, longitude: saved.longitude,
      })).city;
      const next = { ...saved, city };
      const cityChanged =
        saved.city?._id !== city?._id ||
        saved.city?.name !== city?.name ||
        saved.city?.slug !== city?.slug;
      setLocation(next);
      if (cityChanged) await persistLocation(next);
      else setUICity(city?._id);
      setLocationError(null);
      setLoadingLocation(false);
    } catch {
      if (autoDetect && !detectingRef.current) await detect();
    }
  }, [autoDetect, detect, persistLocation]);

  useEffect(() => {
    let active = true;
    (async () => {
      const [cityResponse, stored, introSeen, storedLocations] = await Promise.all([
        listSupportedCities().catch(() => ({ success: true as const, data: [] })),
        readStoredItem(STORAGE_KEY, LEGACY_STORAGE_KEY),
        readStoredItem(INTRO_KEY, LEGACY_INTRO_KEY),
        AsyncStorage.getItem(SAVED_LOCATIONS_KEY),
      ]);
      if (!active) return;
      const availableCities = Array.isArray(cityResponse.data) ? cityResponse.data : [];
      setCities(availableCities);
      try {
        const parsed = storedLocations ? JSON.parse(storedLocations) : [];
        if (Array.isArray(parsed)) setSavedLocations(parsed);
      } catch { setSavedLocations([]); }
      if (stored) {
        try {
          const storedLocation = JSON.parse(stored) as HyperlocalLocation;
          const liveCity = storedLocation.city
            ? availableCities.find(
                (city) => city._id === storedLocation.city?._id || city.slug === storedLocation.city?.slug
              )
            : (await getCityAvailability({
                latitude: storedLocation.latitude, longitude: storedLocation.longitude,
              })).city;
          if (storedLocation.city && !liveCity) {
            await Promise.all([
              AsyncStorage.removeItem(STORAGE_KEY),
              AsyncStorage.removeItem(LEGACY_STORAGE_KEY),
            ]).catch(() => undefined);
            setLocation(null);
            if (autoDetect) {
              void detect();
            } else if (promptOnEmpty) {
              setPickerVisible(true);
              setLoadingLocation(false);
            } else {
              setLoadingLocation(false);
            }
            return;
          }
          const saved = liveCity ? { ...storedLocation, city: liveCity } : storedLocation;
          setLocation(saved);
          if (!storedLocations) {
            setSavedLocations([saved]);
            await AsyncStorage.setItem(SAVED_LOCATIONS_KEY, JSON.stringify([saved]));
          }
          if (liveCity && liveCity._id !== storedLocation.city?._id) {
            await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
          }
          // Older manual selections stored the city centre even when a user
          // chose a locality such as Wakad. Resolve it once so the nearby feed
          // uses the chosen locality rather than a distant city-centre pin.
          if (needsManualLocationRepair(saved) && saved.city) {
            resolveManualCoordinates(saved.city, saved.locality, accessToken).then(async (coordinates) => {
              if (!active || !coordinates) return;
              // A late migration must not overwrite a newer user selection.
              const latestRaw = await AsyncStorage.getItem(STORAGE_KEY);
              const latest = latestRaw ? JSON.parse(latestRaw) as HyperlocalLocation : null;
              if (!active || !latest || latest.city?._id !== saved.city?._id || latest.locality !== saved.locality
                || latest.latitude !== saved.latitude || latest.longitude !== saved.longitude || latest.source !== saved.source) return;
              const corrected = { ...saved, ...coordinates };
              setLocation(corrected);
              await persistLocation(corrected);
            }).catch(() => undefined);
          }
        } catch { /* ignore stale storage */ }
        setLoadingLocation(false);
        return;
      }
      if (autoDetect) {
        await AsyncStorage.setItem(INTRO_KEY, '1');
        await AsyncStorage.removeItem(LEGACY_INTRO_KEY).catch(() => undefined);
        void detect();
        return;
      }
      if (!promptOnEmpty) {
        setLoadingLocation(false);
        return;
      }
      if (!introSeen) {
        await AsyncStorage.setItem(INTRO_KEY, '1');
        await AsyncStorage.removeItem(LEGACY_INTRO_KEY).catch(() => undefined);
        Alert.alert(
          'Discover what is near you',
          'Allow location to discover offers and services near you.',
          [
            { text: 'Choose city manually', onPress: () => { setPickerVisible(true); setLoadingLocation(false); } },
            { text: 'Allow location', onPress: () => { void detect(); } },
          ],
          { cancelable: false }
        );
      } else {
        setPickerVisible(true);
        setLoadingLocation(false);
      }
    })();
    return () => { active = false; };
  }, [accessToken, autoDetect, detect, persistLocation, promptOnEmpty]);

  return { location, savedLocations, cities, pickerVisible, setPickerVisible, chooseManual, selectCoordinates, selectSavedLocation, removeSavedLocation, detect, clearLocation, refreshStoredLocation, loadingLocation, locationError };
};
