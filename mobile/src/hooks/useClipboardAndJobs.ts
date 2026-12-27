import { type MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as Clipboard from 'expo-clipboard';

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
import type { ServerProfile } from '../types';

export function useClipboardAndJobs({
  server,
  activeBaseUrlRef,
  lastSyncAtRef,
  selfCopiedAtRef,
  silentSyncLatest,
  showToast,
}: {
  server: ServerProfile;
  activeBaseUrlRef: MutableRefObject<string>;
  lastSyncAtRef: MutableRefObject<number>;
  selfCopiedAtRef: MutableRefObject<number>;
  silentSyncLatest: (notifyNew?: boolean) => Promise<void>;
  showToast: (message: string, colorDot?: string | null) => void;
}) {
  const { t } = useI18n();
  const [clipboardPromptVisible, setClipboardPromptVisible] = useState(false);

  const clipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jobPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingJobIdsRef = useRef<Set<string>>(new Set());
  const lastIngestedClipRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (clipTimerRef.current) clearTimeout(clipTimerRef.current);
      if (jobPollTimerRef.current) clearInterval(jobPollTimerRef.current);
    };
  }, []);

  const trackIngestJobs = useCallback(
    (jobIds: string[]) => {
      if (!server.apiToken?.trim() || jobIds.length === 0) return;
      for (const id of jobIds) {
        pendingJobIdsRef.current.add(id);
      }
      if (jobPollTimerRef.current) return;

      let ticks = 0;
      const token = server.apiToken;

      jobPollTimerRef.current = setInterval(() => {
        ticks += 1;
        if (ticks > 45 || pendingJobIdsRef.current.size === 0) {
          if (jobPollTimerRef.current) {
            clearInterval(jobPollTimerRef.current);
            jobPollTimerRef.current = null;
          }
          pendingJobIdsRef.current.clear();
          return;
        }
        void executeWithFailover(server, (url, timeoutMs) =>
          fetchJobs(url, token, 25, timeoutMs),
        )
          .then(({ result: items }) => {
            let anyDone = false;
            let failedMsg: string | null = null;
            for (const id of Array.from(pendingJobIdsRef.current)) {
              const job = items.find((j) => j.id === id);
              if (!job) continue;
              if (job.status === 'done') {
                pendingJobIdsRef.current.delete(id);
                anyDone = true;
              } else if (job.status === 'failed') {
                pendingJobIdsRef.current.delete(id);
                failedMsg = humanizeError(job.error);
              }
            }
            if (anyDone) {
              void silentSyncLatest(false);
              showToast(t('feed.ingestDone'));
            } else if (failedMsg) {
              showToast(t('feed.ingestFailed', { msg: failedMsg }));
            }
            if (pendingJobIdsRef.current.size === 0 && jobPollTimerRef.current) {
              clearInterval(jobPollTimerRef.current);
              jobPollTimerRef.current = null;
            }
          })
          .catch(() => {});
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
      try {
        const hasUrl = await Clipboard.hasUrlAsync();
        if (!hasUrl) return;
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
      const clip = (await Clipboard.getStringAsync()).trim();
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
          trackIngestJobs(res.job_ids);
        }
      } else {
        showToast(t('feed.submitFailedFormat'));
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : t('feed.ingestErrorFallback'),
      );
    }
  }, [server, showToast, trackIngestJobs, t]);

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
  };
}
