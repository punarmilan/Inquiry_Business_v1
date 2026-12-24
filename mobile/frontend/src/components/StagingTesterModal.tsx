import React, { useEffect, useState } from 'react';
import { Modal, Pressable, Text, TextInput, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme, createThemedStyles } from '../theme';
import { Button } from './Button';
import {
  API_BASE_URL,
  checkStagingOtpTesterStatus,
  enrollStagingOtpTester,
  logoutStagingOtpTester,
} from '../services/api';
import {
  clearStagingTesterSession,
  isAllowedStagingApiOrigin,
  loadStagingTesterSession,
  type StagingTesterSession,
} from '../services/stagingTesterStorage';

interface Props {
  visible: boolean;
  onClose: () => void;
  onSessionChanged?: (session: StagingTesterSession | null) => void;
}

export const StagingTesterModal: React.FC<Props> = ({ visible, onClose, onSessionChanged }) => {
  const [session, setSession] = useState<StagingTesterSession | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const allowed = isAllowedStagingApiOrigin(API_BASE_URL);

  useEffect(() => {
    if (!visible || !allowed) return;
    setErrorMessage('');
    setStatusMessage('');
    setCode('');
    loadStagingTesterSession(API_BASE_URL).then(setSession).catch(() => setSession(null));
  }, [visible, allowed]);

  if (!allowed) return null;

  const handleEnroll = async () => {
    const trimmed = code.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const enrolled = await enrollStagingOtpTester(trimmed);
      setCode('');
      setSession(enrolled);
      setStatusMessage('Staging tester device enrolled securely.');
      onSessionChanged?.(enrolled);
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : 'Enrollment failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckStatus = async () => {
    if (busy) return;
    setBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const res = await checkStagingOtpTesterStatus();
      setStatusMessage(`Active until ${new Date(res.expiresAt).toLocaleString()}.`);
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : 'Session is no longer active.');
      const current = await loadStagingTesterSession(API_BASE_URL);
      setSession(current);
      onSessionChanged?.(current);
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    if (busy) return;
    setBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      await logoutStagingOtpTester();
    } catch {
      await clearStagingTesterSession();
    } finally {
      setSession(null);
      setCode('');
      setStatusMessage('Staging tester session revoked on this device.');
      onSessionChanged?.(null);
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={styles.titleRow}>
              <MaterialCommunityIcons name="shield-key-outline" size={22} color={theme.colors.primary} />
              <Text style={styles.title}>Staging Tester Access</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8}>
              <MaterialCommunityIcons name="close" size={22} color={theme.colors.textSecondary} />
            </Pressable>
          </View>

          <Text style={styles.desc}>
            Staging-only OTP display requires a one-time enrollment code issued by your administrator. Production never enables this feature.
          </Text>

          {session ? (
            <View style={styles.statusBox}>
              <Text style={styles.statusLabel}>Enrolled Session</Text>
              <Text style={styles.statusMeta}>ID: {session.sessionId.slice(0, 8)}…</Text>
              <Text style={styles.statusMeta}>Numbers: {session.allowedIdentifiers.join(', ')}</Text>
              <Text style={styles.statusMeta}>Expires: {new Date(session.expiresAt).toLocaleString()}</Text>
              <View style={styles.actionStack}>
                <Button label="Verify Status" variant="outline" onPress={handleCheckStatus} loading={busy} fullWidth />
                <Button label="Revoke & Sign Out" variant="outline" onPress={handleLogout} disabled={busy} fullWidth />
              </View>
            </View>
          ) : (
            <View style={styles.enrollBox}>
              <Text style={styles.inputLabel}>One-time enrollment code</Text>
              <TextInput
                value={code}
                onChangeText={(text) => {
                  setCode(text);
                  setErrorMessage('');
                }}
                placeholder="ie_stg_..."
                placeholderTextColor={theme.colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                style={styles.input}
              />
              <Button label="Enroll Device" onPress={handleEnroll} disabled={!code.trim()} loading={busy} fullWidth />
            </View>
          )}

          {!!statusMessage && <Text style={styles.okText}>{statusMessage}</Text>}
          {!!errorMessage && <Text style={styles.errText}>{errorMessage}</Text>}
        </View>
      </View>
    </Modal>
  );
};

const styles = createThemedStyles((c) => ({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 52, 61, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: c.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: c.border,
    padding: theme.spacing.lg,
    gap: theme.spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    ...theme.typography.h3,
    color: c.text,
  },
  desc: {
    ...theme.typography.caption,
    color: c.textSecondary,
    lineHeight: 18,
  },
  statusBox: {
    backgroundColor: c.primaryLight,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    gap: 4,
  },
  statusLabel: {
    ...theme.typography.bodyBold,
    color: c.text,
    marginBottom: 2,
  },
  statusMeta: {
    ...theme.typography.caption,
    color: c.textSecondary,
  },
  actionStack: {
    gap: theme.spacing.xs,
    marginTop: theme.spacing.sm,
  },
  enrollBox: {
    gap: theme.spacing.sm,
    marginTop: theme.spacing.xs,
  },
  inputLabel: {
    ...theme.typography.caption,
    color: c.text,
    fontWeight: '700',
  },
  input: {
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: c.border,
    paddingHorizontal: theme.spacing.md,
    color: c.text,
    backgroundColor: c.background,
  },
  okText: {
    ...theme.typography.caption,
    color: c.primary,
    fontWeight: '600',
  },
  errText: {
    ...theme.typography.caption,
    color: c.danger,
  },
}));
