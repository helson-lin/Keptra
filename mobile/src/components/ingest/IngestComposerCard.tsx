import { memo, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextStyle,
  View,
} from 'react-native';

import { MONO_FONT, RADIUS, SPACE, TYPE } from '../../design/tokens';
import { useI18n } from '../../i18n';
import type { Palette } from '../../theme';
import { Button, Divider, Icon, ToggleSwitch } from '../ui';

const WEB_INPUT_RESET =
  Platform.OS === 'web'
    ? ({ outlineStyle: 'none' } as unknown as TextStyle)
    : undefined;

export const IngestComposerCard = memo(function IngestComposerCard({
  palette,
  rawUrls,
  parsedCount,
  autoTag,
  submitting,
  submitMsg,
  onChangeUrls,
  onClearUrls,
  onToggleAutoTag,
  onPaste,
  onSubmit,
}: {
  palette: Palette;
  rawUrls: string;
  parsedCount: number;
  autoTag: boolean;
  submitting: boolean;
  submitMsg: { ok: boolean; text: string } | null;
  onChangeUrls: (value: string) => void;
  onClearUrls: () => void;
  onToggleAutoTag: (value: boolean) => void;
  onPaste: () => void;
  onSubmit: () => void;
}) {
  const { t } = useI18n();
  const [inputFocused, setInputFocused] = useState(false);

  const hasRawInput = rawUrls.trim().length > 0;
  const submitLabel =
    parsedCount > 0
      ? t('ingest.submitCount', { count: parsedCount })
      : t('ingest.submit');

  return (
    <View style={[styles.composerCard, { backgroundColor: palette.groupSurface }]}>
      <View
        style={[
          styles.urlInputBox,
          {
            backgroundColor: palette.bg,
            borderColor: inputFocused
              ? palette.focusBorder
              : palette.dividerSubtle,
          },
        ]}
      >
        <TextInput
          value={rawUrls}
          onChangeText={onChangeUrls}
          onFocus={() => setInputFocused(true)}
          onBlur={() => setInputFocused(false)}
          multiline
          placeholder={t('ingest.inputPlaceholder')}
          placeholderTextColor={palette.subtle}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={t('ingest.inputA11y')}
          style={[
            MONO_FONT,
            styles.urlInput,
            WEB_INPUT_RESET,
            { color: palette.text },
          ]}
        />

        {hasRawInput ? (
          <View
            style={[
              styles.parseBar,
              { borderTopColor: palette.dividerSubtle },
            ]}
          >
            <View style={styles.parseLeft}>
              <View
                style={[
                  styles.parseDot,
                  {
                    backgroundColor:
                      parsedCount > 0 ? palette.success : palette.danger,
                  },
                ]}
              />
              <Text
                style={[
                  TYPE.caption,
                  {
                    color: parsedCount > 0 ? palette.success : palette.danger,
                  },
                ]}
              >
                {parsedCount > 0 ? (
                  <>
                    {t('ingest.detectedPrefix')}
                    <Text style={MONO_FONT}>{parsedCount}</Text>
                    {parsedCount === 1
                      ? t('ingest.detectedSuffixOne')
                      : t('ingest.detectedSuffixMany')}
                  </>
                ) : (
                  t('ingest.invalidLinks')
                )}
              </Text>
            </View>
            <Pressable
              onPress={onClearUrls}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t('common.clearInputA11y')}
            >
              <Text style={[TYPE.caption, { color: palette.subtle }]}>
                {t('common.clear')}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      <View style={styles.optionRow}>
        <View style={styles.optionTextWrap}>
          <Text
            style={[TYPE.subhead, styles.optionTitle, { color: palette.text }]}
          >
            {t('ingest.autoTag')}
          </Text>
          <Text style={[TYPE.micro, { color: palette.subtle }]}>
            {t('ingest.autoTagDesc')}
          </Text>
        </View>
        <ToggleSwitch
          value={autoTag}
          onValueChange={onToggleAutoTag}
          palette={palette}
          accessibilityLabel={t('ingest.autoTag')}
        />
      </View>

      {submitMsg ? (
        <View
          style={[
            styles.msgBox,
            {
              backgroundColor: submitMsg.ok
                ? palette.successSoft
                : palette.dangerSoft,
            },
          ]}
        >
          <Icon
            name={submitMsg.ok ? 'check-circle' : 'alert-circle'}
            size={14}
            color={submitMsg.ok ? palette.success : palette.danger}
          />
          <Text
            style={[
              TYPE.caption,
              styles.msgText,
              {
                color: submitMsg.ok ? palette.success : palette.danger,
              },
            ]}
          >
            {submitMsg.text}
          </Text>
        </View>
      ) : null}

      <Divider palette={palette} variant="subtle" inset="none" />

      <View style={styles.composerActions}>
        <Button
          label={t('ingest.pasteClipboard')}
          icon="clipboard"
          palette={palette}
          variant="secondary"
          size="md"
          onPress={onPaste}
        />
        <Button
          label={submitLabel}
          palette={palette}
          variant="primary"
          size="md"
          flex
          loading={submitting}
          disabled={!hasRawInput}
          onPress={onSubmit}
        />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  composerCard: {
    marginHorizontal: SPACE.lg,
    borderRadius: RADIUS.xl + 4,
    padding: SPACE.md,
    gap: SPACE.md,
  },
  urlInputBox: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  urlInput: {
    width: '100%',
    minHeight: 84,
    maxHeight: 152,
    fontSize: 12.5,
    lineHeight: 20,
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
    textAlignVertical: 'top',
  },
  parseBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  parseLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  parseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.md,
    paddingHorizontal: SPACE.xxs,
  },
  optionTextWrap: {
    flex: 1,
    gap: 1,
  },
  optionTitle: {
    fontWeight: '500',
  },
  msgBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: SPACE.md,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
  },
  msgText: {
    flex: 1,
  },
  composerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
  },
});
