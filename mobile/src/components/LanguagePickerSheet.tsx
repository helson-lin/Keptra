import { memo, startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { RADIUS, SPACE, TYPE } from '../design/tokens';
import { LOCALE_OPTIONS, useI18n } from '../i18n';
import type { Palette } from '../theme';
import type { Locale } from '../types';
import { BottomSheet, Divider, Icon, IconButton, ScalePressable } from './ui';

/**
 * Extensible Apple-style bottom sheet language picker.
 * Applies the selected locale inside `startTransition` right after the 190ms
 * sheet dismiss animation finishes so closing the sheet never drops a frame.
 */
export const LanguagePickerSheet = memo(function LanguagePickerSheet({
  visible,
  palette,
  onClose,
}: {
  visible: boolean;
  palette: Palette;
  onClose: () => void;
}) {
  const { locale, setLocale, t } = useI18n();
  const [selected, setSelected] = useState<Locale>(locale);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (visible) {
      setSelected(locale);
    }
  }, [visible, locale]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handlePick = useCallback(
    (next: Locale) => {
      setSelected(next);
      onClose();
      if (next === locale) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        startTransition(() => {
          setLocale(next);
        });
      }, 210);
    },
    [locale, onClose, setLocale],
  );

  return (
    <BottomSheet
      visible={visible}
      palette={palette}
      onClose={onClose}
      maxHeight="60%"
      header={
        <View style={styles.headerRow}>
          <Text style={[TYPE.headline, { color: palette.text }]}>
            {t('profile.language')}
          </Text>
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
      <View
        style={[styles.groupCard, { backgroundColor: palette.groupSurface }]}
      >
        {LOCALE_OPTIONS.map((opt, idx) => {
          const active = selected === opt.value;
          const isLast = idx === LOCALE_OPTIONS.length - 1;
          return (
            <View key={opt.value}>
              <ScalePressable
                pressScale={0.985}
                haptic="selection"
                accessibilityRole="radio"
                accessibilityState={{ selected: active, checked: active }}
                accessibilityLabel={opt.label}
                onPress={() => handlePick(opt.value)}
                contentStyle={styles.optionRow}
              >
                <Text
                  style={[
                    TYPE.callout,
                    {
                      color: palette.text,
                      fontWeight: active ? '600' : '400',
                    },
                  ]}
                >
                  {opt.label}
                </Text>
                {active ? (
                  <Icon name="check" size={18} color={palette.text} strokeWidth={2.2} />
                ) : null}
              </ScalePressable>
              {!isLast ? (
                <Divider palette={palette} variant="subtle" inset="content" />
              ) : null}
            </View>
          );
        })}
      </View>
    </BottomSheet>
  );
});

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  groupCard: {
    borderRadius: RADIUS.xl,
    overflow: 'hidden',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.lg,
    paddingVertical: 15,
  },
});
