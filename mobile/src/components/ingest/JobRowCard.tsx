import { memo } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { MONO_FONT, RADIUS, SPACE, TYPE } from '../../design/tokens';
import { humanizeError, parseJobMeta, timeAgo } from '../../format';
import { formatJobStage, tFor, useI18n } from '../../i18n';
import type { Palette } from '../../theme';
import type { Job, Locale } from '../../types';
import { Button, Divider, Icon, ScalePressable } from '../ui';

function normalizeProgress(raw?: number | null): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const pct = raw > 0 && raw <= 1 ? raw * 100 : raw;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

function jobStatusMeta(
  status: string,
  palette: Palette,
  locale: Locale,
): { label: string; color: string } {
  switch (status) {
    case 'done':
      return { label: tFor(locale, 'jobs.statusDone'), color: palette.success };
    case 'running':
      return { label: tFor(locale, 'jobs.statusRunning'), color: palette.info };
    case 'failed':
      return {
        label: tFor(locale, 'jobs.statusFailed'),
        color: palette.danger,
      };
    default:
      return {
        label: tFor(locale, 'jobs.statusQueued'),
        color: palette.subtle,
      };
  }
}

export const JobRowCard = memo(function JobRowCard({
  job,
  palette,
  isLast,
  isRetrying,
  onOpenPost,
  onCopyUrl,
  onRetry,
}: {
  job: Job;
  palette: Palette;
  isLast: boolean;
  isRetrying: boolean;
  onOpenPost?: (postId: string | null, url: string) => void;
  onCopyUrl: (url: string) => void;
  onRetry: (jobId: string) => void;
}) {
  const { locale, t } = useI18n();
  const st = jobStatusMeta(job.status, palette, locale);
  const meta = parseJobMeta(job.url, locale);
  const isRunning = job.status === 'running';
  const isDone = job.status === 'done';
  const isFailed = job.status === 'failed';
  const stageLabel = isRunning
    ? formatJobStage(job.stage, job.message, locale)
    : null;
  const progress = isRunning ? normalizeProgress(job.progress) : null;
  const canOpen = isDone && Boolean(onOpenPost);
  const targetLabel = meta.author ?? meta.fallback;

  return (
    <View>
      <ScalePressable
        pressScale={canOpen ? 0.988 : 1}
        haptic={canOpen ? 'selection' : 'none'}
        onPress={
          canOpen ? () => onOpenPost?.(job.post_id ?? null, job.url) : undefined
        }
        onLongPress={() => onCopyUrl(job.url)}
        delayLongPress={320}
        accessibilityRole={canOpen ? 'button' : undefined}
        accessibilityLabel={
          canOpen
            ? t('ingest.jobOpenA11y', { target: targetLabel })
            : t('ingest.jobStatusA11y', {
                target: targetLabel,
                status: st.label,
              })
        }
        contentStyle={styles.jobRow}
      >
        <View style={styles.jobTopRow}>
          <View style={styles.statusSlot}>
            {isRunning ? (
              <ActivityIndicator
                size="small"
                color={palette.info}
                style={styles.miniSpinner}
              />
            ) : (
              <View style={[styles.statusDot, { backgroundColor: st.color }]} />
            )}
          </View>

          <View style={styles.jobAuthorGroup}>
            <Text
              numberOfLines={1}
              style={[TYPE.callout, styles.jobAuthor, { color: palette.text }]}
            >
              {targetLabel}
            </Text>
            {meta.author && meta.shortId ? (
              <Text
                numberOfLines={1}
                style={[TYPE.micro, MONO_FONT, { color: palette.subtle }]}
              >
                {meta.shortId}
              </Text>
            ) : null}
          </View>

          {job.created_at ? (
            <Text
              numberOfLines={1}
              style={[
                TYPE.micro,
                MONO_FONT,
                styles.jobTime,
                { color: palette.subtle },
              ]}
            >
              {timeAgo(job.created_at, locale)}
            </Text>
          ) : null}
        </View>

        <View style={styles.jobSubRow}>
          <View style={styles.jobStatusLine}>
            <Text
              numberOfLines={1}
              style={[
                TYPE.caption,
                styles.jobStatusText,
                { color: isDone ? palette.muted : st.color },
              ]}
            >
              {st.label}
              {stageLabel ? ` · ${stageLabel}` : ''}
            </Text>
            {progress !== null ? (
              <Text
                style={[
                  TYPE.micro,
                  MONO_FONT,
                  styles.progressPct,
                  { color: palette.info },
                ]}
              >
                {progress}%
              </Text>
            ) : null}
          </View>

          {isFailed ? (
            <Button
              label={t('common.retry')}
              palette={palette}
              variant="secondary"
              size="sm"
              loading={isRetrying}
              onPress={() => onRetry(job.id)}
            />
          ) : canOpen ? (
            <Icon name="chevron-right" size={15} color={palette.subtle} />
          ) : null}
        </View>

        {isRunning && progress !== null ? (
          <View
            style={[styles.progressTrack, { backgroundColor: palette.divider }]}
          >
            <View
              style={[
                styles.progressFill,
                {
                  backgroundColor: palette.info,
                  width: `${Math.max(4, progress)}%`,
                },
              ]}
            />
          </View>
        ) : null}

        {isFailed && job.error ? (
          <View
            style={[styles.errorBox, { backgroundColor: palette.dangerSoft }]}
          >
            <Text
              numberOfLines={2}
              style={[TYPE.caption, styles.errorText, { color: palette.danger }]}
            >
              {humanizeError(job.error, locale)}
            </Text>
          </View>
        ) : null}
      </ScalePressable>

      {!isLast ? (
        <Divider palette={palette} variant="subtle" inset="content" />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  jobRow: {
    paddingHorizontal: SPACE.lg,
    paddingVertical: 13,
    gap: 5,
  },
  jobTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  statusSlot: {
    width: 14,
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  miniSpinner: {
    transform: [{ scale: 0.65 }],
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  jobAuthorGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    minWidth: 0,
  },
  jobAuthor: {
    flexShrink: 1,
  },
  jobTime: {
    flexShrink: 0,
  },
  jobSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.sm,
    paddingLeft: 22,
    minHeight: 20,
  },
  jobStatusLine: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  jobStatusText: {
    fontWeight: '500',
    flexShrink: 1,
  },
  progressPct: {
    fontWeight: '600',
    flexShrink: 0,
  },
  progressTrack: {
    marginLeft: 22,
    marginTop: 2,
    height: 2,
    borderRadius: 1,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 1,
  },
  errorBox: {
    marginLeft: 22,
    marginTop: 3,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
  },
  errorText: {
    lineHeight: 17,
  },
});
