import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';

import {
  extractHostLabel,
  normalizeBaseUrl,
  testDualConnection,
} from '../api';
import { MONO_FONT, RADIUS, SPACE, TYPE } from '../design/tokens';
import { useI18n } from '../i18n';
import { type ParsedPairing, parsePairingPayload } from '../pairing';
import type { Palette } from '../theme';
import type { ConnectionTestResult, ServerProfile } from '../types';
import { QrScannerModal } from './QrScannerModal';
import { Button, Chip, Icon, IconButton, TextField } from './ui';

const EXAMPLES = [
  'http://192.168.1.10:8765',
  'http://nas.local:8765',
];

export function ServerForm({
  palette,
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  palette: Palette;
  initial?: Partial<ServerProfile>;
  submitLabel: string;
  onSubmit: (data: {
    name: string;
    baseUrl: string;
    remoteUrl?: string;
    apiToken?: string;
  }) => void;
  onCancel?: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initial?.name ?? '');
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? '');
  const [remoteUrl, setRemoteUrl] = useState(initial?.remoteUrl ?? '');
  const [apiToken, setApiToken] = useState(initial?.apiToken ?? '');
  const [showToken, setShowToken] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [pairNotice, setPairNotice] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyParsedPairing = (parsed: ParsedPairing, viaQr = false) => {
    setBaseUrl(parsed.baseUrl);
    setRemoteUrl(parsed.remoteUrl ?? '');
    if (parsed.name) setName(parsed.name);
    if (parsed.apiToken) setApiToken(parsed.apiToken);
    setError(null);
    setTestResult(null);
    const prefix = viaQr
      ? t('serverForm.qrSuccess')
      : t('serverForm.pairImported');
    setPairNotice(
      parsed.remoteUrl
        ? `${prefix}${t('serverForm.dualRouteSuffix')}`
        : prefix,
    );
  };

  const handleImportPairing = async () => {
    setError(null);
    setPairNotice(null);
    const clip = (await Clipboard.getStringAsync()).trim();
    if (!clip) {
      setError(t('serverForm.clipEmpty'));
      return;
    }
    const parsed = parsePairingPayload(clip);
    if (!parsed) {
      setError(t('serverForm.clipInvalid'));
      return;
    }
    applyParsedPairing(parsed, false);
  };

  const handleTest = async () => {
    setError(null);
    setTesting(true);
    try {
      const res = await testDualConnection(baseUrl, remoteUrl, apiToken);
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  };

  const handleSave = () => {
    const normalized = normalizeBaseUrl(baseUrl);
    if (!normalized) {
      setError(t('serverForm.enterUrl'));
      return;
    }
    try {
      const parsed = new URL(normalized);
      if (!parsed.host) throw new Error('invalid');
    } catch {
      setError(t('serverForm.invalidUrl'));
      return;
    }
    let normalizedRemote: string | undefined;
    if (remoteUrl.trim()) {
      const candidate = normalizeBaseUrl(remoteUrl);
      try {
        const parsedRemote = new URL(candidate);
        if (!parsedRemote.host) throw new Error('invalid');
        if (candidate !== normalized) normalizedRemote = candidate;
      } catch {
        setError(t('serverForm.invalidRemoteUrl'));
        return;
      }
    }
    setError(null);
    const trimmedName = name.trim() || extractHostLabel(normalized);
    const trimmedToken = apiToken.trim();
    onSubmit({
      name: trimmedName,
      baseUrl: normalized,
      remoteUrl: normalizedRemote,
      apiToken: trimmedToken || undefined,
    });
  };

  const statusTone = testResult
    ? !testResult.ok || testResult.tokenStatus === 'invalid'
      ? {
          bg: palette.dangerSoft,
          fg: palette.danger,
          icon: 'alert-circle' as const,
        }
      : {
          bg: palette.successSoft,
          fg: palette.success,
          icon: 'check-circle' as const,
        }
    : null;

  return (
    <View style={styles.root}>
      <View style={styles.pairRow}>
        <Button
          label={t('serverForm.scanQr')}
          icon="scan-qr"
          accessibilityLabel={t('serverForm.scanQr')}
          palette={palette}
          variant="secondary"
          size="md"
          flex
          onPress={() => setScannerOpen(true)}
        />
        <Button
          label={t('serverForm.pastePairing')}
          icon="clipboard"
          accessibilityLabel={t('serverForm.pastePairing')}
          palette={palette}
          variant="secondary"
          size="md"
          flex
          onPress={() => void handleImportPairing()}
        />
      </View>

      <QrScannerModal
        visible={scannerOpen}
        palette={palette}
        onClose={() => setScannerOpen(false)}
        onParsed={(parsed) => applyParsedPairing(parsed, true)}
        onPasteFallback={() => {
          setScannerOpen(false);
          void handleImportPairing();
        }}
      />

      {pairNotice ? (
        <View style={[styles.feedback, { backgroundColor: palette.successSoft }]}>
          <Icon name="check-circle" size={15} color={palette.success} />
          <Text
            style={[TYPE.caption, styles.feedbackText, { color: palette.success }]}
          >
            {pairNotice}
          </Text>
        </View>
      ) : null}

      <View style={styles.field}>
        <TextField
          palette={palette}
          label={t('serverForm.serverUrl')}
          hint={t('serverForm.lanFirst')}
          error={Boolean(error)}
          value={baseUrl}
          onChangeText={(v) => {
            setBaseUrl(v);
            setError(null);
            setTestResult(null);
          }}
          placeholder="http://192.168.1.10:8765"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="done"
          style={MONO_FONT}
          accessibilityLabel={t('serverForm.serverUrl')}
        />
        <View style={styles.examples}>
          {EXAMPLES.map((ex) => (
            <Chip
              key={ex}
              label={ex}
              size="sm"
              tone="muted"
              mono
              palette={palette}
              onPress={() => {
                setBaseUrl(ex);
                setError(null);
                setTestResult(null);
              }}
            />
          ))}
        </View>
      </View>

      <TextField
        palette={palette}
        label={t('serverForm.tunnelUrl')}
        hint={t('serverForm.tunnelHint')}
        value={remoteUrl}
        onChangeText={(v) => {
          setRemoteUrl(v);
          setError(null);
          setTestResult(null);
        }}
        placeholder="https://xxx.trycloudflare.com"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="done"
        style={remoteUrl ? MONO_FONT : undefined}
        accessibilityLabel={t('serverForm.tunnelUrl')}
      />

      <TextField
        palette={palette}
        label={t('serverForm.nameLabel')}
        value={name}
        onChangeText={setName}
        placeholder={t('serverForm.namePlaceholder')}
        autoCapitalize="none"
        accessibilityLabel={t('serverForm.nameA11y')}
      />

      <TextField
        palette={palette}
        label={t('serverForm.tokenLabel')}
        hint={t('serverForm.tokenHint')}
        value={apiToken}
        onChangeText={(v) => {
          setApiToken(v);
          setTestResult(null);
        }}
        placeholder={t('serverForm.tokenPlaceholder')}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry={!showToken}
        style={apiToken ? MONO_FONT : undefined}
        accessibilityLabel="API Token"
        trailing={
          <IconButton
            icon={showToken ? 'eye-off' : 'eye'}
            iconSize={18}
            size={30}
            color={palette.muted}
            palette={palette}
            accessibilityLabel={
              showToken
                ? t('serverForm.hideTokenA11y')
                : t('serverForm.showTokenA11y')
            }
            onPress={() => setShowToken((v) => !v)}
          />
        }
      />

      {error ? (
        <View style={[styles.feedback, { backgroundColor: palette.dangerSoft }]}>
          <Icon name="alert-circle" size={16} color={palette.danger} />
          <Text style={[TYPE.caption, styles.feedbackText, { color: palette.danger }]}>
            {error}
          </Text>
        </View>
      ) : null}

      {testResult && statusTone ? (
        <View style={[styles.feedback, { backgroundColor: statusTone.bg }]}>
          <Icon name={statusTone.icon} size={16} color={statusTone.fg} />
          <Text style={[TYPE.caption, styles.feedbackText, { color: statusTone.fg }]}>
            {testResult.message}
          </Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        <Button
          label={testing ? t('serverForm.testing') : t('profile.testConnection')}
          icon="activity"
          accessibilityLabel={t('profile.testConnection')}
          palette={palette}
          variant="secondary"
          size="lg"
          loading={testing}
          onPress={() => void handleTest()}
          style={styles.testBtn}
        />
        <Button
          label={submitLabel}
          accessibilityLabel={submitLabel}
          palette={palette}
          variant="primary"
          size="lg"
          flex
          onPress={handleSave}
        />
      </View>

      {onCancel ? (
        <Button
          label={t('common.cancel')}
          palette={palette}
          variant="ghost"
          size="md"
          onPress={onCancel}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: 14,
  },
  pairRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  field: {
    gap: SPACE.xs,
  },
  examples: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACE.xs,
    marginTop: 2,
  },
  feedback: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
    borderRadius: RADIUS.lg,
  },
  feedbackText: {
    flex: 1,
    lineHeight: 18,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: SPACE.xxs,
  },
  testBtn: {
    minWidth: 122,
  },
});
