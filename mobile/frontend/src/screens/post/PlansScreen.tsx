import React, { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { DynamicRenderer } from '../../components/DynamicRenderer';
import { useUIPage } from '../../hooks/useUIPage';
import { ScreenContainer } from '../../components/ScreenContainer';
import { PlansSkeleton } from '../../components/SkeletonPresets';
import { Button } from '../../components/Button';
import { PlanPaymentSheet } from '../../components/PlanPaymentSheet';
import { listMyBusinesses, listMyInquiries, listPlans } from '../../services/api';
import type { Business, InquiryStatus, Plan, PlanOfferInquiry, Subscription } from '../../types/hyperlocal';
import { useApp } from '../../context/AppContext';
import { theme, createThemedStyles } from '../../theme';
import {
  formatPlanDate,
  formatQuota,
  isSubscriptionActive,
  subscriptionDaysLeft,
  subscriptionPlanId,
  subscriptionPlanName,
} from '../../utils/subscription';

const INQUIRY_STATUS_META: Record<InquiryStatus, { label: string; color: string }> = {
  new: { label: 'New', color: theme.colors.primary },
  contacted: { label: 'Contacted', color: theme.colors.secondary },
  payment_pending: { label: 'Payment Pending', color: theme.colors.warning },
  payment_verified: { label: 'Payment Verified', color: theme.colors.success },
  activated: { label: 'Activated', color: theme.colors.success },
  rejected: { label: 'Rejected', color: theme.colors.danger },
};

export const PlansScreen: React.FC<any> = ({ route, navigation }) => {
  const appearance = useUIPage('plans');
  const { accessToken, refreshBusinesses } = useApp();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [purchasesOnHold, setPurchasesOnHold] = useState(false);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [inquiries, setInquiries] = useState<PlanOfferInquiry[]>([]);
  const [selectedBusiness, setSelectedBusiness] = useState(route.params?.businessId || '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState<{ plan: Plan | null; visible: boolean }>({ plan: null, visible: false });

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const [plansResponse, businessResponse, inquiriesResponse] = await Promise.all([
        listPlans(),
        accessToken ? listMyBusinesses(accessToken) : Promise.resolve({ data: [] } as any),
        accessToken ? listMyInquiries(accessToken, { limit: 15 }).catch(() => ({ data: [] as PlanOfferInquiry[] })) : Promise.resolve({ data: [] as PlanOfferInquiry[] }),
      ]);
      setPlans(plansResponse.data);
      setPurchasesOnHold(Boolean(plansResponse.purchasesOnHold));
      setBusinesses(businessResponse.data);
      setInquiries(inquiriesResponse.data || []);
      setSelectedBusiness((current: string) => current || businessResponse.data[0]?._id || '');
    } catch (loadError: any) {
      setPlans([]);
      setError(loadError?.message || 'Could not load subscription plans.');
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const choose = (plan: Plan) => {
    if (!accessToken || !selectedBusiness) {
      Alert.alert('Business required', 'Create or select a business first.');
      return;
    }
    setSheet({ plan, visible: true });
  };

  const selectedBusinessRecord = businesses.find((business) => business._id === selectedBusiness);
  const selectedBusinessName = selectedBusinessRecord?.name;
  // The plan this business is on right now (null once it has expired).
  const activeSubscription = selectedBusinessRecord?.activeSubscription;
  const currentSubscription = isSubscriptionActive(activeSubscription) ? activeSubscription : null;
  const currentPlanId = subscriptionPlanId(currentSubscription);
  const currentPlanName = subscriptionPlanName(currentSubscription);

  const businessInquiries = inquiries.filter((inq) => {
    const bizId = typeof inq.business === 'string' ? inq.business : inq.business?._id;
    return !selectedBusiness || bizId === selectedBusiness;
  });

  return (
    <ScreenContainer dynamicBackgroundColor={appearance.backgroundColor}>
      <View style={[styles.top, appearance.header]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={navigation.goBack} style={styles.back}>
          <MaterialCommunityIcons name="arrow-left" color={appearance.iconColor} size={24} />
        </Pressable>
        <Text style={[styles.title, appearance.title]}>Business Plans</Text>
      </View>
      <ScrollView contentContainerStyle={[styles.content, appearance.content]}>
        <DynamicRenderer pageKey="plans" slot="beforeContent" />
        {!!appearance.copy('promotionalLabel', '') && <Text accessibilityLabel="Promotion" style={styles.popular}>{appearance.copy('promotionalLabel', '')}</Text>}
        <Text style={styles.heading}>{purchasesOnHold ? 'Choose a free plan' : 'Choose the right plan'}</Text>
        <Text style={styles.subheading}>
          {purchasesOnHold
            ? 'Paid plan purchases are currently on hold. Activate an available free plan below to start posting offers.'
            : 'Free plans activate instantly. For paid plans, send an inquiry to Admin for offline payment and activation.'}
        </Text>

        {purchasesOnHold ? (
          <View style={styles.holdBanner}>
            <MaterialCommunityIcons name="gift-outline" size={20} color={theme.colors.success} />
            <Text style={styles.holdBannerText}>
              Free posting mode is active. Pick a 1 month, 2 months, or custom free plan with no payment needed.
            </Text>
          </View>
        ) : null}

        {businesses.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.businessRow}>
            {businesses.map((business) => (
              <Pressable
                key={business._id}
                onPress={() => setSelectedBusiness(business._id)}
                style={[styles.businessChip, selectedBusiness === business._id && styles.businessActive]}
              >
                <Text style={[styles.businessText, selectedBusiness === business._id && styles.businessTextActive]}>
                  {business.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        )}

        {loading ? <PlansSkeleton count={2} /> : null}

        {!loading && error ? (
          <View style={styles.messageCard}>
            <MaterialCommunityIcons name="cloud-alert-outline" size={28} color={theme.colors.danger} />
            <Text style={styles.errorTitle}>Plans could not be loaded</Text>
            <Text style={styles.empty}>{error}</Text>
            <Button label="Retry" variant="outline" onPress={() => load()} />
          </View>
        ) : null}

        {/* Which plan the business is on right now, so it is obvious after buying. */}
        {!loading && !error && selectedBusiness ? (
          currentSubscription ? (
            <CurrentPlanCard subscription={currentSubscription} businessName={selectedBusinessName} />
          ) : (
            <View style={styles.noPlan}>
              <MaterialCommunityIcons name="information-outline" size={20} color={theme.colors.textSecondary} />
              <Text style={styles.noPlanText}>
                {selectedBusinessName ? `${selectedBusinessName} has` : 'You have'} no active plan. {purchasesOnHold ? 'Activate a free plan below' : 'Choose a plan below'} to start posting offers.
              </Text>
            </View>
          )
        ) : null}

        {!loading && !error && businessInquiries.length > 0 ? (
          <View style={styles.inquiriesBox}>
            <Text style={styles.inquiriesHeading}>Your plan & offer inquiries</Text>
            {businessInquiries.slice(0, 5).map((inq) => {
              const meta = INQUIRY_STATUS_META[inq.status] || { label: inq.status, color: theme.colors.textSecondary };
              const planLabel = inq.planSnapshot?.name || (typeof inq.plan === 'object' && inq.plan?.name) || 'Offer Inquiry';
              return (
                <View key={inq._id} style={styles.inquiryRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.inquiryTitle}>{planLabel} · ₹{Number(inq.requestedAmount || 0).toLocaleString('en-IN')}</Text>
                    <Text style={styles.inquiryCode}>{inq.inquiryCode} · {formatPlanDate(inq.createdAt)}</Text>
                    {inq.status === 'rejected' && inq.rejectionReason ? (
                      <Text style={styles.inquiryReject}>Reason: {inq.rejectionReason}</Text>
                    ) : null}
                  </View>
                  <Text style={[styles.inquiryStatus, { color: meta.color, borderColor: meta.color }]}>{meta.label}</Text>
                </View>
              );
            })}
          </View>
        ) : null}

        {!loading && !error
          ? plans.map((plan, index) => {
              const isCurrent = currentPlanId === plan._id;
              const isFree = Number(plan.price) === 0;
              const hasOpenInquiry = businessInquiries.some((inq) => {
                const pid = typeof inq.plan === 'string' ? inq.plan : inq.plan?._id;
                return pid === plan._id && ['new', 'contacted', 'payment_pending', 'payment_verified'].includes(inq.status);
              });
              return (
              <View key={plan._id} style={[styles.card, appearance.card, appearance.option('planLayout') === 'compact' && { padding: 12, marginBottom: 10 }, index === 1 && !isCurrent && styles.featured, isCurrent && styles.currentPlanBorder]}>
                {isCurrent ? <Text style={styles.currentTag}>CURRENT PLAN</Text> : isFree ? <Text style={styles.freeTag}>FREE PLAN</Text> : index === 1 && <Text style={styles.popular}>POPULAR</Text>}
                <Text style={styles.planName}>{plan.name}</Text>
                <Text style={styles.planDescription}>{plan.description}</Text>
                <View style={styles.priceRow}>
                  {isFree ? (
                    <>
                      <Text style={styles.price}>FREE</Text>
                      <Text style={styles.period}> · {plan.durationDays} days</Text>
                    </>
                  ) : (
                    <>
                      <Text style={styles.currency}>₹</Text>
                      <Text style={styles.price}>{plan.price.toLocaleString('en-IN')}</Text>
                      <Text style={styles.period}>/{plan.billingPeriod} · {plan.durationDays} days</Text>
                    </>
                  )}
                </View>
                <Feature text={plan.offerPostingLimit === -1 ? 'Unlimited offer posts' : `${plan.offerPostingLimit} offer posts per period`} />
                <Feature text={plan.maximumActiveOffers === -1 ? 'Unlimited active offers' : `${plan.maximumActiveOffers} active offers`} />
                <Feature text={`${plan.imagesPerOffer} images per offer`} />
                <Feature text={plan.analyticsAccess ? 'Business analytics included' : 'Basic offer insights'} />
                <Feature text={`${plan.featuredOfferAllowance} featured offer allowance`} />
                <Button
                  label={
                    isCurrent
                      ? 'Current plan'
                      : isFree
                        ? currentSubscription ? 'Switch to free plan' : 'Activate Free Plan'
                        : hasOpenInquiry ? 'Inquiry Sent' : 'Send Inquiry to Admin'
                  }
                  variant={isCurrent || hasOpenInquiry ? 'outline' : 'primary'}
                  disabled={isCurrent || hasOpenInquiry}
                  onPress={() => choose(plan)}
                  fullWidth
                  style={styles.button}
                />
              </View>
              );
            })
          : null}

        {!plans.length && !loading && !error ? (
          <View style={styles.messageCard}>
            <Text style={styles.empty}>
              {purchasesOnHold
                ? 'Paid plans are currently on hold and no free plans are available right now. Please check back soon.'
                : 'No active plans are configured yet.'}
            </Text>
            <Button label="Refresh plans" variant="outline" onPress={() => load()} />
          </View>
        ) : null}

        {!purchasesOnHold ? (
          <Text style={styles.security}>
            <MaterialCommunityIcons name="shield-check-outline" size={16} /> Free plans activate instantly. Paid plans are verified offline and activated by InquiryExperts Admin.
          </Text>
        ) : null}
        <DynamicRenderer pageKey="plans" slot="afterContent" />
      </ScrollView>

      <PlanPaymentSheet
        visible={sheet.visible}
        plan={sheet.plan}
        businessId={selectedBusiness}
        businessName={selectedBusinessName}
        businessPhone={selectedBusinessRecord?.phone}
        businessWhatsapp={selectedBusinessRecord?.whatsapp}
        businessEmail={selectedBusinessRecord?.email}
        replacing={currentSubscription && currentPlanName ? { planName: currentPlanName, endsAt: currentSubscription.endsAt } : null}
        onActivated={() => {
          load(true);
          refreshBusinesses();
        }}
        onInquirySubmitted={() => {
          load(true);
        }}
        onClose={() => setSheet((current) => ({ ...current, visible: false }))}
        onDone={() => setSheet((current) => ({ ...current, visible: false }))}
      />
    </ScreenContainer>
  );
};

const UsageRow = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.usageRow}>
    <Text style={styles.usageLabel}>{label}</Text>
    <Text style={styles.usageValue}>{value}</Text>
  </View>
);

const CurrentPlanCard = ({ subscription, businessName }: { subscription: Subscription; businessName?: string }) => {
  const days = subscriptionDaysLeft(subscription);
  const expiringSoon = days <= 7;
  return (
    <View style={styles.currentCard}>
      <View style={styles.currentHeader}>
        <MaterialCommunityIcons name="check-decagram" size={18} color={theme.colors.success} />
        <Text style={styles.currentLabel} numberOfLines={1}>
          YOUR CURRENT PLAN{businessName ? ` · ${businessName.toUpperCase()}` : ''}
        </Text>
      </View>
      <Text style={styles.currentName}>{subscriptionPlanName(subscription) || 'Active plan'}</Text>
      <Text style={[styles.currentValidity, expiringSoon && styles.currentExpiring]}>
        Valid until {formatPlanDate(subscription.endsAt)} · {days === 0 ? 'expires today' : `${days} day${days === 1 ? '' : 's'} left`}
      </Text>
      <View style={styles.currentDivider} />
      <UsageRow label="Offer posts" value={formatQuota(subscription.usage?.offersPosted ?? 0, subscription.quota.offerPostingLimit)} />
      {subscription.quota.featuredOfferAllowance > 0 ? (
        <UsageRow label="Featured offers" value={formatQuota(subscription.usage?.featuredOffersUsed ?? 0, subscription.quota.featuredOfferAllowance)} />
      ) : null}
      <UsageRow label="Images per offer" value={String(subscription.quota.imagesPerOffer)} />
    </View>
  );
};

const Feature = ({ text }: { text: string }) => (
  <View style={styles.feature}>
    <MaterialCommunityIcons name="check-circle" size={19} color={theme.colors.success} />
    <Text style={styles.featureText}>{text}</Text>
  </View>
);

const styles = createThemedStyles((c) => ({
  top: {
    height: 58,
    backgroundColor: c.surface,
    flexDirection: 'row',
    alignItems: 'center',
  },
  back: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...theme.typography.h3,
    color: c.text,
  },
  content: {
    padding: 18,
    paddingBottom: 100,
  },
  heading: {
    ...theme.typography.h1,
    color: c.text,
    textAlign: 'center',
  },
  subheading: {
    ...theme.typography.body,
    color: c.textSecondary,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 18,
  },
  businessRow: {
    gap: 8,
    paddingBottom: 14,
  },
  businessChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: c.border,
  },
  businessActive: {
    backgroundColor: c.secondary,
    borderColor: c.secondary,
  },
  businessText: {
    ...theme.typography.caption,
    color: c.text,
  },
  businessTextActive: {
    color: c.textInverse,
  },
  card: {
    backgroundColor: c.surface,
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: c.border,
    marginBottom: 14,
  },
  featured: {
    borderColor: c.primary,
    borderWidth: 2,
  },
  popular: {
    alignSelf: 'flex-start',
    backgroundColor: c.primary,
    color: c.textInverse,
    fontWeight: '900',
    fontSize: 10,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 99,
    marginBottom: 8,
  },
  planName: {
    ...theme.typography.h2,
    color: c.text,
  },
  planDescription: {
    ...theme.typography.caption,
    color: c.textSecondary,
    marginTop: 4,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginVertical: 16,
  },
  currency: {
    ...theme.typography.h3,
    color: c.primary,
  },
  price: {
    fontSize: 34,
    fontWeight: '900',
    color: c.text,
  },
  period: {
    ...theme.typography.caption,
    color: c.textMuted,
  },
  feature: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 9,
  },
  featureText: {
    ...theme.typography.body,
    color: c.textSecondary,
  },
  button: {
    marginTop: 20,
  },
  messageCard: {
    alignItems: 'center',
    gap: 12,
    padding: 20,
  },
  errorTitle: {
    ...theme.typography.bodyBold,
    color: c.danger,
  },
  empty: {
    ...theme.typography.body,
    textAlign: 'center',
    color: c.textSecondary,
  },
  currentCard: {
    backgroundColor: c.successLight,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: c.success,
    padding: 18,
    marginBottom: 16,
  },
  currentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  currentLabel: {
    ...theme.typography.tiny,
    flexShrink: 1,
    fontWeight: '800',
    letterSpacing: 0.6,
    color: c.success,
  },
  currentName: {
    ...theme.typography.h2,
    color: c.text,
    marginTop: 6,
  },
  currentValidity: {
    ...theme.typography.caption,
    color: c.textSecondary,
    marginTop: 4,
  },
  currentExpiring: {
    color: c.warning,
    fontWeight: '700',
  },
  currentDivider: {
    height: 1,
    backgroundColor: c.border,
    marginVertical: 12,
  },
  usageRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
  },
  usageLabel: {
    ...theme.typography.caption,
    color: c.textSecondary,
  },
  usageValue: {
    ...theme.typography.caption,
    fontWeight: '700',
    color: c.text,
  },
  currentPlanBorder: {
    borderColor: c.success,
    borderWidth: 2,
  },
  currentTag: {
    alignSelf: 'flex-start',
    backgroundColor: c.success,
    color: c.textInverse,
    fontWeight: '900',
    fontSize: 10,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 99,
    marginBottom: 8,
    overflow: 'hidden',
  },
  freeTag: {
    alignSelf: 'flex-start',
    backgroundColor: c.successLight,
    color: c.success,
    fontWeight: '900',
    fontSize: 10,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 99,
    marginBottom: 8,
    overflow: 'hidden',
  },
  holdBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 16,
    backgroundColor: c.successLight,
    borderWidth: 1,
    borderColor: c.success,
    marginBottom: 14,
  },
  holdBannerText: {
    ...theme.typography.caption,
    flex: 1,
    color: c.text,
    lineHeight: 18,
  },
  noPlan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 16,
    backgroundColor: c.surfaceAlt,
    marginBottom: 16,
  },
  noPlanText: {
    ...theme.typography.caption,
    flex: 1,
    color: c.textSecondary,
  },
  security: {
    ...theme.typography.caption,
    color: c.secondary,
    textAlign: 'center',
    marginTop: 8,
  },
  inquiriesBox: {
    backgroundColor: c.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border,
    padding: 14,
    marginBottom: 16,
    gap: 10,
  },
  inquiriesHeading: {
    ...theme.typography.bodyBold,
    color: c.text,
  },
  inquiryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: c.divider,
  },
  inquiryTitle: {
    ...theme.typography.caption,
    fontWeight: '700',
    color: c.text,
  },
  inquiryCode: {
    ...theme.typography.tiny,
    color: c.textMuted,
    marginTop: 2,
  },
  inquiryReject: {
    ...theme.typography.tiny,
    color: c.danger,
    marginTop: 3,
  },
  inquiryStatus: {
    ...theme.typography.tiny,
    fontWeight: '800',
    borderWidth: 1,
    borderRadius: 99,
    paddingHorizontal: 9,
    paddingVertical: 4,
    overflow: 'hidden',
  },
}));
