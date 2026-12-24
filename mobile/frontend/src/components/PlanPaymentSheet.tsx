import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme, createThemedStyles } from '../theme';
import { Button } from './Button';
import { Input } from './Input';
import { useApp } from '../context/AppContext';
import { createInquiry, createSubscriptionOrder } from '../services/api';
import type { Plan, PlanOfferInquiry } from '../types/hyperlocal';
import { sanitizeIndianPhoneInput, toIndianPhone } from '../utils/phoneValidation';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

// select      - Free plans activate instantly; paid plans submit an inquiry to Admin.
// success     - Free plan activated immediately.
// submitted   - Inquiry saved; Admin contacts owner for offline payment & activation.
// existing    - An open inquiry already exists for this business & plan.
// failed      - Error state with retry.
type Stage = 'select' | 'success' | 'submitted' | 'existing' | 'failed';

interface PlanPaymentSheetProps {
  visible: boolean;
  plan: Plan | null;
  businessId: string;
  businessName?: string;
  businessPhone?: string;
  businessWhatsapp?: string;
  businessEmail?: string;
  offerId?: string;
  replacing?: { planName: string; endsAt: string } | null;
  onActivated?: () => void;
  onInquirySubmitted?: (inquiry: PlanOfferInquiry) => void;
  onClose: () => void;
  onDone: () => void;
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

const makeIdempotencyKey = () => `inq-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export const PlanPaymentSheet: React.FC<PlanPaymentSheetProps> = ({
  visible,
  plan,
  businessId,
  businessName,
  businessPhone,
  businessWhatsapp,
  businessEmail,
  offerId,
  replacing,
  onActivated,
  onInquirySubmitted,
  onClose,
  onDone,
}) => {
  const { accessToken, currentUser } = useApp();
  const insets = useSafeAreaInsets();
  const [stage, setStage] = useState<Stage>('select');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [activeUntil, setActiveUntil] = useState<string | null>(null);
  const [submittedInquiry, setSubmittedInquiry] = useState<PlanOfferInquiry | null>(null);
  const [existingCode, setExistingCode] = useState<string>('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [note, setNote] = useState('');
  const idempotencyKeyRef = useRef(makeIdempotencyKey());

  useEffect(() => {
    if (!visible) return;
    setStage('select');
    setMessage('');
    setBusy(false);
    setActiveUntil(null);
    setSubmittedInquiry(null);
    setExistingCode('');
    setContactName(currentUser?.name || businessName || '');
    setContactPhone(sanitizeIndianPhoneInput(businessPhone || currentUser?.phone || '').digits);
    setWhatsapp(sanitizeIndianPhoneInput(businessWhatsapp || businessPhone || currentUser?.phone || '').digits);
    setContactEmail(businessEmail || currentUser?.email || '');
    setNote('');
    idempotencyKeyRef.current = makeIdempotencyKey();
  }, [visible, plan?._id, currentUser?.name, currentUser?.phone, currentUser?.email, businessName, businessPhone, businessWhatsapp, businessEmail]);

  const activateFree = async () => {
    if (!accessToken || !plan || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await createSubscriptionOrder(accessToken, plan._id, businessId);
      if (response.activated) {
        setActiveUntil(response.subscription?.endsAt ?? null);
        setStage('success');
        onActivated?.();
        return;
      }
      setMessage('Could not activate this free plan right now. Please try again.');
      setStage('failed');
    } catch (error: any) {
      setMessage(error?.message || 'Could not activate the free plan. Please try again.');
      setStage('failed');
    } finally {
      setBusy(false);
    }
  };

  const sendInquiry = async () => {
    if (!accessToken || !plan || busy) return;
    const normalizedPhone = toIndianPhone(contactPhone);
    if (!contactName.trim() || contactName.trim().length < 2) {
      setMessage('Please enter your contact name.');
      return;
    }
    if (!normalizedPhone) {
      setMessage('Please enter a valid 10-digit phone number.');
      return;
    }
    const normalizedWhatsapp = whatsapp.trim() ? toIndianPhone(whatsapp) || undefined : undefined;
    setBusy(true);
    setMessage('');
    try {
      const response = await createInquiry(accessToken, {
        inquiryType: offerId ? 'offer_posting' : 'subscription_plan',
        businessId,
        planId: plan._id,
        offerId: offerId || undefined,
        contactName: contactName.trim(),
        contactPhone: normalizedPhone,
        contactEmail: contactEmail.trim() || undefined,
        whatsapp: normalizedWhatsapp,
        note: note.trim() || undefined,
        idempotencyKey: idempotencyKeyRef.current,
      });
      setSubmittedInquiry(response.inquiry);
      setStage('submitted');
      onInquirySubmitted?.(response.inquiry);
    } catch (error: any) {
      if (error?.code === 'INQUIRY_ALREADY_OPEN') {
        setExistingCode(error?.details?.inquiryCode || '');
        setMessage(error?.message || 'An inquiry is already open for this plan.');
        setStage('existing');
        return;
      }
      setMessage(error?.message || 'Could not submit inquiry. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleClose = () => {
    if (busy) return;
    onClose();
  };

  if (!plan) return null;
  const isFree = Number(plan.price) === 0;
  const price = isFree ? 'FREE' : `₹${plan.price.toLocaleString('en-IN')}`;

  const renderState = (icon: IconName, tone: 'success' | 'warning' | 'info', title: string, text: string) => (
    <View style={styles.state}>
      <View style={[styles.stateBadge, tone === 'success' ? styles.badgeSuccess : tone === 'warning' ? styles.badgeWarning : styles.badgeInfo]}>
        <MaterialCommunityIcons name={icon} size={34} color={theme.colors.textInverse} />
      </View>
      <Text style={styles.stateTitle}>{title}</Text>
      <Text style={styles.stateText}>{text}</Text>
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} accessibilityLabel="Close plan dialog" />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title}>
              {stage === 'select'
                ? isFree ? 'Activate free plan' : 'Send Inquiry to Admin'
                : stage === 'success'
                  ? 'Plan activated'
                  : stage === 'submitted'
                    ? 'Inquiry sent'
                    : stage === 'existing'
                      ? 'Inquiry already open'
                      : 'Request failed'}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={handleClose} hitSlop={8}>
              <MaterialCommunityIcons name="close" size={22} color={theme.colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            bounces={false}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, theme.spacing.lg) }}
          >
            {stage === 'select' ? (
              <>
                <View style={styles.summary}>
                  <View style={styles.summaryCopy}>
                    <Text style={styles.planName}>{plan.name}</Text>
                    <Text style={styles.planMeta}>
                      {plan.durationDays} days{businessName ? ` · ${businessName}` : ''}
                    </Text>
                  </View>
                  <Text style={styles.price}>{price}</Text>
                </View>

                {replacing ? (
                  <View style={styles.replaceNote}>
                    <MaterialCommunityIcons name="swap-horizontal" size={18} color={theme.colors.warning} />
                    <Text style={styles.replaceText}>
                      Once activated by Admin, this replaces {replacing.planName} (valid until {formatDate(replacing.endsAt)}).
                    </Text>
                  </View>
                ) : null}

                {isFree ? (
                  <>
                    <View style={styles.freeNote}>
                      <MaterialCommunityIcons name="gift-outline" size={20} color={theme.colors.success} />
                      <Text style={styles.freeNoteText}>
                        No payment required. Activate instantly to start posting offers for {plan.durationDays} days.
                      </Text>
                    </View>
                    {message ? <Text style={styles.error}>{message}</Text> : null}
                    <Button label="Activate Free Plan" onPress={activateFree} loading={busy} fullWidth style={styles.cta} />
                    <View style={styles.secureRow}>
                      <MaterialCommunityIcons name="check-decagram-outline" size={14} color={theme.colors.textMuted} />
                      <Text style={styles.secureText}>Instant activation · no payment needed</Text>
                    </View>
                  </>
                ) : (
                  <>
                    <View style={styles.infoBanner}>
                      <MaterialCommunityIcons name="account-tie-outline" size={20} color={theme.colors.primary} />
                      <Text style={styles.infoBannerText}>
                        No online payment needed. Submit your inquiry and our admin team will contact you to collect payment offline (UPI / Bank / Cash) and activate your plan.
                      </Text>
                    </View>

                    <Input
                      label="Contact name *"
                      value={contactName}
                      onChangeText={setContactName}
                      placeholder="Your name"
                    />
                    <Input
                      label="Phone number *"
                      value={contactPhone}
                      onChangeText={(value) => setContactPhone(sanitizeIndianPhoneInput(value).digits)}
                      keyboardType="phone-pad"
                      maxLength={10}
                      placeholder="10-digit mobile number"
                    />
                    <Input
                      label="WhatsApp number"
                      value={whatsapp}
                      onChangeText={(value) => setWhatsapp(sanitizeIndianPhoneInput(value).digits)}
                      keyboardType="phone-pad"
                      maxLength={10}
                      placeholder="Optional WhatsApp number"
                    />
                    <Input
                      label="Email"
                      value={contactEmail}
                      onChangeText={setContactEmail}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      placeholder="Optional email address"
                    />
                    <Input
                      label="Note for Admin"
                      value={note}
                      onChangeText={setNote}
                      multiline
                      placeholder="Preferred call time or questions (optional)"
                    />

                    {message ? <Text style={styles.error}>{message}</Text> : null}
                    <Button label="Send Inquiry to Admin" onPress={sendInquiry} loading={busy} fullWidth style={styles.cta} />
                    <View style={styles.secureRow}>
                      <MaterialCommunityIcons name="shield-check-outline" size={14} color={theme.colors.textMuted} />
                      <Text style={styles.secureText}>Offline payment verified & activated by Admin</Text>
                    </View>
                  </>
                )}
              </>
            ) : null}

            {stage === 'success' ? (
              <>
                {renderState(
                  'check',
                  'success',
                  `${plan.name} is active`,
                  `${activeUntil ? `Valid until ${formatDate(activeUntil)}. ` : ''}This is now the current plan for ${businessName || 'your business'}, so you can start posting offers.`
                )}
                <Button label="Done" onPress={onDone} fullWidth style={styles.cta} />
              </>
            ) : null}

            {stage === 'submitted' ? (
              <>
                {renderState(
                  'send-check',
                  'info',
                  `Inquiry ${submittedInquiry?.inquiryCode || ''} sent`,
                  `Status: New. Our admin team will reach out on ${submittedInquiry?.contactSnapshot?.phone || contactPhone} to complete offline payment and activate ${plan.name}.`
                )}
                <Button label="Done" onPress={onDone} fullWidth style={styles.cta} />
              </>
            ) : null}

            {stage === 'existing' ? (
              <>
                {renderState(
                  'clock-outline',
                  'warning',
                  existingCode ? `Inquiry ${existingCode} is open` : 'Inquiry already open',
                  message || 'Our team is already processing your open inquiry for this plan.'
                )}
                <Button label="Got it" onPress={onDone} fullWidth style={styles.cta} />
              </>
            ) : null}

            {stage === 'failed' ? (
              <>
                {renderState('alert-circle-outline', 'warning', 'Could not complete request', message)}
                <Button label="Try again" onPress={() => { setMessage(''); setStage('select'); }} fullWidth style={styles.cta} />
              </>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = createThemedStyles((c) => ({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.overlay },
  sheet: {
    maxHeight: '92%',
    backgroundColor: c.surface,
    borderTopLeftRadius: theme.radius.xl,
    borderTopRightRadius: theme.radius.xl,
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.sm,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border, marginBottom: theme.spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: theme.spacing.sm },
  title: { ...theme.typography.h3, color: c.text },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    padding: theme.spacing.md,
    borderRadius: theme.radius.lg,
    backgroundColor: c.surfaceAlt,
    marginBottom: theme.spacing.md,
  },
  summaryCopy: { flex: 1 },
  planName: { ...theme.typography.bodyBold, color: c.text },
  planMeta: { ...theme.typography.caption, color: c.textSecondary, marginTop: 2 },
  price: { ...theme.typography.h3, color: c.text },
  freeNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    padding: theme.spacing.md,
    borderRadius: theme.radius.lg,
    backgroundColor: c.successLight,
    marginBottom: theme.spacing.md,
  },
  freeNoteText: { ...theme.typography.caption, flex: 1, color: c.text, lineHeight: 18 },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.sm,
    padding: theme.spacing.md,
    borderRadius: theme.radius.lg,
    backgroundColor: c.primaryLight,
    marginBottom: theme.spacing.md,
  },
  infoBannerText: { ...theme.typography.caption, flex: 1, color: c.text, lineHeight: 18 },
  replaceNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.xs,
    padding: theme.spacing.sm,
    borderRadius: theme.radius.md,
    backgroundColor: c.surfaceAlt,
    marginBottom: theme.spacing.md,
  },
  replaceText: { ...theme.typography.caption, flex: 1, color: c.textSecondary },
  error: { ...theme.typography.caption, color: c.danger, marginTop: theme.spacing.xs, marginBottom: theme.spacing.xs },
  cta: { marginTop: theme.spacing.md },
  secureRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: theme.spacing.sm },
  secureText: { ...theme.typography.tiny, color: c.textMuted },
  state: { alignItems: 'center', paddingVertical: theme.spacing.lg, gap: theme.spacing.sm },
  stateBadge: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  badgeSuccess: { backgroundColor: c.success },
  badgeWarning: { backgroundColor: c.warning },
  badgeInfo: { backgroundColor: c.primary },
  stateTitle: { ...theme.typography.h3, color: c.text, textAlign: 'center' },
  stateText: { ...theme.typography.body, color: c.textSecondary, textAlign: 'center', lineHeight: 20 },
}));
