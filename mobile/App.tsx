import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  Platform,
  StyleSheet,
  useColorScheme,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { extractHostLabel } from './src/api';
import { BrandMark } from './src/components/BrandMark';
import { I18nProvider } from './src/i18n';
import { parsePairingPayload } from './src/pairing';
import {
  parseShortcutIngestUrl,
  type ShortcutIngestRequest,
} from './src/shortcut';
import { FeedScreen } from './src/screens/FeedScreen';
import { OnboardingScreen } from './src/screens/OnboardingScreen';
import {
  createServerId,
  DEFAULT_CONFIG,
  loadConfig,
  saveConfig,
} from './src/storage';
import { resolvePalette } from './src/theme';
import type { AppConfig, Locale, ServerProfile, ThemeMode } from './src/types';

function MainApp() {
  const systemScheme = useColorScheme();
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [hydrated, setHydrated] = useState(false);
  const [pendingShortcut, setPendingShortcut] =
    useState<ShortcutIngestRequest | null>(null);
  const shortcutSeqRef = useRef(0);
  const handledInitialUrlRef = useRef(false);
  const lastDeepLinkRef = useRef<{ url: string; at: number } | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const styleId = 'keptra-mobile-font-smoothing';
    if (document.getElementById(styleId)) return;
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent =
      'html, body, input, textarea, button { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Inter", sans-serif; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-rendering: optimizeLegibility; font-feature-settings: "cv02", "cv03", "cv04", "cv11"; }';
    document.head.appendChild(style);
  }, []);

  useEffect(() => {
    void loadConfig().then((loaded) => {
      setConfig(loaded);
      setHydrated(true);
    });
  }, []);

  const persist = useCallback((updater: (prev: AppConfig) => AppConfig) => {
    setConfig((prev) => {
      const next = updater(prev);
      setTimeout(() => {
        void saveConfig(next);
      }, 0);
      return next;
    });
  }, []);

  const applyPairingUrl = useCallback(
    (rawUrl: string | null | undefined) => {
      if (!rawUrl) return;
      const parsed = parsePairingPayload(rawUrl);
      if (!parsed) return;
      persist((prev) => {
        const existing = prev.servers.find(
          (s) =>
            s.baseUrl === parsed.baseUrl ||
            (parsed.remoteUrl && s.remoteUrl === parsed.remoteUrl),
        );
        if (existing) {
          return {
            ...prev,
            servers: prev.servers.map((s) =>
              s.id === existing.id
                ? {
                    ...s,
                    name: parsed.name || s.name,
                    baseUrl: parsed.baseUrl,
                    remoteUrl: parsed.remoteUrl ?? s.remoteUrl,
                    apiToken: parsed.apiToken ?? s.apiToken,
                  }
                : s,
            ),
            activeServerId: existing.id,
          };
        }
        const created: ServerProfile = {
          id: createServerId(),
          name: parsed.name || extractHostLabel(parsed.baseUrl),
          baseUrl: parsed.baseUrl,
          remoteUrl: parsed.remoteUrl,
          apiToken: parsed.apiToken,
        };
        return {
          ...prev,
          servers: [...prev.servers, created],
          activeServerId: created.id,
        };
      });
    },
    [persist],
  );

  const handleIncomingUrl = useCallback(
    (rawUrl: string | null | undefined) => {
      const trimmed = (rawUrl ?? '').trim();
      if (!trimmed) return;
      const now = Date.now();
      if (
        lastDeepLinkRef.current &&
        lastDeepLinkRef.current.url === trimmed &&
        now - lastDeepLinkRef.current.at < 800
      ) {
        return;
      }
      lastDeepLinkRef.current = { url: trimmed, at: now };

      if (parsePairingPayload(trimmed)) {
        applyPairingUrl(trimmed);
        return;
      }
      const shortcut = parseShortcutIngestUrl(trimmed);
      if (shortcut) {
        shortcutSeqRef.current += 1;
        setPendingShortcut({
          ...shortcut,
          id: shortcutSeqRef.current,
          rawDeepLink: trimmed,
        });
      }
    },
    [applyPairingUrl],
  );

  const handleConsumeShortcut = useCallback((id: number) => {
    setPendingShortcut((prev) => (prev && prev.id === id ? null : prev));
  }, []);

  // Handle keptra://connect?... pairing links and keptra://ingest... Shortcut links
  useEffect(() => {
    if (!hydrated || Platform.OS === 'web') return;
    if (!handledInitialUrlRef.current) {
      handledInitialUrlRef.current = true;
      void Linking.getInitialURL()
        .then((u) => handleIncomingUrl(u))
        .catch(() => {});
    }
    const sub = Linking.addEventListener('url', (event) => {
      handleIncomingUrl(event.url);
    });
    return () => sub.remove();
  }, [hydrated, handleIncomingUrl]);

  const palette = useMemo(
    () => resolvePalette(config.themeMode, systemScheme),
    [config.themeMode, systemScheme],
  );

  const handleAddServer = useCallback(
    (data: {
      name: string;
      baseUrl: string;
      remoteUrl?: string;
      apiToken?: string;
    }) => {
      const server: ServerProfile = {
        id: createServerId(),
        name: data.name,
        baseUrl: data.baseUrl,
        remoteUrl: data.remoteUrl,
        apiToken: data.apiToken,
      };
      persist((prev) => ({
        ...prev,
        servers: [...prev.servers, server],
        activeServerId: server.id,
      }));
    },
    [persist],
  );

  const handleUpdateServer = useCallback(
    (
      id: string,
      data: {
        name: string;
        baseUrl: string;
        remoteUrl?: string;
        apiToken?: string;
      },
    ) => {
      persist((prev) => ({
        ...prev,
        servers: prev.servers.map((s) => (s.id === id ? { ...s, ...data } : s)),
      }));
    },
    [persist],
  );

  const handleDeleteServer = useCallback(
    (id: string) => {
      persist((prev) => {
        const remaining = prev.servers.filter((s) => s.id !== id);
        const activeServerId =
          prev.activeServerId === id
            ? (remaining[0]?.id ?? null)
            : prev.activeServerId;
        return { ...prev, servers: remaining, activeServerId };
      });
    },
    [persist],
  );

  const handleSelectServer = useCallback(
    (id: string) => {
      persist((prev) => ({ ...prev, activeServerId: id }));
    },
    [persist],
  );

  const handleChangeTheme = useCallback(
    (themeMode: ThemeMode) => {
      persist((prev) => ({ ...prev, themeMode }));
    },
    [persist],
  );

  const handleChangeLanguage = useCallback(
    (language: Locale) => {
      startTransition(() => {
        persist((prev) =>
          prev.language === language ? prev : { ...prev, language },
        );
      });
    },
    [persist],
  );

  const handleChangeVideoMutedDefault = useCallback(
    (videoMutedDefault: boolean) => {
      persist((prev) => ({ ...prev, videoMutedDefault }));
    },
    [persist],
  );

  if (!hydrated) {
    return (
      <View style={[styles.boot, { backgroundColor: palette.bg }]}>
        <BrandMark size={48} palette={palette} variant="subtle" />
      </View>
    );
  }

  const activeServer =
    config.servers.find((s) => s.id === config.activeServerId) ??
    config.servers[0] ??
    null;

  return (
    <I18nProvider locale={config.language} onChangeLocale={handleChangeLanguage}>
      <View style={[styles.root, { backgroundColor: palette.bg }]}>
        <StatusBar style={palette.isDark ? 'light' : 'dark'} />
        {activeServer ? (
          <FeedScreen
            server={activeServer}
            config={config}
            palette={palette}
            pendingShortcut={pendingShortcut}
            onConsumeShortcut={handleConsumeShortcut}
            onSelectServer={handleSelectServer}
            onAddServer={handleAddServer}
            onUpdateServer={handleUpdateServer}
            onDeleteServer={handleDeleteServer}
            onChangeTheme={handleChangeTheme}
            onChangeVideoMutedDefault={handleChangeVideoMutedDefault}
          />
        ) : (
          <OnboardingScreen
            palette={palette}
            themeMode={config.themeMode}
            pendingShortcutNotice={pendingShortcut !== null}
            onChangeTheme={handleChangeTheme}
            onConnect={handleAddServer}
          />
        )}
      </View>
    </I18nProvider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  boot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
