import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandMark } from '../components/BrandMark';
import { LanguagePickerSheet } from '../components/LanguagePickerSheet';
import { ServerForm } from '../components/ServerForm';
import { Button, Icon } from '../components/ui';
import { RADIUS, SPACE, TYPE } from '../design/tokens';
import { getLocaleOption, type TranslationKey, useI18n } from '../i18n';
import type { Palette } from '../theme';
import type { ThemeMode } from '../types';

const THEME_CYCLE: Record<ThemeMode, ThemeMode> = {
  system: 'light',
  light: 'dark',
  dark: 'system',
};

const THEME_LABEL_KEY: Record<ThemeMode, TranslationKey> = {
  system: 'theme.system',
  light: 'theme.light',
  dark: 'theme.dark',
};

export function OnboardingScreen({
  palette,
  themeMode,
  pendingShortcutNotice = false,
  onChangeTheme,
  onConnect,
}: {
  palette: Palette;
  themeMode: ThemeMode;
  pendingShortcutNotice?: boolean;
  onChangeTheme: (next: ThemeMode) => void;
  onConnect: (data: {
    name: string;
    baseUrl: string;
    remoteUrl?: string;
    apiToken?: string;
  }) => void;
}) {
  const { locale, t } = useI18n();
  const [langPickerOpen, setLangPickerOpen] = useState(false);
  const iconName =
    themeMode === 'dark'
      ? 'moon'
      : themeMode === 'light'
        ? 'sun'
        : 'contrast';

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.topRow}>
          <Button
            label={getLocaleOption(locale).label}
            icon="globe"
            accessibilityLabel={t('onboarding.toggleLanguageA11y')}
            palette={palette}
            variant="secondary"
            size="sm"
            onPress={() => setLangPickerOpen(true)}
          />
          <Button
            label={t(THEME_LABEL_KEY[themeMode])}
            icon={iconName}
            accessibilityLabel={t('onboarding.toggleThemeA11y')}
            palette={palette}
            variant="secondary"
            size="sm"
            onPress={() => onChangeTheme(THEME_CYCLE[themeMode])}
          />
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.hero}>
            <BrandMark size={44} palette={palette} variant="solid" />
            <Text style={[TYPE.titleLg, { color: palette.text }]}>
              Keptra
            </Text>
            <Text style={[TYPE.body, { color: palette.muted }]}>
              {t('onboarding.subtitle')}
            </Text>
          </View>

          <View style={styles.formWrap}>
            {pendingShortcutNotice ? (
              <View
                style={[
                  styles.shortcutBanner,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.divider,
                  },
                ]}
              >
                <Icon name="zap" size={15} color={palette.info} />
                <Text
                  style={[
                    TYPE.caption,
                    styles.shortcutBannerText,
                    { color: palette.text },
                  ]}
                >
                  {t('onboarding.shortcutWaiting')}
                </Text>
              </View>
            ) : null}
            <ServerForm
              palette={palette}
              submitLabel={t('onboarding.submit')}
              onSubmit={onConnect}
            />
          </View>

          <Text style={[TYPE.caption, styles.footnote, { color: palette.subtle }]}>
            {t('onboarding.footnote')}
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>

      <LanguagePickerSheet
        visible={langPickerOpen}
        palette={palette}
        onClose={() => setLangPickerOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  topRow: {
    height: 52,
    paddingHorizontal: SPACE.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: SPACE.sm,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: SPACE.xl,
    paddingTop: SPACE.xxxl,
    paddingBottom: SPACE.xxxl,
    gap: SPACE.xl,
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
  },
  hero: {
    gap: SPACE.md,
  },
  formWrap: {
    paddingTop: SPACE.xs,
    gap: SPACE.md,
  },
  shortcutBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
    borderRadius: RADIUS.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  shortcutBannerText: {
    flex: 1,
  },
  footnote: {
    lineHeight: 18,
    textAlign: 'center',
    paddingHorizontal: SPACE.sm,
    marginTop: SPACE.sm,
  },
});
