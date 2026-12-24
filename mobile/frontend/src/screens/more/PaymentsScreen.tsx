import { useCursorList } from '../../hooks/useCursorList';
import { PaginationFooter } from '../../components/PaginationFooter';
import React, { useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ScreenContainer } from '../../components/ScreenContainer';
import { ListRowSkeleton } from '../../components/SkeletonPresets';
import { IconButton } from '../../components/IconButton';
import { useApp } from '../../context/AppContext';
import type { BackendPayment, PaymentMethod } from '../../services/api';
import type { InquiryStatus, PlanOfferInquiry } from '../../types/hyperlocal';
import type { MoreStackParamList } from '../../navigation/types';
import { theme, createThemedStyles } from '../../theme';

type Props = NativeStackScreenProps<MoreStackParamList, 'Payments'>;
type TabMode = 'inquiries' | 'payments';

const typeLabel: Record<BackendPayment['type'], string> = {
  subscription: 'Subscription',
  service: 'Service payment',
  promotion: 'Promotion',
  refund: 'Refund',
};

const statusLabel: Record<BackendPayment['status'], string> = {
  created: 'Awaiting payment',
  pending_verification: 'Pending verification',
  verified: 'Paid',
  failed: 'Failed',
  refunded: 'Refunded',
  cancelled: 'Cancelled',
  expired: 'Expired',
};

const inquiryStatusLabel: Record<InquiryStatus, string> = {
  new: 'New',
  contacted: 'Contacted',
  payment_pending: 'Payment Pending',
  payment_verified: 'Payment Verified',
  activated: 'Activated',
  rejected: 'Rejected',
};

const methodLabel: Record<PaymentMethod, string> = { upi: 'UPI', card: 'Card', netbanking: 'Netbanking' };

const populatedField = (value: { name?: string } | string | undefined | null): string | undefined =>
  value && typeof value === 'object' ? value.name : undefined;

const PaymentRow = ({ item }: { item: BackendPayment }) => {
  const booking = typeof item.booking === 'object' ? item.booking : undefined;
  const categoryName = item.type === 'service' ? populatedField(booking?.category) : undefined;
  const providerName = item.type === 'service' ? populatedField(booking?.worker) : undefined;
  const method = item.metadata?.preferredMethod ? methodLabel[item.metadata.preferredMethod] : undefined;
  const subtitle = [providerName, item.orderId].filter(Boolean).join(' · ');
  const dateLine = [new Date(item.createdAt).toLocaleString('en-IN'), method].filter(Boolean).join(' · ');
  return (
    <View style={styles.row}>
      <View style={styles.icon}>
        <MaterialCommunityIcons name={item.type === 'refund' ? 'cash-refund' : 'receipt-text-outline'} size={22} color={theme.colors.primary} />
      </View>
      <View style={styles.copy}>
        <Text style={styles.type}>{categoryName || typeLabel[item.type]}</Text>
        <Text style={styles.order}>{subtitle}</Text>
        <Text style={styles.date}>{dateLine}</Text>
      </View>
      <View style={styles.amountWrap}>
        <Text style={styles.amount}>₹{Number(item.amount || 0).toLocaleString('en-IN')}</Text>
        <Text style={styles.status}>{statusLabel[item.status]}</Text>
      </View>
    </View>
  );
};

const InquiryRow = ({ item }: { item: PlanOfferInquiry }) => {
  const planName = item.planSnapshot?.name || (typeof item.plan === 'object' ? item.plan?.name : undefined);
  const businessName = typeof item.business === 'object' ? item.business?.name : undefined;
  const offerTitle = item.offerSnapshot?.title || (typeof item.offer === 'object' ? item.offer?.title : undefined);
  const heading = planName || offerTitle || item.inquiryType.replace(/_/g, ' ');
  const subtitle = [businessName, item.inquiryCode].filter(Boolean).join(' · ');
  const refNote = item.offlinePayment?.reference ? ` · Ref: ${item.offlinePayment.reference}` : '';
  return (
    <View style={styles.row}>
      <View style={styles.icon}>
        <MaterialCommunityIcons name="file-document-edit-outline" size={22} color={theme.colors.primary} />
      </View>
      <View style={styles.copy}>
        <Text style={styles.type}>{heading}</Text>
        <Text style={styles.order}>{subtitle}</Text>
        <Text style={styles.date}>{new Date(item.createdAt).toLocaleString('en-IN')}{refNote}</Text>
        {item.status === 'rejected' && item.rejectionReason ? (
          <Text style={styles.rejectText}>Reason: {item.rejectionReason}</Text>
        ) : null}
      </View>
      <View style={styles.amountWrap}>
        <Text style={styles.amount}>₹{Number(item.requestedAmount || 0).toLocaleString('en-IN')}</Text>
        <Text style={styles.status}>{inquiryStatusLabel[item.status] || item.status}</Text>
      </View>
    </View>
  );
};

