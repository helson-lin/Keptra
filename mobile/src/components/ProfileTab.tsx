import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Updates from 'expo-updates';

import { testDualConnection } from '../api';
import {
  CONTROL_HEIGHT,
  MONO_FONT,
  RADIUS,
  SPACE,
  TYPE,
} from '../design/tokens';
import { getLocaleOption, useI18n } from '../i18n';
import type { Palette } from '../theme';
import type {
  ActiveRouteKind,
  AppConfig,
  ConnectionTestResult,
  ServerProfile,
  ThemeMode,
} from '../types';
import { LanguagePickerSheet } from './LanguagePickerSheet';
import { ServerForm } from './ServerForm';
import {
  BottomGlassScrim,
  Button,
  Divider,
  Icon,
  IconButton,
  ScalePressable,
  SectionHeader,
  SegmentedControl,
  ToggleSwitch,
} from './ui';

export const ProfileTab = memo(function ProfileTab({
  palette,
  topInset,
  config,
  activeServer,
  activeRoute = 'lan',
  initialEditServerId,
  onClearInitialEdit,
  onSelectServer,
  onAddServer,
  onUpdateServer,
  onDeleteServer,
  onChangeTheme,
  onChangeVideoMutedDefault,
  onOpenShortcutGuide,
  bottomClearance = 84,
}: {
  palette: Palette;
  topInset: number;
  config: AppConfig;
  activeServer: ServerProfile;
  activeRoute?: ActiveRouteKind;
  initialEditServerId?: string | null;
  onClearInitialEdit?: () => void;
  onSelectServer: (id: string) => void;
  onAddServer: (data: {
    name: string;
    baseUrl: string;
    remoteUrl?: string;
    apiToken?: string;
  }) => void;
  onUpdateServer: (
    id: string,
    data: {
      name: string;
      baseUrl: string;
      remoteUrl?: string;
      apiToken?: string;
    },
  ) => void;
  onDeleteServer: (id: string) => void;
  onChangeTheme: (mode: ThemeMode) => void;
  onChangeVideoMutedDefault: (muted: boolean) => void;
  onOpenShortcutGuide?: () => void;
  bottomClearance?: number;
}) {
  const { locale, t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [langPickerOpen, setLangPickerOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateNotice, setUpdateNotice] = useState<string | null>(null);
  const [updateReady, setUpdateReady] = useState(false);

  const themeOptions = useMemo<{ value: ThemeMode; label: string }[]>(
    () => [
      { value: 'system', label: t('theme.system') },
      { value: 'light', label: t('theme.light') },
      { value: 'dark', label: t('theme.dark') },
    ],
    [t],
  );

  const handleCheckUpdate = useCallback(async () => {
    if (Platform.OS === 'web' || !Updates.isEnabled) {
      setUpdateNotice(t('profile.otaStandaloneOnly'));
      return;
    }
    if (updateReady) {
      try {
        await Updates.reloadAsync();
      } catch {
        setUpdateNotice(t('profile.otaReloadFailed'));
      }
      return;
    }
    setCheckingUpdate(true);
    setUpdateNotice(null);
    try {
      const res = await Updates.checkForUpdateAsync();
      if (!res.isAvailable) {
        setUpdateNotice(t('profile.otaUpToDate'));
        return;
      }
      setUpdateNotice(t('profile.otaDownloading'));
      await Updates.fetchUpdateAsync();
      setUpdateReady(true);
      setUpdateNotice(t('profile.otaReadyDesc'));
      Alert.alert(t('profile.otaReadyTitle'), t('profile.otaReadyMessage'), [
        { text: t('profile.otaLater'), style: 'cancel' },
        {
          text: t('profile.otaRestartNow'),
          onPress: () => {
            void Updates.reloadAsync().catch(() => {});
          },
        },
      ]);
    } catch (err) {
      setUpdateNotice(
        err instanceof Error
          ? t('profile.otaCheckFailedDetail', { msg: err.message })
          : t('profile.otaCheckFailed'),
      );
    } finally {
      setCheckingUpdate(false);
    }
  }, [updateReady, t]);

  useEffect(() => {
    if (initialEditServerId) {
      setAdding(false);
      setEditingId(initialEditServerId);
      onClearInitialEdit?.();
    }
  }, [initialEditServerId, onClearInitialEdit]);

  useEffect(() => {
    setTestResult(null);
  }, [
    activeServer.id,
    activeServer.baseUrl,
    activeServer.remoteUrl,
    activeServer.apiToken,
  ]);

  const editingServer: ServerProfile | undefined = editingId
    ? config.servers.find((s) => s.id === editingId)
    : undefined;

  const handleQuickTest = async () => {
    setTesting(true);
    try {
      const res = await testDualConnection(
        activeServer.baseUrl,
        activeServer.remoteUrl,
        activeServer.apiToken,
        activeServer.id,
      );
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  };

  const confirmDeleteServer = (srv: ServerProfile) => {
    if (Platform.OS === 'web') {
      if (
        typeof window === 'undefined' ||
        window.confirm(t('profile.deleteConfirmWeb', { name: srv.name }))
      ) {
        onDeleteServer(srv.id);
      }
      return;
    }
    Alert.alert(
      t('profile.deleteTitle'),
      t('profile.deleteMessage', { name: srv.name }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => onDeleteServer(srv.id),
        },
      ],
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: palette.bg }]}>
      {/* Profile Top Utility Bar */}
      <View
        style={[
          styles.topBar,
          { paddingTop: topInset, backgroundColor: palette.glassBg },
        ]}
      >
        <View style={styles.topBarInner}>
          {adding || editingServer ? (
            <ScalePressable
              pressScale={0.95}
              haptic="selection"
              onPress={() => {
                setAdding(false);
                setEditingId(null);
              }}
              contentStyle={styles.backBtn}
            >
              <Icon name="chevron-left" size={20} color={palette.text} />
              <Text style={[TYPE.headline, { color: palette.text }]}>
                {adding ? t('profile.addServer') : t('profile.editServer')}
              </Text>
            </ScalePressable>
          ) : (
            <Text style={[TYPE.caption, { color: palette.subtle }]}>
              <Text style={MONO_FONT}>{config.servers.length}</Text>
              {config.servers.length === 1
                ? t('profile.serverCountOne')
                : t('profile.serverCountMany')}
            </Text>
          )}

          {!adding && !editingServer && config.servers.length > 1 ? (
            <View style={styles.utilityIcons}>
              <IconButton
                icon="plus-circle"
                iconSize={22}
                palette={palette}
                accessibilityLabel={t('profile.addServer')}
                onPress={() => setAdding(true)}
              />
            </View>
          ) : null}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.body,
          { paddingBottom: Math.max(SPACE.xxxl, bottomClearance + SPACE.lg) },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {adding ? (
          <View style={styles.formWrap}>
            <ServerForm
              palette={palette}
              submitLabel={t('profile.addAndSwitch')}
              onSubmit={(data) => {
                onAddServer(data);
                setAdding(false);
              }}
              onCancel={() => setAdding(false)}
            />
          </View>
        ) : editingServer ? (
          <View style={styles.formWrap}>
            <ServerForm
              palette={palette}
              initial={editingServer}
              submitLabel={t('profile.saveChanges')}
              onSubmit={(data) => {
                onUpdateServer(editingServer.id, data);
                setEditingId(null);
              }}
              onCancel={() => setEditingId(null)}
            />
          </View>
        ) : (
          <>
            {/* Asymmetric Profile Block */}
            <View style={styles.profileBlock}>
              <View style={styles.profileTop}>
                <View style={styles.profileIdentity}>
                  <Text
                    numberOfLines={1}
                    style={[TYPE.title, { color: palette.text }]}
                  >
                    {activeServer.name}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[TYPE.caption, MONO_FONT, styles.serverUrlText, { color: palette.muted }]}
                  >
                    {activeServer.baseUrl}
                  </Text>
                  {activeServer.remoteUrl ? (
                    <Text
                      numberOfLines={1}
                      style={[TYPE.micro, MONO_FONT, { color: palette.subtle }]}
                    >
                      {t('profile.tunnelLine', { url: activeServer.remoteUrl })}
                    </Text>
                  ) : null}
                  <View style={styles.statusRow}>
                    <View
                      style={[
                        styles.statusPill,
                        {
                          backgroundColor: activeServer.apiToken
                            ? palette.successSoft
                            : palette.surface,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.statusDot,
                          {
                            backgroundColor: activeServer.apiToken
                              ? palette.success
                              : palette.subtle,
                          },
                        ]}
                      />
                      <Text
                        style={[
                          TYPE.caption,
                          styles.statusPillText,
                          {
                            color: activeServer.apiToken
                              ? palette.success
                              : palette.muted,
                          },
                        ]}
                      >
                        {activeServer.apiToken
                          ? t('profile.tokenConnected')
                          : t('profile.readOnlyMode')}
                      </Text>
                    </View>
                    {activeServer.remoteUrl ? (
                      <View
                        style={[
                          styles.statusPill,
                          { backgroundColor: palette.surface },
                        ]}
                      >
                        <Text
                          style={[
                            TYPE.caption,
                            styles.statusPillText,
                            {
                              color:
                                activeRoute === 'remote'
                                  ? palette.info
                                  : palette.muted,
                            },
                          ]}
                        >
                          {activeRoute === 'remote'
                            ? t('profile.routeRemote')
                            : t('profile.routeLan')}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </View>

              {testResult ? (
                <View
                  style={[
                    styles.testBox,
                    {
                      backgroundColor:
                        !testResult.ok || testResult.tokenStatus === 'invalid'
                          ? palette.dangerSoft
                          : palette.successSoft,
                    },
                  ]}
                >
                  <Icon
                    name={
                      !testResult.ok || testResult.tokenStatus === 'invalid'
                        ? 'alert-circle'
                        : 'check-circle'
                    }
                    size={15}
                    color={
                      !testResult.ok || testResult.tokenStatus === 'invalid'
                        ? palette.danger
                        : palette.success
                    }
                  />
                  <Text
                    style={[
                      TYPE.caption,
                      styles.testText,
                      {
                        color:
                          !testResult.ok || testResult.tokenStatus === 'invalid'
                            ? palette.danger
                            : palette.success,
                      },
                    ]}
                  >
                    {testResult.message}
                  </Text>
                </View>
              ) : null}

              {/* Twin Equal-Width Secondary Pill Buttons */}
              <View style={styles.twinButtons}>
                <Button
                  label={t('profile.testConnection')}
                  accessibilityLabel={t('profile.testConnection')}
                  palette={palette}
                  variant="secondary"
                  size="md"
                  flex
                  loading={testing}
                  onPress={() => void handleQuickTest()}
                />
                <Button
                  label={t('profile.editServer')}
                  accessibilityLabel={t('profile.editServer')}
                  palette={palette}
                  variant="secondary"
                  size="md"
                  flex
                  onPress={() => setEditingId(activeServer.id)}
                />
              </View>
            </View>

            {/* Grouped Sections (Apple Inset Grouped) */}
            <View style={styles.groupsStack}>
              {/* Group 1: Saved Servers (omit redundant heading when only 1 server exists — P2-4) */}
              <View style={styles.groupSection}>
                {config.servers.length > 1 ? (
                  <SectionHeader
                    title={t('profile.savedServers')}
                    palette={palette}
                  />
                ) : null}
                <View
                  style={[
                    styles.groupCard,
                    { backgroundColor: palette.groupSurface },
                  ]}
                >
                  {config.servers.length > 1
                    ? config.servers.map((srv) => {
                        const active = srv.id === config.activeServerId;
                        return (
                          <View key={srv.id}>
                            <ScalePressable
                              pressScale={0.985}
                              haptic="selection"
                              onPress={() => onSelectServer(srv.id)}
                              contentStyle={styles.serverRow}
                            >
                              <Icon
                                name={
                                  active ? 'check-circle' : 'circle-outline'
                                }
                                size={19}
                                color={
                                  active ? palette.text : palette.tabInactive
                                }
                              />
                              <View style={styles.serverInfo}>
                                <Text
                                  numberOfLines={1}
                                  style={[TYPE.callout, { color: palette.text }]}
                                >
                                  {srv.name}
                                </Text>
                                <Text
                                  numberOfLines={1}
                                  style={[
                                    TYPE.caption,
                                    MONO_FONT,
                                    { color: palette.subtle },
                                  ]}
                                >
                                  {srv.baseUrl}
                                </Text>
                              </View>
                              <View style={styles.serverActions}>
                                <IconButton
                                  icon="edit"
                                  iconSize={17}
                                  size={32}
                                  color={palette.muted}
                                  palette={palette}
                                  accessibilityLabel={t(
                                    'profile.editServerA11y',
                                    { name: srv.name },
                                  )}
                                  onPress={() => setEditingId(srv.id)}
                                />
                                <IconButton
                                  icon="trash"
                                  iconSize={17}
                                  size={32}
                                  color={palette.muted}
                                  palette={palette}
                                  accessibilityLabel={t(
                                    'profile.deleteServerA11y',
                                    { name: srv.name },
                                  )}
                                  onPress={() => confirmDeleteServer(srv)}
                                />
                              </View>
                            </ScalePressable>
                            <Divider
                              palette={palette}
                              variant="subtle"
                              inset="leadingIcon"
                            />
                          </View>
                        );
                      })
                    : null}
                  <ScalePressable
                    pressScale={0.985}
                    haptic="selection"
                    onPress={() => setAdding(true)}
                    accessibilityRole="button"
                    accessibilityLabel={t('profile.addAnotherServer')}
                    contentStyle={styles.addServerRow}
                  >
                    <Icon
                      name="plus-circle"
                      size={19}
                      color={palette.muted}
                    />
                    <Text
                      style={[
                        TYPE.callout,
                        styles.addServerText,
                        { color: palette.text },
                      ]}
                    >
                      {t('profile.addAnotherServer')}
                    </Text>
                    <Icon
                      name="chevron-right"
                      size={16}
                      color={palette.subtle}
                    />
                  </ScalePressable>
                </View>
              </View>

              {/* Group 2: Appearance */}
              <View style={styles.groupSection}>
                <SectionHeader
                  title={t('profile.appearance')}
                  palette={palette}
                />
                <SegmentedControl
                  options={themeOptions}
                  value={config.themeMode}
                  onChange={onChangeTheme}
                  palette={palette}
                  size="md"
                  accessibilityLabelPrefix={t('profile.themePrefix')}
                />
              </View>

              {/* Group 3: Preferences (Language Picker, Playback & OTA Updates) */}
              <View
                style={[
                  styles.groupCard,
                  { backgroundColor: palette.groupSurface },
                ]}
              >
                <ScalePressable
                  pressScale={0.985}
                  haptic="selection"
                  onPress={() => setLangPickerOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel={`${t('profile.language')}: ${getLocaleOption(locale).label}`}
                  contentStyle={styles.pickerRow}
                >
                  <Text style={[TYPE.callout, { color: palette.text }]}>
                    {t('profile.language')}
                  </Text>
                  <View style={styles.pickerValueWrap}>
                    <Text style={[TYPE.subhead, { color: palette.muted }]}>
                      {getLocaleOption(locale).label}
                    </Text>
                    <Icon
                      name="chevron-right"
                      size={16}
                      color={palette.subtle}
                    />
                  </View>
                </ScalePressable>

                <Divider palette={palette} variant="subtle" inset="content" />

                {onOpenShortcutGuide ? (
                  <>
                    <ScalePressable
                      pressScale={0.985}
                      haptic="selection"
                      onPress={onOpenShortcutGuide}
                      accessibilityRole="button"
                      accessibilityLabel={t('profile.shortcuts')}
                      contentStyle={styles.pickerRow}
                    >
                      <Text style={[TYPE.callout, { color: palette.text }]}>
                        {t('profile.shortcuts')}
                      </Text>
                      <View style={styles.pickerValueWrap}>
                        <Text
                          style={[
                            TYPE.caption,
                            MONO_FONT,
                            { color: palette.muted },
                          ]}
                        >
                          keptra://
                        </Text>
                        <Icon
                          name="chevron-right"
                          size={16}
                          color={palette.subtle}
                        />
                      </View>
                    </ScalePressable>

                    <Divider palette={palette} variant="subtle" inset="content" />
                  </>
                ) : null}

                <View style={styles.toggleRow}>
                  <View style={styles.toggleInfo}>
                    <Text style={[TYPE.callout, { color: palette.text }]}>
                      {t('profile.muteByDefault')}
                    </Text>
                    <Text style={[TYPE.caption, { color: palette.subtle }]}>
                      {t('profile.muteByDefaultDesc')}
                    </Text>
                  </View>
                  <ToggleSwitch
                    value={config.videoMutedDefault}
                    onValueChange={onChangeVideoMutedDefault}
                    palette={palette}
                    accessibilityLabel={t('profile.muteByDefault')}
                  />
                </View>

                <Divider palette={palette} variant="subtle" inset="content" />

                <View style={styles.toggleRow}>
                  <View style={styles.toggleInfo}>
                    <Text style={[TYPE.callout, { color: palette.text }]}>
                      {t('profile.otaTitle')}
                    </Text>
                    <Text style={[TYPE.caption, { color: palette.subtle }]}>
                      {updateNotice ??
                        (Updates.isEnabled
                          ? t('profile.otaChannelDesc', {
                              channel: Updates.channel || 'preview',
                            })
                          : t('profile.otaFallbackDesc'))}
                    </Text>
                  </View>
                  <Button
                    label={
                      updateReady
                        ? t('profile.otaRestartNow')
                        : t('profile.checkUpdate')
                    }
                    palette={palette}
                    variant={updateReady ? 'primary' : 'secondary'}
                    size="sm"
                    loading={checkingUpdate}
                    onPress={() => void handleCheckUpdate()}
                  />
                </View>
              </View>
            </View>

            <Text
              style={[
                TYPE.micro,
                MONO_FONT,
                styles.version,
                { color: palette.subtle },
              ]}
            >
              {Updates.updateId
                ? `Keptra v1.0.0 · ${Updates.updateId.slice(0, 7)}`
                : 'Keptra v1.0.0'}
            </Text>
          </>
        )}
      </ScrollView>

      <BottomGlassScrim palette={palette} height={bottomClearance + 14} />

      <LanguagePickerSheet
        visible={langPickerOpen}
        palette={palette}
        onClose={() => setLangPickerOpen(false)}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topBar: {
    zIndex: 10,
  },
  topBarInner: {
    height: CONTROL_HEIGHT.header,
    paddingHorizontal: SPACE.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginLeft: -4,
  },
  utilityIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xxs,
  },
  body: {
    flexGrow: 1,
  },
  formWrap: {
    padding: SPACE.lg,
  },
  profileBlock: {
    paddingHorizontal: SPACE.lg,
    paddingTop: 10,
    paddingBottom: 18,
    gap: 14,
  },
  profileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
  },
  profileIdentity: {
    flex: 1,
    gap: SPACE.xxs,
    minWidth: 0,
  },
  serverUrlText: {
    fontWeight: '400',
  },
  statusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: SPACE.xxs,
  },
  statusPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: RADIUS.full,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusPillText: {
    fontWeight: '600',
  },
  testBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: SPACE.md,
    paddingVertical: 9,
    borderRadius: RADIUS.md,
  },
  testText: {
    flex: 1,
  },
  twinButtons: {
    flexDirection: 'row',
    gap: 10,
  },
  groupsStack: {
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.xs,
    gap: SPACE.xl,
  },
  groupSection: {
    gap: SPACE.sm,
  },
  groupCard: {
    borderRadius: RADIUS.xl,
    overflow: 'hidden',
  },
  serverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
  },
  serverInfo: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  serverActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  addServerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: SPACE.lg,
    paddingVertical: 14,
  },
  addServerText: {
    flex: 1,
    fontWeight: '500',
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingVertical: 15,
  },
  pickerValueWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingVertical: 14,
  },
  toggleInfo: {
    flex: 1,
    gap: 2,
  },
  version: {
    textAlign: 'center',
    marginTop: 'auto',
    paddingTop: 28,
    letterSpacing: 0.3,
  },
});
