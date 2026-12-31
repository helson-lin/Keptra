import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';

import {
  executeWithFailover,
  fetchJobs,
  retryJob,
  submitDownload,
} from '../api';
import { MONO_FONT, RADIUS, SPACE, TYPE } from '../design/tokens';
import { extractTweetUrls } from '../format';
import { tFor, type TranslationKey, useI18n } from '../i18n';
import type { Palette } from '../theme';
import type { ActiveRouteKind, Job, Locale, ServerProfile } from '../types';
import { IngestComposerCard } from './ingest/IngestComposerCard';
import { JobRowCard } from './ingest/JobRowCard';
import { ReadonlyTokenGuide } from './ingest/ReadonlyTokenGuide';
import { BottomGlassScrim, Chip, Icon, ScalePressable } from './ui';

type JobFilter = 'all' | 'active' | 'failed' | 'done';

const JOB_FILTERS: { key: JobFilter; labelKey: TranslationKey }[] = [
  { key: 'all', labelKey: 'jobs.filterAll' },
  { key: 'active', labelKey: 'jobs.filterActive' },
  { key: 'failed', labelKey: 'jobs.filterFailed' },
  { key: 'done', labelKey: 'jobs.filterDone' },
];

function emptyFilterMessage(filter: JobFilter, locale: Locale): string {
  switch (filter) {
    case 'failed':
      return tFor(locale, 'jobs.emptyFailed');
    case 'active':
      return tFor(locale, 'jobs.emptyActive');
    case 'done':
      return tFor(locale, 'jobs.emptyDone');
    default:
      return tFor(locale, 'jobs.emptyAll');
  }
}