export const PaymentsScreen: React.FC<Props> = ({ navigation }) => {
  const { accessToken } = useApp();
  const [tab, setTab] = useState<TabMode>('inquiries');
  const inquiriesPage = useCursorList<PlanOfferInquiry>('/inquiries/mine', accessToken, {}, !!accessToken && tab === 'inquiries');
  const paymentsPage = useCursorList<BackendPayment>('/payments/mine', accessToken, {}, !!accessToken && tab === 'payments');

  return (
    <ScreenContainer>
      <View style={styles.header}>
        <IconButton name="arrow-left" accessibilityLabel="Back" onPress={() => navigation.goBack()} />
        <Text style={styles.title}>Inquiries & Payments</Text>
      </View>

      <View style={styles.tabs}>
        <Pressable onPress={() => setTab('inquiries')} style={[styles.tab, tab === 'inquiries' && styles.tabActive]}>
          <Text style={[styles.tabText, tab === 'inquiries' && styles.tabTextActive]}>Plan Inquiries</Text>
        </Pressable>
        <Pressable onPress={() => setTab('payments')} style={[styles.tab, tab === 'payments' && styles.tabActive]}>
          <Text style={[styles.tabText, tab === 'payments' && styles.tabTextActive]}>Payment History</Text>
        </Pressable>
      </View>

      {tab === 'inquiries' ? (
        inquiriesPage.loading && !inquiriesPage.items.length ? (
          <ListRowSkeleton count={5} />
        ) : (
          <FlatList
            onEndReached={inquiriesPage.loadMore}
            onEndReachedThreshold={0.4}
            ListFooterComponent={<PaginationFooter {...inquiriesPage} />}
            data={inquiriesPage.items}
            keyExtractor={(item) => item._id}
            contentContainerStyle={styles.list}
            refreshControl={<RefreshControl refreshing={inquiriesPage.loading} onRefresh={inquiriesPage.refresh} colors={[theme.colors.primary]} />}
            ListEmptyComponent={
              inquiriesPage.error ? (
                <View style={styles.center}>
                  <MaterialCommunityIcons name="alert-circle-outline" size={46} color={theme.colors.danger} />
                  <Text style={styles.emptyTitle}>Could not load inquiries.</Text>
                  <Text style={styles.errorText}>{inquiriesPage.error}</Text>
                  <Pressable onPress={inquiriesPage.refresh} style={styles.retry}><Text style={styles.retryText}>Retry</Text></Pressable>
                </View>
              ) : (
                <View style={styles.center}>
                  <MaterialCommunityIcons name="file-document-outline" size={46} color={theme.colors.textMuted} />
                  <Text style={styles.emptyTitle}>No inquiries yet.</Text>
                  <Text style={styles.emptyHint}>Select a paid plan to send an inquiry to Admin.</Text>
                </View>
              )
            }
            renderItem={({ item }) => <InquiryRow item={item} />}
          />
        )
      ) : paymentsPage.loading && !paymentsPage.items.length ? (
        <ListRowSkeleton count={6} />
      ) : (
        <FlatList
          onEndReached={paymentsPage.loadMore}
          onEndReachedThreshold={0.4}
          ListFooterComponent={<PaginationFooter {...paymentsPage} />}
          data={paymentsPage.items}
          keyExtractor={(item) => item._id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={paymentsPage.loading} onRefresh={paymentsPage.refresh} colors={[theme.colors.primary]} />}
          ListEmptyComponent={
            paymentsPage.error ? (
              <View style={styles.center}>
                <MaterialCommunityIcons name="alert-circle-outline" size={46} color={theme.colors.danger} />
                <Text style={styles.emptyTitle}>Could not load payments.</Text>
                <Text style={styles.errorText}>{paymentsPage.error}</Text>
                <Pressable onPress={paymentsPage.refresh} style={styles.retry}><Text style={styles.retryText}>Retry</Text></Pressable>
              </View>
            ) : (
              <View style={styles.center}>
                <MaterialCommunityIcons name="receipt-text-outline" size={46} color={theme.colors.textMuted} />
                <Text style={styles.emptyTitle}>No payments yet.</Text>
              </View>
            )
          }
          renderItem={({ item }) => <PaymentRow item={item} />}
        />
      )}
    </ScreenContainer>
  );
};

const styles = createThemedStyles((c) => ({
  header: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, paddingHorizontal: theme.spacing.sm, paddingVertical: theme.spacing.xs },
  title: { ...theme.typography.h2, color: c.text },
  tabs: { flexDirection: 'row', marginHorizontal: theme.spacing.lg, marginBottom: theme.spacing.xs, padding: 4, borderRadius: theme.radius.lg, backgroundColor: c.surfaceAlt },
  tab: { flex: 1, paddingVertical: 9, borderRadius: theme.radius.md, alignItems: 'center' },
  tabActive: { backgroundColor: c.surface },
  tabText: { ...theme.typography.caption, fontWeight: '700', color: c.textSecondary },
  tabTextActive: { color: c.primary },
  list: { padding: theme.spacing.lg, paddingBottom: theme.spacing.xxxl, flexGrow: 1 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm, padding: theme.spacing.sm, marginBottom: theme.spacing.sm, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  icon: { width: 42, height: 42, borderRadius: theme.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: c.primaryLight },
  copy: { flex: 1 },
  type: { ...theme.typography.bodyBold, color: c.text },
  order: { ...theme.typography.caption, color: c.textSecondary, marginTop: 3 },
  date: { ...theme.typography.tiny, color: c.textMuted, marginTop: 3 },
  rejectText: { ...theme.typography.tiny, color: c.danger, marginTop: 3 },
  amountWrap: { alignItems: 'flex-end' },
  amount: { ...theme.typography.bodyBold, color: c.text },
  status: { ...theme.typography.tiny, color: c.primaryDark, marginTop: 4, textAlign: 'right' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: theme.spacing.xl },
  emptyTitle: { ...theme.typography.bodyBold, color: c.text, marginTop: theme.spacing.sm },
  emptyHint: { ...theme.typography.caption, color: c.textMuted, marginTop: 4, textAlign: 'center' },
  errorText: { ...theme.typography.caption, color: c.danger, textAlign: 'center', marginTop: theme.spacing.xs },
  retry: { marginTop: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.sm, borderRadius: theme.radius.pill, backgroundColor: c.primary },
  retryText: { ...theme.typography.bodyBold, color: c.textInverse },
}));
