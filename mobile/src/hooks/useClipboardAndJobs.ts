import { type MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';

import {
  checkRouteOnResume,
  executeWithFailover,
  fetchJobs,
  invalidateRouteCache,
  submitDownload,
} from '../api';
import type { ClipboardPromptSpec } from '../components/BottomTabBar';
import { extractTweetUrls, humanizeError } from '../format';
import { useI18n } from '../i18n';
import {
  buildShortcutCallbackUrl,
  findMatchingServer,
  isSafeShortcutCallbackUrl,
  type ShortcutIngestRequest,
} from '../shortcut';
import type { ServerProfile, TabKey } from '../types';

async function waitForAppActive(timeoutMs = 1200): Promise<void> {
  if (Platform.OS === 'web' || AppState.currentState === 'active') return;
  await new Promise<void>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !settled) {
        settled = true;
        if (timer) clearTimeout(timer);
        sub.remove();
        resolve();
      }
    });
    timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        sub.remove();
        resolve();
      }
    }, timeoutMs);
  });
}

async function readClipboardText(): Promise<string> {
  try {
    await waitForAppActive(1200);
    const text = (await Clipboard.getStringAsync()).trim();
    if (text) return text;
    if (Platform.OS === 'ios') {
      return ((await Clipboard.getUrlAsync()) ?? '').trim();
    }
    return '';
  } catch {
    return '';
  }
}

function triggerHaptic(kind: 'success' | 'warning' | 'error'): void {
  if (Platform.OS === 'web') return;
  const type =
    kind === 'success'
      ? Haptics.NotificationFeedbackType.Success
      : kind === 'warning'
        ? Haptics.NotificationFeedbackType.Warning
        : Haptics.NotificationFeedbackType.Error;
  void Haptics.notificationAsync(type).catch(() => {});
}

function openShortcutCallback(
  rawBaseUrl: string | undefined,
  params: Record<string, string | number | undefined>,
): void {
  const safeBase = isSafeShortcutCallbackUrl(rawBaseUrl);
  if (!safeBase) return;
  const target = buildShortcutCallbackUrl(safeBase, params);
  void Linking.openURL(target).catch(() => {});
}

