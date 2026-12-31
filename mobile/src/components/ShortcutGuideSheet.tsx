import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';

import { MONO_FONT, RADIUS, SPACE, TYPE } from '../design/tokens';
import { useI18n } from '../i18n';
import {
  buildShortcutApiEndpoint,
  SHORTCUT_CLIPBOARD_URL,
  SHORTCUT_SHARE_URL_PREFIX,
  SHORTCUT_XCALLBACK_URL_PREFIX,
} from '../shortcut';
import type { Palette } from '../theme';
import type { ServerProfile } from '../types';
import {
  BottomSheet,
  Button,
  Divider,
  Icon,
  IconButton,
  ScalePressable,
  SegmentedControl,
} from './ui';

type GuideTab = 'scheme' | 'api';

const SAMPLE_API_BODY = '{"text": "", "auto_tag": true}';

function CopySnippetRow({
  id,
  label,
  displayValue,
  copyValue,
  palette,
  copiedId,
  onCopy,
}: {
  id: string;
  label: string;
  displayValue: string;
  copyValue: string;
  palette: Palette;
  copiedId: string | null;
  onCopy: (id: string, value: string, label: string) => void;
}) {
  const { t } = useI18n();
  const isCopied = copiedId === id;

  return (
    <View style={styles.snippetWrap}>
      <Text style={[TYPE.micro, { color: palette.subtle }]}>{label}</Text>
      <View
        style={[
          styles.snippetBox,
          {
            backgroundColor: palette.bg,
            borderColor: palette.dividerSubtle,
          },
        ]}
      >
        <Text
          numberOfLines={2}
          selectable
          style={[
            TYPE.caption,
            MONO_FONT,
            styles.snippetText,
            { color: palette.text },
          ]}
        >
          {displayValue}
        </Text>
        <ScalePressable
          pressScale={0.94}
          haptic="selection"
          accessibilityRole="button"
          accessibilityLabel={`${t('shortcut.copy')} ${label}`}
          onPress={() => onCopy(id, copyValue, label)}
          contentStyle={[
            styles.copyChip,
            {
              backgroundColor: isCopied
                ? palette.successSoft
                : palette.btnSecondary,
            },
          ]}
        >
          <Icon
            name={isCopied ? 'check' : 'copy-stack'}
            size={12}
            color={isCopied ? palette.success : palette.text}
          />
          <Text
            style={[
              TYPE.micro,
              styles.copyChipText,
              { color: isCopied ? palette.success : palette.text },
            ]}
          >
            {isCopied ? t('shortcut.copied') : t('shortcut.copy')}
          </Text>
        </ScalePressable>
      </View>
    </View>
  );
}

function StepRow({
  num,
  text,
  palette,
}: {
  num: string;
  text: string;
  palette: Palette;
}) {
  return (
    <View style={styles.stepRow}>
      <Text
        style={[
          TYPE.caption,
          MONO_FONT,
          styles.stepNum,
          { color: palette.subtle },
        ]}
      >
        {num}
      </Text>
      <Text style={[TYPE.caption, styles.stepText, { color: palette.muted }]}>
        {text}
      </Text>
    </View>
  );
}