export const IngestTab = memo(function IngestTab({
  palette,
  topInset,
  server,
  activeRoute = 'lan',
  isFocused,
  prefillRequest = null,
  onClearPrefill,
  refreshNonce = 0,
  onOpenShortcutGuide,
  onOpenTokenSettings,
  onOpenProfile,
  onOpenPost,
  onJobsQueued,
  onJobsCompleted,
  onToast,
  bottomClearance = 84,
}: {
  palette: Palette;
  topInset: number;
  server: ServerProfile;
  activeBaseUrl?: string;
  activeRoute?: ActiveRouteKind;
  isFocused: boolean;
  prefillRequest?: { id: number; text: string; autoTag?: boolean } | null;
  onClearPrefill?: (id: number) => void;
  refreshNonce?: number;
  onOpenShortcutGuide?: () => void;
  onOpenTokenSettings: () => void;
  onOpenProfile?: () => void;
  onOpenPost?: (postId: string | null, url: string) => void;
  onJobsQueued?: (jobIds: string[]) => void;
  onJobsCompleted?: () => void;
  onToast: (msg: string) => void;
  bottomClearance?: number;
}) {
  const { locale, t } = useI18n();
  const [rawUrls, setRawUrls] = useState('');
  const [autoTag, setAutoTag] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobFilter, setJobFilter] = useState<JobFilter>('all');
  const [loadingJobs, setLoadingJobs] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [retryingIds, setRetryingIds] = useState<Set<string>>(new Set());
  const [retryingAll, setRetryingAll] = useState(false);
  const [jobsError, setJobsError] = useState<string | null>(null);
  const [submitMsg, setSubmitMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const hasToken = Boolean(server.apiToken?.trim());
  const seenDoneIdsRef = useRef<Set<string> | null>(null);
  const submitMsgTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPrefillIdRef = useRef<number | null>(null);

  const parsedUrls = useMemo(() => extractTweetUrls(rawUrls), [rawUrls]);

  useEffect(() => {
    return () => {
      if (submitMsgTimerRef.current) clearTimeout(submitMsgTimerRef.current);
    };
  }, []);

  const flashSubmitMsg = useCallback((msg: { ok: boolean; text: string }) => {
    if (submitMsgTimerRef.current) clearTimeout(submitMsgTimerRef.current);
    setSubmitMsg(msg);
    if (msg.ok) {
      submitMsgTimerRef.current = setTimeout(() => {
        setSubmitMsg(null);
      }, 3600);
    }
  }, []);

  const applyJobList = useCallback(
    (items: Job[]) => {
      setJobs(items);
      const doneIds = items.filter((j) => j.status === 'done').map((j) => j.id);
      if (seenDoneIdsRef.current === null) {
        seenDoneIdsRef.current = new Set(doneIds);
        return;
      }
      let hasNewDone = false;
      for (const id of doneIds) {
        if (!seenDoneIdsRef.current.has(id)) {
          seenDoneIdsRef.current.add(id);
          hasNewDone = true;
        }
      }
      if (hasNewDone) {
        onJobsCompleted?.();
      }
    },
    [onJobsCompleted],
  );

  const jobsCountRef = useRef(0);
  jobsCountRef.current = jobs.length;

  const loadJobs = useCallback(
    async (asRefresh = false, silent = false) => {
      if (!hasToken || !server.apiToken) return;
      if (asRefresh) setRefreshing(true);
      else if (!silent) setLoadingJobs(true);
      setJobsError(null);
      try {
        const { result: items } = await executeWithFailover(
          server,
          (url, timeoutMs) => fetchJobs(url, server.apiToken!, 20, timeoutMs),
        );
        applyJobList(items);
      } catch (err) {
        setJobsError(
          err instanceof Error ? err.message : t('ingest.loadJobsFailed'),
        );
      } finally {
        setLoadingJobs(false);
        setRefreshing(false);
      }
    },
    [hasToken, server, applyJobList, t],
  );

  useEffect(() => {
    seenDoneIdsRef.current = null;
  }, [server.id]);

  useEffect(() => {
    if (!prefillRequest) return;
    if (lastPrefillIdRef.current === prefillRequest.id) return;
    lastPrefillIdRef.current = prefillRequest.id;
    setRawUrls(prefillRequest.text);
    if (prefillRequest.autoTag !== undefined) {
      setAutoTag(prefillRequest.autoTag);
    }
    setSubmitMsg(null);
    onClearPrefill?.(prefillRequest.id);
  }, [prefillRequest, onClearPrefill]);

  useEffect(() => {
    if (!refreshNonce || !hasToken) return;
    void loadJobs(false, jobsCountRef.current > 0);
  }, [refreshNonce, hasToken, loadJobs]);

  useEffect(() => {
    if (!isFocused || !hasToken) return;
    // Defer network/state update slightly until after tab-switch spring starts so switching to "+" stays 120fps
    let timer: ReturnType<typeof setTimeout> | null = null;
    const raf = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        void loadJobs(false, jobsCountRef.current > 0);
      }, 160);
    });
    return () => {
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
    };
  }, [isFocused, hasToken, loadJobs]);

  const counts = useMemo(() => {
    let active = 0;
    let failed = 0;
    let done = 0;
    for (const j of jobs) {
      if (j.status === 'queued' || j.status === 'running') active += 1;
      else if (j.status === 'failed') failed += 1;
      else if (j.status === 'done') done += 1;
    }
    return { all: jobs.length, active, failed, done };
  }, [jobs]);

  const hasActiveJobs = counts.active > 0;

  // Auto-poll every 2.5s while any job is queued or running
  useEffect(() => {
    if (!isFocused || !hasToken || !hasActiveJobs || !server.apiToken) return;
    const timer = setInterval(() => {
      void executeWithFailover(server, (url, timeoutMs) =>
        fetchJobs(url, server.apiToken!, 20, timeoutMs),
      )
        .then(({ result: items }) => applyJobList(items))
        .catch(() => {});
    }, 2500);
    return () => clearInterval(timer);
  }, [isFocused, hasToken, hasActiveJobs, server, applyJobList]);

  const handlePaste = useCallback(async () => {
    const clip = (await Clipboard.getStringAsync()).trim();
    if (!clip) {
      onToast(t('ingest.clipboardEmpty'));
      return;
    }
    const extracted = extractTweetUrls(clip);
    const toAppend = extracted.length > 0 ? extracted.join('\n') : clip;
    setRawUrls((prev) =>
      prev.trim() ? `${prev.trim()}\n${toAppend}` : toAppend,
    );
    setSubmitMsg(null);
  }, [onToast, t]);

  const handleClearInput = useCallback(() => {
    setRawUrls('');
    setSubmitMsg(null);
  }, []);

  const handleChangeUrls = useCallback((v: string) => {
    setRawUrls(v);
    setSubmitMsg((prev) => (prev && !prev.ok ? null : prev));
  }, []);

  const handleSubmit = useCallback(async () => {
    if (!server.apiToken) return;
    const trimmed = rawUrls.trim();
    if (!trimmed) {
      flashSubmitMsg({ ok: false, text: t('ingest.pasteRequired') });
      return;
    }
    const lines =
      parsedUrls.length > 0
        ? parsedUrls
        : trimmed
            .replace(/,/g, '\n')
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean);
    setSubmitting(true);
    setSubmitMsg(null);
    try {
      const { result: res } = await executeWithFailover(
        server,
        (url, timeoutMs) =>
          submitDownload(url, server.apiToken!, lines, autoTag, timeoutMs),
        { idempotent: false },
      );
      if (res.queued > 0) {
        setRawUrls(res.rejected.join('\n'));
        flashSubmitMsg({
          ok: true,
          text:
            res.rejected.length > 0
              ? t('ingest.queuedPartial', {
                  queued: res.queued,
                  rejected: res.rejected.length,
                })
              : t('ingest.queuedAll', { queued: res.queued }),
        });
        if (res.job_ids?.length) {
          onJobsQueued?.(res.job_ids);
        }
        void loadJobs(false);
      } else {
        flashSubmitMsg({
          ok: false,
          text:
            parsedUrls.length === 0
              ? t('ingest.noValidLink')
              : t('feed.submitFailedFormat'),
        });
      }
    } catch (err) {
      flashSubmitMsg({
        ok: false,
        text: err instanceof Error ? err.message : t('ingest.submitFailed'),
      });
    } finally {
      setSubmitting(false);
    }
  }, [
    server,
    rawUrls,
    parsedUrls,
    autoTag,
    flashSubmitMsg,
    onJobsQueued,
    loadJobs,
    t,
  ]);

  const handleRetry = useCallback(
    async (jobId: string) => {
      if (!server.apiToken || retryingIds.has(jobId)) return;
      setRetryingIds((prev) => new Set(prev).add(jobId));
      try {
        const { result: res } = await executeWithFailover(
          server,
          (url, timeoutMs) => retryJob(url, server.apiToken!, jobId, timeoutMs),
          { idempotent: false },
        );
        onToast(t('ingest.requeued'));
        if (res.job_id) onJobsQueued?.([res.job_id]);
        void loadJobs(false);
      } catch (err) {
        onToast(err instanceof Error ? err.message : t('ingest.retryFailed'));
      } finally {
        setRetryingIds((prev) => {
          const next = new Set(prev);
          next.delete(jobId);
          return next;
        });
      }
    },
    [server, retryingIds, onToast, onJobsQueued, loadJobs, t],
  );

  const handleRetryAllFailed = async () => {
    if (!server.apiToken || retryingAll) return;
    const failedJobs = jobs.filter((j) => j.status === 'failed');
    if (failedJobs.length === 0) return;
    setRetryingAll(true);
    const queuedIds: string[] = [];
    let okCount = 0;
    try {
      await Promise.all(
        failedJobs.map(async (j) => {
          try {
            const { result: res } = await executeWithFailover(
              server,
              (url, timeoutMs) =>
                retryJob(url, server.apiToken!, j.id, timeoutMs),
              { idempotent: false },
            );
            okCount += 1;
            if (res.job_id) queuedIds.push(res.job_id);
          } catch {
            /* collect partial successes */
          }
        }),
      );
      if (okCount > 0) {
        onToast(t('ingest.retriedBatch', { count: okCount }));
        if (queuedIds.length) onJobsQueued?.(queuedIds);
        void loadJobs(false);
      } else {
        onToast(t('ingest.retryBatchFailed'));
      }
    } finally {
      setRetryingAll(false);
    }
  };

  const handleCopyJobUrl = useCallback(
    async (url: string) => {
      if (Platform.OS !== 'web') {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
          () => {},
        );
      }
      await Clipboard.setStringAsync(url);
      onToast(t('ingest.copiedLink'));
    },
    [onToast, t],
  );

  const filteredJobs = useMemo(
    () =>
      jobs.filter((j) => {
        if (jobFilter === 'active') {
          return j.status === 'queued' || j.status === 'running';
        }
        if (jobFilter === 'failed') return j.status === 'failed';
        if (jobFilter === 'done') return j.status === 'done';
        return true;
      }),
    [jobs, jobFilter],
  );

  return (
    <View style={[styles.root, { backgroundColor: palette.bg }]}>
      <View
        style={[
          styles.header,
          {
            paddingTop: topInset + SPACE.xxs,
            backgroundColor: palette.glassBg,
          },
        ]}
      >
        <View style={styles.titleRow}>
          <View style={styles.titleLeft}>
            <Text style={[TYPE.titleLg, { color: palette.text }]}>
              {t('ingest.title')}
            </Text>
            {hasToken && counts.active > 0 ? (
              <Text
                style={[
                  TYPE.caption,
                  MONO_FONT,
                  styles.activeCountText,
                  { color: palette.info },
                ]}
              >
                {t('ingest.activeCount', { count: counts.active })}
              </Text>
            ) : null}
          </View>

          <ScalePressable
            pressScale={0.95}
            haptic="selection"
            disabled={!onOpenProfile}
            onPress={onOpenProfile}
            accessibilityRole="button"
            accessibilityLabel={t('ingest.serverBadgeA11y', {
              name: server.name,
            })}
            contentStyle={[
              styles.serverBadge,
              { backgroundColor: palette.surface },
            ]}
          >
            <View
              style={[
                styles.serverDot,
                {
                  backgroundColor: hasToken ? palette.success : palette.subtle,
                },
              ]}
            />
            <Text
              numberOfLines={1}
              style={[TYPE.micro, MONO_FONT, { color: palette.muted }]}
            >
              {server.remoteUrl && activeRoute === 'remote'
                ? t('ingest.tunnelPrefix', { name: server.name })
                : server.name}
            </Text>
          </ScalePressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.body,
          !hasToken && styles.bodyCentered,
          { paddingBottom: Math.max(SPACE.xxl, bottomClearance + SPACE.md) },
        ]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          hasToken ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadJobs(true)}
              tintColor={palette.muted}
            />
          ) : undefined
        }
      >
        {!hasToken ? (
          <ReadonlyTokenGuide
            palette={palette}
            onOpenTokenSettings={onOpenTokenSettings}
            onOpenProfile={onOpenProfile}
          />
        ) : (
          <>
            <IngestComposerCard
              palette={palette}
              rawUrls={rawUrls}
              parsedCount={parsedUrls.length}
              autoTag={autoTag}
              submitting={submitting}
              submitMsg={submitMsg}
              onChangeUrls={handleChangeUrls}
              onClearUrls={handleClearInput}
              onToggleAutoTag={setAutoTag}
              onPaste={() => void handlePaste()}
              onSubmit={() => void handleSubmit()}
            />

            {onOpenShortcutGuide ? (
              <ScalePressable
                pressScale={0.985}
                haptic="selection"
                onPress={onOpenShortcutGuide}
                accessibilityRole="button"
                accessibilityLabel={t('ingest.shortcutEntryTitle')}
                style={styles.shortcutEntryWrap}
                contentStyle={[
                  styles.shortcutEntryCard,
                  { backgroundColor: palette.groupSurface },
                ]}
              >
                <View
                  style={[
                    styles.shortcutIconWrap,
                    { backgroundColor: palette.surface },
                  ]}
                >
                  <Icon name="zap" size={16} color={palette.text} />
                </View>
                <View style={styles.shortcutTextWrap}>
                  <Text
                    style={[
                      TYPE.subhead,
                      styles.shortcutTitle,
                      { color: palette.text },
                    ]}
                  >
                    {t('ingest.shortcutEntryTitle')}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[TYPE.micro, { color: palette.subtle }]}
                  >
                    {t('ingest.shortcutEntryDesc')}
                  </Text>
                </View>
                <Icon
                  name="chevron-right"
                  size={16}
                  color={palette.subtle}
                />
              </ScalePressable>
            ) : null}

            <View style={styles.activitySection}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleLeft}>
                  <Text
                    style={[
                      TYPE.caption,
                      styles.sectionTitle,
                      { color: palette.muted },
                    ]}
                  >
                    {t('ingest.recentJobs')}
                  </Text>
                  {hasActiveJobs ? (
                    <View style={styles.liveSyncBadge}>
                      <View
                        style={[
                          styles.liveSyncDot,
                          { backgroundColor: palette.info },
                        ]}
                      />
                      <Text style={[TYPE.micro, { color: palette.subtle }]}>
                        {t('ingest.autoSync')}
                      </Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.sectionRightActions}>
                  {counts.failed >= 2 ? (
                    <ScalePressable
                      pressScale={0.94}
                      haptic="selection"
                      disabled={retryingAll}
                      onPress={() => void handleRetryAllFailed()}
                      hitSlop={6}
                      contentStyle={styles.headerActionBtn}
                    >
                      {retryingAll ? (
                        <ActivityIndicator
                          size="small"
                          color={palette.danger}
                        />
                      ) : (
                        <Text
                          style={[
                            TYPE.caption,
                            styles.retryAllText,
                            { color: palette.danger },
                          ]}
                        >
                          {t('ingest.retryAll')}
                        </Text>
                      )}
                    </ScalePressable>
                  ) : null}

                  <ScalePressable
                    pressScale={0.92}
                    haptic="selection"
                    disabled={loadingJobs}
                    onPress={() => void loadJobs(false)}
                    hitSlop={6}
                    contentStyle={styles.headerActionBtn}
                  >
                    {loadingJobs && jobs.length > 0 ? (
                      <ActivityIndicator size="small" color={palette.muted} />
                    ) : (
                      <Icon name="refresh" size={14} color={palette.muted} />
                    )}
                    <Text style={[TYPE.caption, { color: palette.muted }]}>
                      {t('common.refresh')}
                    </Text>
                  </ScalePressable>
                </View>
              </View>

              <View style={styles.filterRow}>
                {JOB_FILTERS.map((f) => {
                  const cnt = counts[f.key];
                  const dotColor =
                    f.key === 'active' && cnt > 0
                      ? palette.info
                      : f.key === 'failed' && cnt > 0
                        ? palette.danger
                        : undefined;
                  return (
                    <Chip
                      key={f.key}
                      label={t(f.labelKey)}
                      count={jobs.length > 0 ? cnt : undefined}
                      dotColor={dotColor}
                      palette={palette}
                      selected={jobFilter === f.key}
                      selectedTone="solid"
                      onPress={() => setJobFilter(f.key)}
                    />
                  );
                })}
              </View>

              {loadingJobs && jobs.length === 0 ? (
                <View
                  style={[
                    styles.groupCard,
                    styles.stateCard,
                    { backgroundColor: palette.groupSurface },
                  ]}
                >
                  <ActivityIndicator size="small" color={palette.muted} />
                </View>
              ) : jobsError && jobs.length === 0 ? (
                <View
                  style={[
                    styles.groupCard,
                    styles.stateCard,
                    { backgroundColor: palette.groupSurface },
                  ]}
                >
                  <Text
                    style={[
                      TYPE.subhead,
                      styles.emptyText,
                      { color: palette.danger },
                    ]}
                  >
                    {jobsError}
                  </Text>
                </View>
              ) : filteredJobs.length === 0 ? (
                <View
                  style={[
                    styles.groupCard,
                    styles.stateCard,
                    { backgroundColor: palette.groupSurface },
                  ]}
                >
                  <Text
                    style={[
                      TYPE.subhead,
                      styles.emptyText,
                      { color: palette.subtle },
                    ]}
                  >
                    {emptyFilterMessage(jobFilter, locale)}
                  </Text>
                </View>
              ) : (
                <View
                  style={[
                    styles.groupCard,
                    { backgroundColor: palette.groupSurface },
                  ]}
                >
                  {filteredJobs.map((job, idx) => (
                    <JobRowCard
                      key={job.id}
                      job={job}
                      palette={palette}
                      isLast={idx === filteredJobs.length - 1}
                      isRetrying={retryingIds.has(job.id)}
                      onOpenPost={onOpenPost}
                      onCopyUrl={(url) => void handleCopyJobUrl(url)}
                      onRetry={(id) => void handleRetry(id)}
                    />
                  ))}
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>

      <BottomGlassScrim palette={palette} height={bottomClearance + 14} />
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    paddingBottom: SPACE.sm,
    zIndex: 10,
  },
  titleRow: {
    paddingHorizontal: SPACE.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.md,
  },
  titleLeft: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: SPACE.sm,
  },
  activeCountText: {
    paddingBottom: 1.5,
  },
  serverBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: 196,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: RADIUS.full,
  },
  serverDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    flexShrink: 0,
  },
  body: {
    paddingTop: SPACE.xs,
    paddingBottom: SPACE.xxl,
  },
  bodyCentered: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  shortcutEntryWrap: {
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.md,
  },
  shortcutEntryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    borderRadius: RADIUS.xl,
    paddingHorizontal: SPACE.md,
    paddingVertical: 11,
  },
  shortcutIconWrap: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  shortcutTextWrap: {
    flex: 1,
    gap: 1,
    minWidth: 0,
  },
  shortcutTitle: {
    fontWeight: '600',
  },
  activitySection: {
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.xl,
    gap: SPACE.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.sm,
  },
  sectionTitleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  sectionTitle: {
    fontWeight: '600',
  },
  liveSyncBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  liveSyncDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  sectionRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
  },
  headerActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  retryAllText: {
    fontWeight: '500',
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  groupCard: {
    borderRadius: RADIUS.xl,
    overflow: 'hidden',
  },
  stateCard: {
    paddingVertical: SPACE.xxl,
    paddingHorizontal: SPACE.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    textAlign: 'center',
  },
});
