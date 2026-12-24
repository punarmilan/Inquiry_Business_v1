import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ScrollView, View, Text, TextInput, Pressable } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { theme, createThemedStyles } from '../../theme';
import { DynamicRenderer } from '../../components/DynamicRenderer';
import { useUIPage } from '../../hooks/useUIPage';
import { ScreenContainer } from '../../components/ScreenContainer';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { StagingTesterModal } from '../../components/StagingTesterModal';
import { useApp } from '../../context/AppContext';
import { API_BASE_URL } from '../../services/api';
import { isAllowedStagingApiOrigin } from '../../services/stagingTesterStorage';
import { AuthStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<AuthStackParamList, 'OtpVerification'>;

const OTP_LENGTH = 4;
const DEFAULT_RESEND_COOLDOWN = 30;

const formatRemaining = (seconds: number) => {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
};

export const OtpVerificationScreen: React.FC<Props> = ({ navigation }) => {
  const appearance = useUIPage('otp');
  const {
    t,
    authIdentifierValue,
    authIdentifierType,
    authIntent,
    stagingOtpHint,
    otpCooldownSeconds,
    stagingOtpNotice,
    clearStagingOtpHint,
    confirmOtp,
    resendOtp,
    remoteSettings,
  } = useApp();

  const showStagingTesterUi = isAllowedStagingApiOrigin(API_BASE_URL);
  const [otp, setOtp] = useState('');
  const [errorText, setErrorText] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [stagingModalVisible, setStagingModalVisible] = useState(false);
  const [cooldown, setCooldown] = useState(
    typeof otpCooldownSeconds === 'number' && otpCooldownSeconds >= 0 ? otpCooldownSeconds : DEFAULT_RESEND_COOLDOWN
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const inputRef = useRef<TextInput>(null);
  const lastAutoSubmittedOtpRef = useRef<string | null>(null);
  const resendLockRef = useRef(false);
  const prevIdentifierRef = useRef(authIdentifierValue);

  const activeStagingOtp =
    stagingOtpHint &&
    stagingOtpHint.identifier === authIdentifierValue &&
    stagingOtpHint.intent === authIntent &&
    stagingOtpHint.expiresAtMs > nowMs
      ? stagingOtpHint
      : null;

  const remainingValiditySeconds = activeStagingOtp
    ? Math.max(0, Math.ceil((activeStagingOtp.expiresAtMs - nowMs) / 1000))
    : 0;

  const content = remoteSettings['mobile.authFlow.content']?.otpVerification;
  const title = content?.title || 'Enter OTP';
  const otpSentToLabel = content?.otpSentToLabel || "We've sent a 4-digit code to";
  const resendLabel = content?.resendLabel || t('resendOtp');
  const verifyLabel = content?.verifyLabel || t('verify');

  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), 300);
    return () => clearTimeout(timer);
  }, []);

  // Clear transient OTP when leaving the screen so stale codes never remain in memory.
  useEffect(() => {
    return () => {
      clearStagingOtpHint();
    };
  }, [clearStagingOtpHint]);

  // Clear transient OTP only when the identifier actually changes.
  useEffect(() => {
    if (prevIdentifierRef.current === authIdentifierValue) return;
    prevIdentifierRef.current = authIdentifierValue;
    setOtp('');
    lastAutoSubmittedOtpRef.current = null;
    clearStagingOtpHint();
  }, [authIdentifierValue, clearStagingOtpHint]);

  // Clear expired OTP display immediately once remaining validity reaches zero.
  useEffect(() => {
    if (!stagingOtpHint) return;
    if (stagingOtpHint.expiresAtMs <= nowMs) {
      clearStagingOtpHint();
      return;
    }
    const timer = setTimeout(() => setNowMs(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [clearStagingOtpHint, nowMs, stagingOtpHint]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const handleChange = (value: string) => {
    const digitsOnly = value.replace(/[^0-9]/g, '').slice(0, OTP_LENGTH);
    setOtp(digitsOnly);
    setErrorText('');
    if (digitsOnly.length < OTP_LENGTH) {
      lastAutoSubmittedOtpRef.current = null;
    }
  };

  const handleVerify = useCallback(
    async (code = otp) => {
      if (code.length !== OTP_LENGTH || verifying) return;
      setVerifying(true);
      try {
        await confirmOtp(code);
        clearStagingOtpHint();
        // RootNavigator reacts when auth state flips after OTP verification.
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Incorrect code. Please try again.';
        setErrorText(
          message.includes('No account found')
            ? authIdentifierType === 'email'
              ? 'No account found with this email. Please register with your phone number first.'
              : 'This phone number is not registered. Please register first.'
            : message
        );
      } finally {
        setVerifying(false);
      }
    },
    [authIdentifierType, clearStagingOtpHint, confirmOtp, otp, verifying]
  );

  useEffect(() => {
    if (otp.length !== OTP_LENGTH || verifying || lastAutoSubmittedOtpRef.current === otp) return;
    lastAutoSubmittedOtpRef.current = otp;
    handleVerify(otp);
  }, [handleVerify, otp, verifying]);

  const handleResend = async () => {
    if (cooldown > 0 || resending || resendLockRef.current) return;
    resendLockRef.current = true;
    setResending(true);
    setOtp('');
    setErrorText('');
    lastAutoSubmittedOtpRef.current = null;
    try {
      const res = await resendOtp();
      setNowMs(Date.now());
      setCooldown(
        typeof res.cooldownSeconds === 'number' && res.cooldownSeconds >= 0
          ? res.cooldownSeconds
          : DEFAULT_RESEND_COOLDOWN
      );
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : 'Could not resend OTP. Please try again.');
    } finally {
      resendLockRef.current = false;
      setResending(false);
    }
  };

  const handleExit = () => {
    clearStagingOtpHint();
    navigation.goBack();
  };

  const cooldownLabel = formatRemaining(cooldown);

  return (
    <ScreenContainer dynamicBackgroundColor={appearance.backgroundColor}>
      <View style={[styles.header, appearance.header]}>
        <IconButton name="arrow-left" accessibilityLabel={t('back')} onPress={handleExit} />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.body,
          appearance.content,
          appearance.card,
          appearance.option('formVariant') === 'outlined' && {
            borderWidth: 1,
            borderColor: theme.colors.primary,
            borderRadius: 16,
          },
        ]}
      >
        <DynamicRenderer pageKey="otp" slot="beforeContent" />
        <View style={styles.iconCircle}>
          <MaterialCommunityIcons
            name="message-text-outline"
            size={36}
            color={appearance.option('iconTone') !== 'default' ? appearance.iconColor : theme.colors.primary}
          />
        </View>
        <Text style={[styles.title, appearance.title]}>{title}</Text>
        <Text style={styles.subtitle}>
          {otpSentToLabel} {authIdentifierValue || '+91 XXXXX XXXXX'}
        </Text>

        {activeStagingOtp ? (
          <View style={styles.stagingOtpCard} accessibilityLabel="Staging Test OTP">
            <Text style={styles.stagingOtpLabel}>{showStagingTesterUi ? 'Staging Test OTP' : 'Demo Verification Code'}</Text>
            <Text style={styles.stagingOtpCode}>{activeStagingOtp.otp}</Text>
            <Text style={styles.stagingOtpExpiry}>Valid for {formatRemaining(remainingValiditySeconds)}</Text>
          </View>
        ) : null}

        {showStagingTesterUi && !activeStagingOtp && stagingOtpNotice ? (
          <Text style={styles.hint}>{stagingOtpNotice}</Text>
        ) : null}

        <Pressable onPress={() => inputRef.current?.focus()} style={styles.otpBoxRow}>
          {Array.from({ length: OTP_LENGTH }).map((_, i) => (
            <View key={i} style={[styles.otpBox, !!errorText && styles.otpBoxError, otp[i] && styles.otpBoxFilled]}>
              <Text style={styles.otpDigit}>{otp[i] ?? ''}</Text>
            </View>
          ))}
        </Pressable>
        <TextInput
          ref={inputRef}
          value={otp}
          onChangeText={handleChange}
          keyboardType="number-pad"
          autoComplete="sms-otp"
          textContentType="oneTimeCode"
          maxLength={OTP_LENGTH}
          style={styles.hiddenInput}
          accessibilityLabel={t('verifyOtp')}
        />

        {!!errorText && <Text style={styles.errorText}>{errorText}</Text>}
        {errorText.includes('not registered') ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              clearStagingOtpHint();
              navigation.navigate('ProfileSetup');
            }}
            style={styles.registerPromptBtn}
          >
            <Text style={styles.registerPromptText}>Register Now</Text>
          </Pressable>
        ) : null}

        {cooldown > 0 ? (
          <Text style={styles.cooldownText}>Resend OTP in {cooldownLabel}</Text>
        ) : (
          <Pressable onPress={handleResend} disabled={resending} style={styles.resendBtn}>
            <Text style={styles.resendText}>{resending ? 'Sending...' : resendLabel}</Text>
          </Pressable>
        )}

        {showStagingTesterUi ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Staging tester access"
            onPress={() => setStagingModalVisible(true)}
            style={styles.stagingAccessBtn}
          >
            <MaterialCommunityIcons name="shield-key-outline" size={16} color={theme.colors.primary} />
            <Text style={styles.stagingAccessText}>Staging tester access</Text>
          </Pressable>
        ) : null}

        <DynamicRenderer pageKey="otp" slot="afterContent" />
      </ScrollView>

      <View style={styles.footer}>
        <Button
          label={verifyLabel}
          onPress={() => handleVerify()}
          disabled={otp.length !== OTP_LENGTH}
          loading={verifying}
          fullWidth
        />
        <Pressable onPress={handleExit} style={styles.changeNumberBtn}>
          <Text style={styles.changeNumberText}>{t('changeNumber')}</Text>
        </Pressable>
      </View>

      {showStagingTesterUi ? (
        <StagingTesterModal visible={stagingModalVisible} onClose={() => setStagingModalVisible(false)} />
      ) : null}
    </ScreenContainer>
  );
};

