import React, { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ScreenContainer } from '../../components/ScreenContainer';
import { IconButton } from '../../components/IconButton';
import { Button } from '../../components/Button';
import { useApp } from '../../context/AppContext';
import type { ProfileStackParamList } from '../../navigation/types';
import { theme, createThemedStyles } from '../../theme';

type Props = NativeStackScreenProps<ProfileStackParamList, 'DeleteAccount'>;

export const DeleteAccountScreen: React.FC<Props> = ({ navigation }) => {
  const { currentUser, deleteAccount, t } = useApp();
  const [understood, setUnderstood] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const performDelete = async () => {
    setSubmitting(true);
    try {
      await deleteAccount();
    } catch (error) {
      const message = error instanceof Error ? error.message : t('deleteAccountFailed');
      Alert.alert(t('deleteAccountFailed'), message);
      setSubmitting(false);
    }
  };

  const confirmDelete = () => {
    if (!understood || submitting) return;
    Alert.alert(t('deleteAccountConfirmTitle'), t('deleteAccountConfirmMessage'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('deleteAccountConfirmAction'), style: 'destructive', onPress: () => { void performDelete(); } },
    ]);
  };

  const phone = currentUser?.phone?.replace(/^\+91\s*-?\s*(\d{10})$/, '+91 - $1');

  return (
    <ScreenContainer>
      <View style={styles.header}>
        <IconButton name="arrow-left" accessibilityLabel={t('back')} onPress={() => navigation.goBack()} />
        <Text style={styles.headerTitle}>{t('deleteAccount')}</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.warningHero}>
          <View style={styles.warningIcon}>
            <MaterialCommunityIcons name="alert-outline" size={30} color={theme.colors.danger} />
          </View>
          <Text style={styles.headline}>{t('deleteAccountHeadline')}</Text>
          <Text style={styles.description}>{t('deleteAccountDescription')}</Text>
          {currentUser?.name || phone ? (
            <View style={styles.accountBadge}>
              <Text numberOfLines={1} style={styles.accountBadgeText}>
                {[currentUser?.name, phone].filter(Boolean).join(' · ')}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{t('deleteAccountEffectsTitle')}</Text>
          <EffectRow icon="account-remove-outline" text={t('deleteAccountEffectProfile')} />
          <EffectRow icon="store-off-outline" text={t('deleteAccountEffectListings')} />
          <EffectRow icon="lock-alert-outline" text={t('deleteAccountEffectIrreversible')} last />
        </View>

        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: understood }}
          accessibilityLabel={t('deleteAccountUnderstand')}
          onPress={() => !submitting && setUnderstood((prev) => !prev)}
          style={({ pressed }) => [styles.confirmRow, understood && styles.confirmRowChecked, pressed && styles.pressed]}
        >
          <MaterialCommunityIcons
            name={understood ? 'checkbox-marked' : 'checkbox-blank-outline'}
            size={24}
            color={understood ? theme.colors.danger : theme.colors.textSecondary}
          />
          <Text style={styles.confirmText}>{t('deleteAccountUnderstand')}</Text>
        </Pressable>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('deleteAccountButton')}
            accessibilityState={{ disabled: !understood || submitting }}
            disabled={!understood || submitting}
            onPress={confirmDelete}
            style={({ pressed }) => [
              styles.deleteButton,
              (!understood || submitting) && styles.deleteButtonDisabled,
              pressed && understood && !submitting && styles.pressed,
            ]}
          >
            {submitting ? (
              <ActivityIndicator color={theme.colors.textInverse} />
            ) : (
              <>
                <MaterialCommunityIcons name="delete-outline" size={20} color={theme.colors.textInverse} />
                <Text style={styles.deleteButtonText}>{t('deleteAccountButton')}</Text>
              </>
            )}
          </Pressable>

          <Button
            label={t('deleteAccountKeepButton')}
            variant="outline"
            disabled={submitting}
            onPress={() => navigation.goBack()}
            fullWidth
          />
        </View>
      </ScrollView>
    </ScreenContainer>
  );
};

const EffectRow: React.FC<{
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  text: string;
  last?: boolean;
}> = ({ icon, text, last = false }) => (
  <View style={[styles.effectRow, last && styles.effectRowLast]}>
    <View style={styles.effectIcon}>
      <MaterialCommunityIcons name={icon} size={20} color={theme.colors.danger} />
    </View>
    <Text style={styles.effectText}>{text}</Text>
  </View>
);

const styles = createThemedStyles((c) => ({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: c.divider,
    backgroundColor: c.surface,
  },
  headerTitle: {
    ...theme.typography.h2,
    color: c.text,
  },
  scroll: {
    padding: theme.spacing.lg,
    paddingBottom: 120,
    gap: theme.spacing.md,
  },
  warningHero: {
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    borderColor: c.danger,
    backgroundColor: c.dangerLight,
    padding: theme.spacing.lg,
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  warningIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  headline: {
    ...theme.typography.h3,
    color: c.text,
    textAlign: 'center',
  },
  description: {
    ...theme.typography.body,
    color: c.textSecondary,
    textAlign: 'center',
  },
  accountBadge: {
    marginTop: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    maxWidth: '100%',
  },
  accountBadgeText: {
    ...theme.typography.caption,
    fontWeight: '600',
    color: c.text,
  },
  card: {
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    padding: theme.spacing.md,
  },
  sectionTitle: {
    ...theme.typography.bodyBold,
    color: c.text,
    marginBottom: theme.spacing.xs,
  },
  effectRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: c.divider,
  },
  effectRowLast: {
    borderBottomWidth: 0,
    paddingBottom: 2,
  },
  effectIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: c.dangerLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  effectText: {
    ...theme.typography.body,
    color: c.textSecondary,
    flex: 1,
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    padding: theme.spacing.md,
  },
  confirmRowChecked: {
    borderColor: c.danger,
    backgroundColor: c.dangerLight,
  },
  confirmText: {
    ...theme.typography.body,
    fontWeight: '600',
    color: c.text,
    flex: 1,
  },
  actions: {
    gap: theme.spacing.sm,
    marginTop: theme.spacing.xs,
  },
  deleteButton: {
    minHeight: theme.MIN_TAP_TARGET,
    borderRadius: theme.radius.lg,
    backgroundColor: c.danger,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xs,
    paddingHorizontal: theme.spacing.lg,
  },
  deleteButtonDisabled: {
    opacity: 0.45,
  },
  deleteButtonText: {
    ...theme.typography.bodyBold,
    color: c.textInverse,
  },
  pressed: {
    opacity: 0.78,
  },
}));
