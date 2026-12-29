import { memo, useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { CONTROL_HEIGHT, MOTION, SPACE, TYPE } from '../../design/tokens';
import { type TranslationKey, useI18n } from '../../i18n';
import type { Palette } from '../../theme';
import { Chip, IconButton } from '../ui';

const SUBTAB_WIDTH = 64;
const SUBTAB_INDICATOR_W = 24;

const FEED_SUBTABS: { value: string | null; labelKey: TranslationKey }[] = [
  { value: null, labelKey: 'kind.all' },
  { value: 'image', labelKey: 'kind.image' },
  { value: 'video', labelKey: 'kind.video' },
];

export const FeedHeader = memo(function FeedHeader({
  topInset,
  palette,
  focusMode,
  headerOpacity,
  headerShiftY,
  selectedKind,
  secondaryFilterChip,
  secondaryFilterColor,
  hasSecondaryFilters,
  onSelectKind,
  onScrollTop,
  onClearFilters,
  onOpenFilterSheet,
}: {
  topInset: number;
  palette: Palette;
  focusMode: boolean;
  headerOpacity: Animated.AnimatedInterpolation<number>;
  headerShiftY: Animated.AnimatedInterpolation<number>;
  selectedKind: string | null;
  secondaryFilterChip: string | null;
  secondaryFilterColor?: string | null;
  hasSecondaryFilters: boolean;
  onSelectKind: (kind: string | null) => void;
  onScrollTop: () => void;
  onClearFilters: () => void;
  onOpenFilterSheet: () => void;
}) {
  const { t } = useI18n();

  const activeSubIdx = Math.max(
    0,
    FEED_SUBTABS.findIndex((tab) => tab.value === selectedKind),
  );
  const subtabX = useRef(
    new Animated.Value(
      activeSubIdx * SUBTAB_WIDTH + (SUBTAB_WIDTH - SUBTAB_INDICATOR_W) / 2,
    ),
  ).current;

  useEffect(() => {
    const target =
      activeSubIdx * SUBTAB_WIDTH + (SUBTAB_WIDTH - SUBTAB_INDICATOR_W) / 2;
    Animated.spring(subtabX, {
      toValue: target,
      ...MOTION.spring.tab,
      useNativeDriver: MOTION.nativeDriver,
    }).start();
  }, [activeSubIdx, subtabX]);

  return (
    <Animated.View
      pointerEvents={focusMode ? 'none' : 'auto'}
      style={[
        styles.headerWrap,
        {
          paddingTop: topInset,
          backgroundColor: palette.glassBg,
          opacity: headerOpacity,
          transform: [{ translateY: headerShiftY }],
        },
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          {secondaryFilterChip ? (
            <View style={styles.filterChipWrap}>
              <Chip
                label={secondaryFilterChip}
                dotColor={secondaryFilterColor ?? undefined}
                size="sm"
                trailingIcon="close"
                palette={palette}
                onPress={onClearFilters}
              />
            </View>
          ) : null}
        </View>

        <View accessibilityRole="tablist" style={styles.subTabs}>
          {FEED_SUBTABS.map((tab) => {
            const active = selectedKind === tab.value;
            const label = t(tab.labelKey);
            return (
              <Pressable
                key={tab.value ?? 'all'}
                onPress={() => {
                  if (active) onScrollTop();
                  else onSelectKind(tab.value);
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={t('feed.viewSubtabA11y', { label })}
                style={styles.subTabItem}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    TYPE.callout,
                    {
                      color: active ? palette.text : palette.muted,
                      fontWeight: active ? '600' : '500',
                    },
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
          <Animated.View
            testID="feed-subtab-indicator"
            pointerEvents="none"
            style={[
              styles.subTabIndicator,
              {
                backgroundColor: palette.text,
                transform: [{ translateX: subtabX }],
              },
            ]}
          />
        </View>

        <View style={styles.headerRight}>
          <IconButton
            icon="sliders"
            palette={palette}
            badgeDot={hasSecondaryFilters}
            accessibilityLabel={t('feed.filterA11y')}
            onPress={onOpenFilterSheet}
          />
        </View>
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  headerWrap: {
    zIndex: 10,
  },
  headerRow: {
    height: CONTROL_HEIGHT.header,
    paddingHorizontal: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xs,
    minWidth: 0,
  },
  filterChipWrap: {
    maxWidth: 96,
    flexShrink: 1,
  },
  subTabs: {
    width: SUBTAB_WIDTH * FEED_SUBTABS.length,
    height: CONTROL_HEIGHT.header,
    flexDirection: 'row',
    alignItems: 'stretch',
    position: 'relative',
  },
  subTabItem: {
    width: SUBTAB_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subTabIndicator: {
    position: 'absolute',
    bottom: 4,
    left: 0,
    width: SUBTAB_INDICATOR_W,
    height: 2,
    borderRadius: 1,
  },
  headerRight: {
    flex: 1,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
});