const styles = createThemedStyles((c) => ({
  header: {
    paddingHorizontal: theme.spacing.sm,
    paddingTop: theme.spacing.xs,
  },
  body: {
    paddingHorizontal: theme.spacing.lg,
    alignItems: 'center',
    marginTop: theme.spacing.lg,
  },
  iconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: c.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.md,
  },
  title: {
    ...theme.typography.h2,
    color: c.text,
    textAlign: 'center',
  },
  subtitle: {
    ...theme.typography.body,
    color: c.textSecondary,
    textAlign: 'center',
    marginTop: theme.spacing.xs,
  },
  stagingOtpCard: {
    marginTop: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: c.primary,
    backgroundColor: c.primaryLight,
    alignItems: 'center',
    minWidth: 200,
  },
  stagingOtpLabel: {
    ...theme.typography.caption,
    color: c.primary,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  stagingOtpCode: {
    ...theme.typography.h2,
    color: c.text,
    letterSpacing: 6,
    marginVertical: 2,
  },
  stagingOtpExpiry: {
    ...theme.typography.caption,
    color: c.textSecondary,
  },
  hint: {
    ...theme.typography.caption,
    color: c.accentDark,
    marginTop: theme.spacing.sm,
    textAlign: 'center',
  },
  otpBoxRow: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    marginTop: theme.spacing.xl,
  },
  otpBox: {
    width: 56,
    height: 60,
    borderRadius: theme.radius.md,
    borderWidth: 2,
    borderColor: c.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.surface,
  },
  otpBoxFilled: {
    borderColor: c.primary,
  },
  otpBoxError: {
    borderColor: c.danger,
  },
  otpDigit: {
    ...theme.typography.h2,
    color: c.text,
  },
  hiddenInput: {
    position: 'absolute',
    opacity: 0,
    height: 1,
    width: 1,
  },
  errorText: {
    ...theme.typography.caption,
    color: c.danger,
    marginTop: theme.spacing.sm,
    textAlign: 'center',
  },
  registerPromptBtn: {
    minHeight: theme.MIN_TAP_TARGET,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: c.primary,
    paddingHorizontal: theme.spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: theme.spacing.md,
  },
  registerPromptText: {
    ...theme.typography.bodyBold,
    color: c.primary,
  },
  resendBtn: {
    marginTop: theme.spacing.lg,
    minHeight: theme.MIN_TAP_TARGET,
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.md,
  },
  resendText: {
    ...theme.typography.bodyBold,
    color: c.primary,
  },
  cooldownText: {
    ...theme.typography.caption,
    color: c.textSecondary,
    marginTop: theme.spacing.lg,
  },
  stagingAccessBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: theme.spacing.sm,
    paddingHorizontal: theme.spacing.sm,
    minHeight: 36,
  },
  stagingAccessText: {
    ...theme.typography.caption,
    color: c.primary,
    fontWeight: '600',
  },
  footer: {
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
    marginTop: 'auto',
  },
  changeNumberBtn: {
    alignItems: 'center',
    marginTop: theme.spacing.sm,
    minHeight: theme.MIN_TAP_TARGET,
    justifyContent: 'center',
  },
  changeNumberText: {
    ...theme.typography.body,
    color: c.textSecondary,
  },
}));
