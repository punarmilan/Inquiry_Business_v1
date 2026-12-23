import React, { useEffect, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { Gift, Flame, Sparkles, Heart, Star, ShoppingBag, Store, Tag, MapPin, Phone, Bell, Percent, CheckCircle, Calendar, PartyPopper, Sun } from 'lucide-react-native';
import { useUIConfig } from '../hooks/useUIConfig';
import { useDynamicTheme } from '../context/DynamicThemeProvider';
import { apiUrl } from '../services/api';
import { getUICity } from '../services/uiCampaignLocation';
import { UI_RENDERER_VERSION, type UILocale } from '../types/dynamicUI';
import { StudioSvgView } from './studio/StudioSvgView';

const icons = { Gift, Flame, Sparkles, Heart, Star, ShoppingBag, Store, Tag, MapPin, Phone, Bell, Percent, CheckCircle, Calendar, PartyPopper, Sun };
const svgCache = new Map<string, string>();

export function UINativeIcon({ name, size = 40, color }: { name: string; size?: number; color: string }) {
  const Icon = icons[name as keyof typeof icons];
  return Icon ? <Icon size={size} color={color} /> : null;
}

function UISvgAsset({ uri, assetId, height, alt, fallback }: { uri: string; assetId: string; height: number; alt: string; fallback?: React.ReactNode }) {
  const [markup, setMarkup] = useState<string>(() => svgCache.get(assetId) || '');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (svgCache.has(assetId)) { setMarkup(svgCache.get(assetId) || ''); return; }
    let mounted = true;
    void fetch(uri)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error('SVG unavailable'))))
      .then((text) => { svgCache.set(assetId, text); if (mounted) setMarkup(text); })
      .catch(() => { if (mounted) setFailed(true); });
    return () => { mounted = false; };
  }, [assetId, uri]);
  if (failed || !markup) return <>{fallback || <View style={{ width: '100%', height }} />}</>;
  return <View accessibilityLabel={alt} style={{ width: '100%', height }}><StudioSvgView svg={markup} width="100%" height="100%" /></View>;
}

export function UIUploadedImage({ assetId, height = 180, fit = 'cover', alt, fallback }: { assetId: string; height?: number; fit?: 'contain' | 'cover'; alt: string; locale?: UILocale; fallback?: React.ReactNode }) {
  const { state } = useUIConfig();
  const theme = useDynamicTheme();
  const [failedId, setFailedId] = useState('');
  const asset = state.config.assets[assetId];
  if (!asset || (asset.kind !== 'image' && asset.kind !== 'svg') || failedId === assetId) {
    return fallback || <View style={{ height, justifyContent: 'center', backgroundColor: theme.colors.surface }}><Text style={{ color: theme.colors.textSecondary }}>{alt}</Text></View>;
  }
  const cityId = getUICity();
  const uri = apiUrl(`/ui/assets/${assetId}?rendererVersion=${UI_RENDERER_VERSION}&campaignVersion=1${cityId ? `&cityId=${encodeURIComponent(cityId)}` : ''}`);
  if (asset.kind === 'svg') return <UISvgAsset uri={uri} assetId={assetId} height={height} alt={alt} fallback={fallback} />;
  return <Image key={assetId} accessibilityLabel={alt} source={{ uri }} resizeMode={fit} style={{ width: '100%', height }} onError={() => setFailedId(assetId)} />;
}
