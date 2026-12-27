import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { MONO_FONT, SPACE, TYPE } from '../../design/tokens';
import { useI18n } from '../../i18n';
import type { Palette } from '../../theme';
import { Button, Icon } from '../ui';

export const ReadonlyTokenGuide = memo(function ReadonlyTokenGuide({
  palette,
  onOpenTokenSettings,
  onOpenProfile,
}: {
  palette: Palette;
  onOpenTokenSettings: () => void;
  onOpenProfile?: () => void;
}) {
  const { t } = useI18n();

  return (
    <View style={styles.readonlyCard}>
      <View
        style={[styles.readonlyIcon, { backgroundColor: palette.groupSurface }]}
      >
        <Icon name="key" size={26} color={palette.text} strokeWidth={1.65} />
      </View>
      <Text style={[TYPE.headline, { color: palette.text }]}>
        {t('ingest.readonlyTitle')}
      </Text>
      <Text
        style={[TYPE.subhead, styles.readonlyDesc, { color: palette.muted }]}
      >
        {t('ingest.readonlyDesc')}
      </Text>
      <View style={[styles.stepsBox, { backgroundColor: palette.groupSurface }]}>
        <View style={styles.stepRow}>
          <Text
            style={[
              TYPE.caption,
              MONO_FONT,
              styles.stepNum,
              { color: palette.subtle },
            ]}
          >
            01
          </Text>
          <Text style={[TYPE.subhead, styles.stepText, { color: palette.muted }]}>
            {t('ingest.step1Prefix')}
            <Text style={[styles.stepStrong, { color: palette.text }]}>
              {t('ingest.step1Strong')}
            </Text>
          </Text>
        </View>
        <View style={styles.stepRow}>
          <Text
            style={[
              TYPE.caption,
              MONO_FONT,
              styles.stepNum,
              { color: palette.subtle },
            ]}
          >
            02
          </Text>
          <Text style={[TYPE.subhead, styles.stepText, { color: palette.muted }]}>
            {t('ingest.step2Prefix')}
            <Text style={[styles.stepStrong, { color: palette.text }]}>
              {t('ingest.step2Strong')}
            </Text>
            {t('ingest.step2Suffix')}
          </Text>
        </View>
        <View style={styles.stepRow}>
          <Text
            style={[
              TYPE.caption,
              MONO_FONT,
              styles.stepNum,
              { color: palette.subtle },
            ]}
          >
            03
          </Text>
          <Text style={[TYPE.subhead, styles.stepText, { color: palette.muted }]}>
            {t('ingest.step3')}
          </Text>
        </View>
      </View>
      <Button
        label={t('ingest.configureToken')}
        accessibilityLabel={t('ingest.configureToken')}
        palette={palette}
        variant="primary"
        size="lg"
        fullWidth
        onPress={onOpenTokenSettings}
        style={styles.readonlyBtnSpacing}
      />
      {onOpenProfile ? (
        <Button
          label={t('ingest.switchServer')}
          accessibilityLabel={t('ingest.switchServer')}
          palette={palette}
          variant="ghost"
          size="sm"
          onPress={onOpenProfile}
        />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  readonlyCard: {
    paddingHorizontal: SPACE.xxl,
    paddingBottom: SPACE.xxxl,
    alignItems: 'center',
    gap: SPACE.md,
  },
  readonlyIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  readonlyDesc: {
    lineHeight: 21,
    textAlign: 'center',
  },
  stepsBox: {
    width: '100%',
    borderRadius: 14,
    paddingHorizontal: SPACE.lg,
    paddingVertical: 14,
    gap: SPACE.sm,
    marginTop: SPACE.xxs,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  stepNum: {
    width: 20,
    fontWeight: '600',
    paddingTop: 1,
  },
  stepText: {
    flex: 1,
  },
  stepStrong: {
    fontWeight: '600',
  },
  readonlyBtnSpacing: {
    marginTop: SPACE.xxs,
  },
});