export const ShortcutGuideSheet = memo(function ShortcutGuideSheet({
  visible,
  palette,
  server,
  activeBaseUrl,
  onClose,
  onOpenTokenSettings,
  onMarkSelfCopied,
  onTestClipboardShortcut,
  onToast,
}: {
  visible: boolean;
  palette: Palette;
  server: ServerProfile;
  activeBaseUrl?: string;
  onClose: () => void;
  onOpenTokenSettings: () => void;
  onMarkSelfCopied: () => void;
  onTestClipboardShortcut: () => void;
  onToast: (message: string) => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<GuideTab>('scheme');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const options = useMemo<{ value: GuideTab; label: string }[]>(
    () => [
      { value: 'scheme', label: t('shortcut.tabScheme') },
      { value: 'api', label: t('shortcut.tabApi') },
    ],
    [t],
  );

  const apiEndpoint = useMemo(
    () => buildShortcutApiEndpoint(server, activeBaseUrl),
    [server, activeBaseUrl],
  );

  const handleCopy = useCallback(
    async (id: string, value: string, label: string) => {
      onMarkSelfCopied();
      await Clipboard.setStringAsync(value);
      if (Platform.OS !== 'web') {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
          () => {},
        );
      }
      setCopiedId(id);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopiedId(null), 1800);
      onToast(t('shortcut.copiedNotice', { label }));
    },
    [onMarkSelfCopied, onToast, t],
  );

  const copyFn = useCallback(
    (id: string, value: string, label: string) => {
      void handleCopy(id, value, label);
    },
    [handleCopy],
  );

  const hasToken = Boolean(server.apiToken?.trim());
  const bearerValue = hasToken ? `Bearer ${server.apiToken!.trim()}` : '';

  return (
    <BottomSheet
      visible={visible}
      palette={palette}
      onClose={onClose}
      maxHeight="86%"
      header={
        <View style={styles.headerRow}>
          <View style={styles.headerText}>
            <Text style={[TYPE.headline, { color: palette.text }]}>
              {t('shortcut.guideTitle')}
            </Text>
            <Text style={[TYPE.caption, { color: palette.subtle }]}>
              {t('shortcut.guideSubtitle')}
            </Text>
          </View>
          <IconButton
            icon="close"
            iconSize={16}
            size={32}
            variant="plain"
            palette={palette}
            accessibilityLabel={t('common.cancel')}
            onPress={onClose}
          />
        </View>
      }
    >
      <SegmentedControl
        options={options}
        value={tab}
        onChange={setTab}
        palette={palette}
        size="md"
      />

      {tab === 'scheme' ? (
        <View style={styles.sectionStack}>
          <View
            style={[styles.card, { backgroundColor: palette.groupSurface }]}
          >
            <View style={styles.cardHeader}>
              <Text style={[TYPE.callout, { color: palette.text }]}>
                {t('shortcut.shareCardTitle')}
              </Text>
              <Text style={[TYPE.caption, { color: palette.muted }]}>
                {t('shortcut.shareCardDesc')}
              </Text>
            </View>

            <CopySnippetRow
              id="share-prefix"
              label={t('shortcut.sharePrefixLabel')}
              displayValue={SHORTCUT_SHARE_URL_PREFIX}
              copyValue={SHORTCUT_SHARE_URL_PREFIX}
              palette={palette}
              copiedId={copiedId}
              onCopy={copyFn}
            />

            <CopySnippetRow
              id="xcallback-prefix"
              label={t('shortcut.xcallbackLabel')}
              displayValue={SHORTCUT_XCALLBACK_URL_PREFIX}
              copyValue={SHORTCUT_XCALLBACK_URL_PREFIX}
              palette={palette}
              copiedId={copiedId}
              onCopy={copyFn}
            />

            <Divider palette={palette} variant="subtle" inset="none" />

            <View style={styles.stepsList}>
              <StepRow num="01" text={t('shortcut.shareStep1')} palette={palette} />
              <StepRow num="02" text={t('shortcut.shareStep2')} palette={palette} />
              <StepRow num="03" text={t('shortcut.shareStep3')} palette={palette} />
            </View>
          </View>

          <View
            style={[styles.card, { backgroundColor: palette.groupSurface }]}
          >
            <View style={styles.cardHeader}>
              <Text style={[TYPE.callout, { color: palette.text }]}>
                {t('shortcut.clipCardTitle')}
              </Text>
              <Text style={[TYPE.caption, { color: palette.muted }]}>
                {t('shortcut.clipCardDesc')}
              </Text>
            </View>

            <CopySnippetRow
              id="clipboard-url"
              label={t('shortcut.clipCardTitle')}
              displayValue={SHORTCUT_CLIPBOARD_URL}
              copyValue={SHORTCUT_CLIPBOARD_URL}
              palette={palette}
              copiedId={copiedId}
              onCopy={copyFn}
            />

            <StepRow num="01" text={t('shortcut.clipStep1')} palette={palette} />
          </View>

          <Button
            label={t('shortcut.testNow')}
            icon="zap"
            palette={palette}
            variant="primary"
            size="lg"
            fullWidth
            onPress={onTestClipboardShortcut}
          />
        </View>
      ) : (
        <View style={styles.sectionStack}>
          {!hasToken ? (
            <View
              style={[styles.card, { backgroundColor: palette.groupSurface }]}
            >
              <View style={styles.cardHeader}>
                <Text style={[TYPE.callout, { color: palette.text }]}>
                  {t('shortcut.apiTokenMissingTitle')}
                </Text>
                <Text style={[TYPE.caption, { color: palette.muted }]}>
                  {t('shortcut.apiTokenMissingDesc')}
                </Text>
              </View>
              <Button
                label={t('ingest.configureToken')}
                icon="key"
                palette={palette}
                variant="primary"
                size="md"
                fullWidth
                onPress={onOpenTokenSettings}
              />
            </View>
          ) : (
            <View
              style={[styles.card, { backgroundColor: palette.groupSurface }]}
            >
              <CopySnippetRow
                id="api-endpoint"
                label={t('shortcut.apiEndpointLabel')}
                displayValue={apiEndpoint}
                copyValue={apiEndpoint}
                palette={palette}
                copiedId={copiedId}
                onCopy={copyFn}
              />

              <CopySnippetRow
                id="api-auth"
                label={t('shortcut.apiAuthLabel')}
                displayValue="Bearer ••••••••••••"
                copyValue={bearerValue}
                palette={palette}
                copiedId={copiedId}
                onCopy={copyFn}
              />

              <CopySnippetRow
                id="api-body"
                label={t('shortcut.apiBodyLabel')}
                displayValue={SAMPLE_API_BODY}
                copyValue={SAMPLE_API_BODY}
                palette={palette}
                copiedId={copiedId}
                onCopy={copyFn}
              />

              <Divider palette={palette} variant="subtle" inset="none" />

              <View style={styles.stepsList}>
                <StepRow num="01" text={t('shortcut.apiStep1')} palette={palette} />
                <StepRow num="02" text={t('shortcut.apiStep2')} palette={palette} />
                <StepRow num="03" text={t('shortcut.apiStep3')} palette={palette} />
              </View>
            </View>
          )}
        </View>
      )}
    </BottomSheet>
  );
});

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACE.md,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  sectionStack: {
    gap: SPACE.md,
  },
  card: {
    borderRadius: RADIUS.xl,
    padding: SPACE.md,
    gap: SPACE.md,
  },
  cardHeader: {
    gap: 2,
  },
  snippetWrap: {
    gap: 5,
  },
  snippetBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    paddingHorizontal: SPACE.md,
    paddingVertical: 9,
  },
  snippetText: {
    flex: 1,
  },
  copyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    flexShrink: 0,
  },
  copyChipText: {
    fontWeight: '600',
  },
  stepsList: {
    gap: 7,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  stepNum: {
    width: 20,
    fontWeight: '600',
    paddingTop: 1,
  },
  stepText: {
    flex: 1,
  },
});
