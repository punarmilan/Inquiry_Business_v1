import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { theme } from '../theme';
export function PaginationFooter({ loading, error, hasMore, loadMore, refresh }: {
  loading: boolean; error: string; hasMore: boolean; loadMore: () => void; refresh: () => void;
}) {
  return <View style={{ alignItems: 'center', padding: 12 }}>
    {loading ? <ActivityIndicator color={theme.colors.primary} /> : null}
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    {!loading && (error || hasMore) ? <Pressable accessibilityRole="button" onPress={hasMore ? loadMore : refresh} style={{ padding: 12 }}><Text style={{ color: theme.colors.primary }}>{error ? 'Retry' : 'Load more'}</Text></Pressable> : null}
  </View>;
}