export function useClipboardAndJobs({
  server,
  servers,
  activeBaseUrlRef,
  lastSyncAtRef,
  selfCopiedAtRef,
  silentSyncLatest,
  showToast,
  onSelectServer,
  onSwitchTab,
  onPrefillIngest,
  onJobsRefreshNeeded,
}: {
  server: ServerProfile;
  servers?: ServerProfile[];
  activeBaseUrlRef: MutableRefObject<string>;
  lastSyncAtRef: MutableRefObject<number>;
  selfCopiedAtRef: MutableRefObject<number>;
  silentSyncLatest: (notifyNew?: boolean) => Promise<void>;
  showToast: (message: string, colorDot?: string | null) => void;
  onSelectServer?: (id: string) => void;
  onSwitchTab?: (tab: TabKey) => void;
  onPrefillIngest?: (prefill: { text: string; autoTag?: boolean }) => void;
  onJobsRefreshNeeded?: () => void;
}) {
  const { t } = useI18n();
  const [clipboardPromptVisible, setClipboardPromptVisible] = useState(false);

  const clipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jobPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingJobsRef = useRef<Map<string, ServerProfile>>(new Map());
  const lastIngestedClipRef = useRef<string | null>(null);
  const suppressClipboardPromptUntilRef = useRef(0);
  const recentShortcutSubmitRef = useRef<{ key: string; at: number } | null>(
    null,
  );

  // Keep activeBaseUrlRef referenced cleanly for callers
  void activeBaseUrlRef;

  useEffect(() => {
    return () => {
      if (clipTimerRef.current) clearTimeout(clipTimerRef.current);
      if (jobPollTimerRef.current) clearInterval(jobPollTimerRef.current);
    };
  }, []);

  const trackIngestJobs = useCallback(
    (jobIds: string[], targetServer?: ServerProfile) => {
      const srv = targetServer ?? server;
      if (!srv.apiToken?.trim() || jobIds.length === 0) return;
      for (const id of jobIds) {
        pendingJobsRef.current.set(id, srv);
      }
      if (jobPollTimerRef.current) return;

      let ticks = 0;

      jobPollTimerRef.current = setInterval(() => {
        ticks += 1;
        if (ticks > 45 || pendingJobsRef.current.size === 0) {
          if (jobPollTimerRef.current) {
            clearInterval(jobPollTimerRef.current);
            jobPollTimerRef.current = null;
          }
          pendingJobsRef.current.clear();
          return;
        }

        const groups = new Map<string, { srv: ServerProfile; ids: string[] }>();
        for (const [jobId, jobSrv] of pendingJobsRef.current.entries()) {
          if (!jobSrv.apiToken?.trim()) {
            pendingJobsRef.current.delete(jobId);
            continue;
          }
          const existing = groups.get(jobSrv.id);
          if (existing) existing.ids.push(jobId);
          else groups.set(jobSrv.id, { srv: jobSrv, ids: [jobId] });
        }

        for (const { srv: jobSrv, ids } of groups.values()) {
          const token = jobSrv.apiToken!;
          void executeWithFailover(jobSrv, (url, timeoutMs) =>
            fetchJobs(url, token, 25, timeoutMs),
          )
            .then(({ result: items }) => {
              let anyDone = false;
              let failedMsg: string | null = null;
              for (const id of ids) {
                const job = items.find((j) => j.id === id);
                if (!job) continue;
                if (job.status === 'done') {
                  pendingJobsRef.current.delete(id);
                  anyDone = true;
                } else if (job.status === 'failed') {
                  pendingJobsRef.current.delete(id);
                  failedMsg = humanizeError(job.error);
                }
              }
              if (anyDone) {
                void silentSyncLatest(false);
                showToast(t('feed.ingestDone'));
              } else if (failedMsg) {
                showToast(t('feed.ingestFailed', { msg: failedMsg }));
              }
              if (pendingJobsRef.current.size === 0 && jobPollTimerRef.current) {
                clearInterval(jobPollTimerRef.current);
                jobPollTimerRef.current = null;
              }
            })
            .catch(() => {});
        }
      }, 2000);
    },
    [server, silentSyncLatest, showToast, t],
  );

  // Foreground resume: check clipboard URL (iOS/Android) & silently refresh gallery if stale
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const handleResume = async () => {
      if (Date.now() - lastSyncAtRef.current > 15000) {
        invalidateRouteCache(server.id);
        void silentSyncLatest(false);
      } else if (server.remoteUrl) {
        void checkRouteOnResume(server);
      }
      if (!server.apiToken?.trim()) return;
      if (Date.now() - selfCopiedAtRef.current < 8000) return;
      if (Date.now() < suppressClipboardPromptUntilRef.current) return;
      try {
        const hasUrl = await Clipboard.hasUrlAsync();
        if (!hasUrl) return;
        if (Date.now() < suppressClipboardPromptUntilRef.current) return;
        setClipboardPromptVisible(true);
        if (clipTimerRef.current) clearTimeout(clipTimerRef.current);
        clipTimerRef.current = setTimeout(
          () => setClipboardPromptVisible(false),
          5000,
        );
      } catch {
        /* ignore clipboard access denial */
      }
    };
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void handleResume();
      }
    });
    return () => sub.remove();
  }, [server, lastSyncAtRef, selfCopiedAtRef, silentSyncLatest]);

  const handleClipboardIngest = useCallback(async () => {
    setClipboardPromptVisible(false);
    if (!server.apiToken) return;
    try {
      const clip = await readClipboardText();
      const urls = extractTweetUrls(clip);
      if (urls.length === 0) {
        showToast(t('feed.clipNoValidUrl'));
        return;
      }
      const key = urls.join('|');
      if (key === lastIngestedClipRef.current) {
        showToast(t('feed.clipAlreadySubmitted'));
        return;
      }
      const { result: res } = await executeWithFailover(
        server,
        (url, timeoutMs) =>
          submitDownload(url, server.apiToken!, urls, true, timeoutMs),
        { idempotent: false },
      );
      if (res.queued > 0) {
        lastIngestedClipRef.current = key;
        showToast(t('feed.clipQueued'));
        if (res.job_ids?.length) {
          trackIngestJobs(res.job_ids, server);
        }
        onJobsRefreshNeeded?.();
      } else {
        showToast(t('feed.submitFailedFormat'));
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : t('feed.ingestErrorFallback'),
      );
    }
  }, [server, showToast, trackIngestJobs, onJobsRefreshNeeded, t]);

  const runShortcutIngest = useCallback(
    async (request: ShortcutIngestRequest) => {
      setClipboardPromptVisible(false);
      if (clipTimerRef.current) {
        clearTimeout(clipTimerRef.current);
        clipTimerRef.current = null;
      }
      suppressClipboardPromptUntilRef.current = Date.now() + 5000;

      const matched = request.serverHint
        ? findMatchingServer(servers ?? [server], request.serverHint)
        : null;
      const targetServer = matched ?? server;
      if (matched && matched.id !== server.id) {
        onSelectServer?.(matched.id);
      }

      if (request.tab === 'feed') {
        onSwitchTab?.('feed');
      } else if (request.tab !== 'stay') {
        onSwitchTab?.('ingest');
      }

      if (!targetServer.apiToken?.trim()) {
        const msg = t('shortcut.missingToken');
        showToast(msg);
        triggerHaptic('warning');
        openShortcutCallback(request.xError, {
          errorCode: 'missing_token',
          errorMessage: msg,
        });
        return;
      }

      let urls: string[] = [];
      if (request.source === 'clipboard') {
        const clip = await readClipboardText();
        if (!clip) {
          const msg = t('shortcut.clipEmpty');
          showToast(msg);
          triggerHaptic('warning');
          openShortcutCallback(request.xError, {
            errorCode: 'clipboard_empty',
            errorMessage: msg,
          });
          return;
        }
        urls = extractTweetUrls(clip);
        if (urls.length === 0) {
          const msg = t('shortcut.clipNoValidUrl');
          showToast(msg);
          triggerHaptic('warning');
          openShortcutCallback(request.xError, {
            errorCode: 'no_valid_url',
            errorMessage: msg,
          });
          return;
        }
      } else {
        urls = request.urls;
        if (urls.length === 0) {
          const msg = t('shortcut.noValidUrl');
          showToast(msg);
          triggerHaptic('warning');
          openShortcutCallback(request.xError, {
            errorCode: 'no_valid_url',
            errorMessage: msg,
          });
          return;
        }
      }

      if (!request.autoSubmit) {
        onPrefillIngest?.({
          text: urls.join('\n'),
          autoTag: request.autoTag,
        });
        showToast(t('shortcut.prefilled', { count: urls.length }));
        openShortcutCallback(request.xSuccess, {
          queued: 0,
          prefilled: urls.length,
        });
        return;
      }

      const urlKey = urls.join('|');
      const dedupKey = `${targetServer.id}::${urlKey}`;
      if (
        recentShortcutSubmitRef.current &&
        recentShortcutSubmitRef.current.key === dedupKey &&
        Date.now() - recentShortcutSubmitRef.current.at < 5000
      ) {
        showToast(t('feed.clipAlreadySubmitted'));
        return;
      }

      showToast(t('shortcut.importing', { count: urls.length }));
      try {
        const { result: res } = await executeWithFailover(
          targetServer,
          (url, timeoutMs) =>
            submitDownload(
              url,
              targetServer.apiToken!,
              urls,
              request.autoTag,
              timeoutMs,
            ),
          { idempotent: false },
        );
        if (res.queued > 0) {
          recentShortcutSubmitRef.current = {
            key: dedupKey,
            at: Date.now(),
          };
          lastIngestedClipRef.current = urlKey;
          triggerHaptic('success');
          showToast(
            res.rejected.length > 0
              ? t('shortcut.queuedPartial', {
                  queued: res.queued,
                  rejected: res.rejected.length,
                })
              : t('shortcut.queuedAll', { queued: res.queued }),
          );
          if (res.job_ids?.length) {
            trackIngestJobs(res.job_ids, targetServer);
          }
          onJobsRefreshNeeded?.();
          openShortcutCallback(request.xSuccess, {
            queued: res.queued,
            job_ids: (res.job_ids ?? []).join(','),
            rejected: res.rejected.length,
          });
        } else {
          triggerHaptic('error');
          onPrefillIngest?.({
            text: urls.join('\n'),
            autoTag: request.autoTag,
          });
          const msg = t('feed.submitFailedFormat');
          showToast(msg);
          openShortcutCallback(request.xError, {
            errorCode: 'submit_rejected',
            errorMessage: msg,
          });
        }
      } catch (err) {
        triggerHaptic('error');
        onPrefillIngest?.({
          text: urls.join('\n'),
          autoTag: request.autoTag,
        });
        const detail =
          err instanceof Error ? err.message : t('feed.ingestErrorFallback');
        showToast(t('shortcut.importFailed', { msg: detail }));
        openShortcutCallback(request.xError, {
          errorCode: 'submit_failed',
          errorMessage: detail,
        });
      }
    },
    [
      server,
      servers,
      onSelectServer,
      onSwitchTab,
      onPrefillIngest,
      onJobsRefreshNeeded,
      showToast,
      trackIngestJobs,
      t,
    ],
  );

  const handleDismissClipboard = useCallback(() => {
    setClipboardPromptVisible(false);
  }, []);

  const handleTriggerClipboardIngest = useCallback(() => {
    void handleClipboardIngest();
  }, [handleClipboardIngest]);

  const clipboardPrompt: ClipboardPromptSpec | null = useMemo(
    () =>
      clipboardPromptVisible
        ? {
            onIngest: handleTriggerClipboardIngest,
            onDismiss: handleDismissClipboard,
          }
        : null,
    [
      clipboardPromptVisible,
      handleTriggerClipboardIngest,
      handleDismissClipboard,
    ],
  );

  return {
    trackIngestJobs,
    clipboardPrompt,
    runShortcutIngest,
  };
}
