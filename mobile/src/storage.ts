import AsyncStorage from '@react-native-async-storage/async-storage';

import type { AppConfig, Locale } from './types';

const STORAGE_KEY = '@keptra_mobile/config_v1';
const LEGACY_STORAGE_KEY = '@xboard_mobile/config_v1';

export const DEFAULT_CONFIG: AppConfig = {
  servers: [],
  activeServerId: null,
  themeMode: 'system',
  language: 'en',
  videoMutedDefault: true,
};

export function createServerId(): string {
  return `srv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function loadConfig(): Promise<AppConfig> {
  try {
    let raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const legacy = await AsyncStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy) {
        raw = legacy;
        await AsyncStorage.setItem(STORAGE_KEY, legacy);
        await AsyncStorage.removeItem(LEGACY_STORAGE_KEY);
      }
    }
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<AppConfig>;
    const servers = Array.isArray(parsed.servers) ? parsed.servers : [];
    const activeServerId =
      parsed.activeServerId &&
      servers.some((s) => s.id === parsed.activeServerId)
        ? parsed.activeServerId
        : (servers[0]?.id ?? null);
    const themeMode =
      parsed.themeMode === 'light' ||
      parsed.themeMode === 'dark' ||
      parsed.themeMode === 'system'
        ? parsed.themeMode
        : 'system';
    const language: Locale =
      parsed.language === 'zh' || parsed.language === 'en'
        ? parsed.language
        : 'en';
    return {
      servers,
      activeServerId,
      themeMode,
      language,
      videoMutedDefault:
        typeof parsed.videoMutedDefault === 'boolean'
          ? parsed.videoMutedDefault
          : true,
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export async function saveConfig(config: AppConfig): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* ignore quota/storage errors */
  }
}
