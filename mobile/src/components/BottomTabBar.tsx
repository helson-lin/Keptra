import { memo, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  type LayoutChangeEvent,
  PanResponder,
  Platform,
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';

import {
  CONTROL_HEIGHT,
  MOTION,
  RADIUS,
  SHADOW,
  SPACE,
  TYPE,
} from '../design/tokens';
import { type TranslationKey, useI18n } from '../i18n';
import type { Palette } from '../theme';
import type { TabKey } from '../types';
import { DuotoneIcon, type DuotoneIconName } from './ui/DuotoneIcon';
import { Icon } from './ui/Icon';
import { ScalePressable } from './ui/ScalePressable';

type TabSpec = {
  key: Exclude<TabKey, 'ingest'>;
  labelKey: TranslationKey;
  icon: DuotoneIconName;
};

const MAIN_TABS: TabSpec[] = [
  {
    key: 'feed',
    labelKey: 'tab.feed',
    icon: 'component',
  },
  {
    key: 'discover',
    labelKey: 'tab.discover',
    icon: 'layout-dashboard',
  },
  {
    key: 'profile',
    labelKey: 'tab.profile',
    icon: 'settings',
  },
];

const CAPSULE_PAD = 4;

export const BOTTOM_CAPSULE_HEIGHT = CONTROL_HEIGHT.tabCapsule;

/** Balanced Face ID bottom offset: 24pt on 34pt Home Indicator iPhones, 12pt on non-notched devices. */
export function getBottomBarOffset(bottomInset: number): number {
  return bottomInset > 0 ? Math.max(16, bottomInset - 10) : SPACE.md;
}

export function getBottomBarHeight(bottomInset: number): number {
  return BOTTOM_CAPSULE_HEIGHT + getBottomBarOffset(bottomInset) + 10;
}

const WEB_GLASS_STYLE =
  Platform.OS === 'web'
    ? ({
        backdropFilter: 'blur(28px) saturate(190%)',
        WebkitBackdropFilter: 'blur(28px) saturate(190%)',
      } as unknown as ViewStyle)
    : undefined;

export interface ClipboardPromptSpec {
  onIngest: () => void;
  onDismiss: () => void;
}

function GlassSurface({
  intensity,
  tint,
  style,
  children,
}: {
  intensity: number;
  tint: 'dark' | 'light';
  style: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  if (Platform.OS === 'android') {
    return <View style={style}>{children}</View>;
  }
  return (
    <BlurView intensity={intensity} tint={tint} style={style}>
      {children}
    </BlurView>
  );
}

export const BottomTabBar = memo(function BottomTabBar({
  activeTab,
  palette,
  bottomInset,
  hasActiveFilters,
  hidden = false,
  recessed = false,
  clipboardPrompt = null,
  onSelect,
}: {
  activeTab: TabKey;
  palette: Palette;
  bottomInset: number;
  hasActiveFilters: boolean;
  hidden?: boolean;
  recessed?: boolean;
  clipboardPrompt?: ClipboardPromptSpec | null;
  onSelect: (tab: TabKey) => void;
}) {
  const { t } = useI18n();
  const bottomOffset = getBottomBarOffset(bottomInset);
  const isWeb = Platform.OS === 'web';
  const isAndroid = Platform.OS === 'android';
  const ingestActive = activeTab === 'ingest';
  const activeMainIdx = MAIN_TABS.findIndex((t) => t.key === activeTab);

  const [rowWidth, setRowWidth] = useState(0);
  const slotWidth =
    rowWidth > 0 ? Math.max(0, (rowWidth - CAPSULE_PAD * 2) / MAIN_TABS.length) : 0;

  const pillX = useRef(new Animated.Value(0)).current;
  const pillStretchX = useRef(new Animated.Value(1)).current;
  const pillStretchY = useRef(new Animated.Value(1)).current;
  const pillPresence = useRef(new Animated.Value(ingestActive ? 0 : 1)).current;
  const orbPresence = useRef(new Animated.Value(ingestActive ? 1 : 0)).current;
  const barVisibility = useRef(new Animated.Value(hidden ? 0 : 1)).current;
  const barRecess = useRef(new Animated.Value(recessed ? 1 : 0)).current;
  const clipAnim = useRef(new Animated.Value(0)).current;
  // Threads-style per-tab tactile spring pop when a tab activates
  const tabPopAnims = useRef(MAIN_TABS.map(() => new Animated.Value(1))).current;

  const initXRef = useRef(false);
  const initIngestRef = useRef(false);
  const initHiddenRef = useRef(false);
  const initRecessedRef = useRef(false);
  const initClipRef = useRef(false);
  const draggingRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragHoverIdxRef = useRef(activeMainIdx);
  const slotWidthRef = useRef(slotWidth);
  slotWidthRef.current = slotWidth;
  const activeMainIdxRef = useRef(activeMainIdx);
  activeMainIdxRef.current = activeMainIdx;
  const prevIngestRef = useRef(ingestActive);
  const ingestActiveRef = useRef(ingestActive);
  ingestActiveRef.current = ingestActive;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    const cameFromIngest = prevIngestRef.current && !ingestActive;
    prevIngestRef.current = ingestActive;
    if (slotWidth <= 0 || activeMainIdx < 0 || draggingRef.current) return;
    const targetX = activeMainIdx * slotWidth;
    if (!initXRef.current || cameFromIngest) {
      initXRef.current = true;
      pillX.setValue(targetX);
      pillStretchX.setValue(1);
      pillStretchY.setValue(1);
      if (!cameFromIngest) {
        pillPresence.setValue(ingestActiveRef.current ? 0 : 1);
      }
      return;
    }
    // Threads-style tactile icon spring bounce + liquid glass elastic stretch during travel
    const activePop = tabPopAnims[activeMainIdx];
    if (activePop) {
      activePop.setValue(0.82);
      Animated.spring(activePop, {
        toValue: 1,
        tension: 260,
        friction: 13,
        useNativeDriver: MOTION.nativeDriver,
      }).start();
    }
    Animated.parallel(
      [
        Animated.spring(pillX, {
          toValue: targetX,
          ...MOTION.spring.tab,
          useNativeDriver: MOTION.nativeDriver,
        }),
        Animated.sequence([
          Animated.timing(pillStretchX, {
            toValue: 1.06,
            duration: 90,
            useNativeDriver: MOTION.nativeDriver,
          }),
          Animated.spring(pillStretchX, {
            toValue: 1,
            ...MOTION.spring.tab,
            useNativeDriver: MOTION.nativeDriver,
          }),
        ]),
        Animated.sequence([
          Animated.timing(pillStretchY, {
            toValue: 0.95,
            duration: 90,
            useNativeDriver: MOTION.nativeDriver,
          }),
          Animated.spring(pillStretchY, {
            toValue: 1,
            ...MOTION.spring.tab,
            useNativeDriver: MOTION.nativeDriver,
          }),
        ]),
      ],
      { stopTogether: false },
    ).start();
  }, [
    activeMainIdx,
    ingestActive,
    slotWidth,
    pillX,
    pillStretchX,
    pillStretchY,
    pillPresence,
    tabPopAnims,
  ]);

  useEffect(() => {
    if (!initIngestRef.current) {
      initIngestRef.current = true;
      return;
    }
    Animated.parallel(
      [
        Animated.spring(pillPresence, {
          toValue: ingestActive ? 0 : 1,
          ...MOTION.spring.tab,
          useNativeDriver: MOTION.nativeDriver,
        }),
        Animated.spring(orbPresence, {
          toValue: ingestActive ? 1 : 0,
          ...MOTION.spring.tab,
          useNativeDriver: MOTION.nativeDriver,
        }),
      ],
      { stopTogether: false },
    ).start();
  }, [ingestActive, orbPresence, pillPresence]);

  useEffect(() => {
    if (!initHiddenRef.current) {
      initHiddenRef.current = true;
      return;
    }
    Animated.spring(barVisibility, {
      toValue: hidden ? 0 : 1,
      ...MOTION.spring.tab,
      useNativeDriver: MOTION.nativeDriver,
    }).start();
  }, [hidden, barVisibility]);

  useEffect(() => {
    if (!initRecessedRef.current) {
      initRecessedRef.current = true;
      return;
    }
    Animated.spring(barRecess, {
      toValue: recessed ? 1 : 0,
      ...MOTION.spring.tab,
      useNativeDriver: MOTION.nativeDriver,
    }).start();
  }, [recessed, barRecess]);

  useEffect(() => {
    if (!initClipRef.current) {
      initClipRef.current = true;
      return;
    }
    Animated.spring(clipAnim, {
      toValue: clipboardPrompt ? 1 : 0,
      ...MOTION.spring.toast,
      useNativeDriver: MOTION.nativeDriver,
    }).start();
  }, [clipboardPrompt, clipAnim]);

  // Interactive finger-tracking drag across the 3-tab Liquid Glass capsule (Idea 2)
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          slotWidthRef.current > 0 &&
          Math.abs(g.dx) > 8 &&
          Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
        onPanResponderGrant: () => {
          draggingRef.current = true;
          const baseIdx = Math.max(0, activeMainIdxRef.current);
          dragStartXRef.current = baseIdx * slotWidthRef.current;
          dragHoverIdxRef.current = baseIdx;
          Animated.parallel([
            Animated.spring(pillPresence, {
              toValue: 1,
              ...MOTION.spring.press,
              useNativeDriver: MOTION.nativeDriver,
            }),
            Animated.spring(pillStretchX, {
              toValue: 1.07,
              ...MOTION.spring.press,
              useNativeDriver: MOTION.nativeDriver,
            }),
            Animated.spring(pillStretchY, {
              toValue: 0.94,
              ...MOTION.spring.press,
              useNativeDriver: MOTION.nativeDriver,
            }),
          ]).start();
        },
        onPanResponderMove: (_, g) => {
          const sw = slotWidthRef.current;
          if (sw <= 0) return;
          const maxX = sw * (MAIN_TABS.length - 1);
          const rawX = dragStartXRef.current + g.dx;
          const clampedX = Math.max(0, Math.min(maxX, rawX));
          pillX.setValue(clampedX);

          const hoverIdx = Math.max(
            0,
            Math.min(MAIN_TABS.length - 1, Math.round(clampedX / sw)),
          );
          if (hoverIdx !== dragHoverIdxRef.current) {
            dragHoverIdxRef.current = hoverIdx;
            if (Platform.OS !== 'web') {
              void Haptics.selectionAsync().catch(() => {});
            }
          }
        },
        onPanResponderRelease: () => {
          draggingRef.current = false;
          const sw = slotWidthRef.current;
          const targetIdx = dragHoverIdxRef.current;
          const targetTab = MAIN_TABS[targetIdx]?.key;
          Animated.parallel([
            Animated.spring(pillX, {
              toValue: targetIdx * sw,
              ...MOTION.spring.tab,
              useNativeDriver: MOTION.nativeDriver,
            }),
            Animated.spring(pillStretchX, {
              toValue: 1,
              ...MOTION.spring.tab,
              useNativeDriver: MOTION.nativeDriver,
            }),
            Animated.spring(pillStretchY, {
              toValue: 1,
              ...MOTION.spring.tab,
              useNativeDriver: MOTION.nativeDriver,
            }),
          ]).start();
          if (targetTab) {
            onSelectRef.current(targetTab);
          }
        },
        onPanResponderTerminate: () => {
          draggingRef.current = false;
          const sw = slotWidthRef.current;
          const baseIdx = Math.max(0, activeMainIdxRef.current);
          Animated.parallel([
            Animated.spring(pillX, {
              toValue: baseIdx * sw,
              ...MOTION.spring.tab,
              useNativeDriver: MOTION.nativeDriver,
            }),
            Animated.spring(pillStretchX, {
              toValue: 1,
              ...MOTION.spring.tab,
              useNativeDriver: MOTION.nativeDriver,
            }),
            Animated.spring(pillStretchY, {
              toValue: 1,
              ...MOTION.spring.tab,
              useNativeDriver: MOTION.nativeDriver,
            }),
          ]).start();
        },
      }),
    [pillPresence, pillStretchX, pillStretchY, pillX],
  );

  const handleRowLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0 && Math.abs(w - rowWidth) >= 0.5) {
      setRowWidth(w);
    }
  };

  const rimWidth = isWeb ? 1 : StyleSheet.hairlineWidth;
  const rimColor = palette.isDark
    ? 'rgba(255, 255, 255, 0.12)'
    : 'rgba(17, 17, 19, 0.08)';

  const glassFill = palette.isDark
    ? isWeb
      ? 'rgba(24, 24, 28, 0.80)'
      : isAndroid
        ? 'rgba(24, 24, 28, 0.94)'
        : 'rgba(22, 22, 26, 0.62)'
    : isAndroid
      ? 'rgba(248, 248, 251, 0.96)'
      : 'rgba(250, 250, 252, 0.88)';

  const sheenColors = palette.isDark
    ? (['rgba(255, 255, 255, 0.07)', 'rgba(255, 255, 255, 0.00)'] as const)
    : (['rgba(255, 255, 255, 0.62)', 'rgba(244, 244, 248, 0.10)'] as const);

  const activePillBg = palette.isDark
    ? 'rgba(255, 255, 255, 0.14)'
    : '#111113';
  const activePillBorder = palette.isDark
    ? 'rgba(255, 255, 255, 0.09)'
    : 'transparent';

  // High-contrast achromatic studio duotone: crisp white on solid ink pill in light mode,
  // dark graphite inactive icons/labels on tinted studio glass so every tab passes WCAG AA/AAA.
  const activeIconColor = '#FFFFFF';
  const activeSecondaryOpacity = palette.isDark ? 0.44 : 0.65;
  const inactiveIconPrimary = palette.isDark
    ? 'rgba(255, 255, 255, 0.56)'
    : '#3A3A42';
  const inactiveIconSecondary = palette.isDark
    ? 'rgba(255, 255, 255, 0.28)'
    : 'rgba(58, 58, 66, 0.42)';
  const inactiveFg = palette.isDark
    ? 'rgba(255, 255, 255, 0.64)'
    : '#484850';
  const orbIconColor = ingestActive
    ? '#FFFFFF'
    : palette.isDark
      ? 'rgba(255, 255, 255, 0.78)'
      : '#111113';

  const blurIntensity = Platform.OS === 'ios' ? 58 : 75;

  // Crisp multi-layer contact + ambient studio shadow on Web; restrained native shadow on iOS;
  // avoid Android elevation shadow muddiness on translucent surfaces (P0-2).
  const elevationStyle: ViewStyle | undefined = isAndroid
    ? undefined
    : isWeb
      ? ({
          boxShadow: palette.isDark
            ? '0 2px 4px rgba(0, 0, 0, 0.28), 0 10px 24px -4px rgba(0, 0, 0, 0.46), inset 0 1px 0 rgba(255, 255, 255, 0.09)'
            : '0 1px 2px rgba(0, 0, 0, 0.04), 0 8px 22px -4px rgba(0, 0, 0, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.85)',
        } as unknown as ViewStyle)
      : palette.isDark
        ? SHADOW.glassDark
        : SHADOW.glassLight;

  const activePillShadow: ViewStyle | undefined = palette.isDark
    ? undefined
    : isWeb
      ? ({
          boxShadow: '0 2px 6px rgba(17, 17, 19, 0.16)',
        } as unknown as ViewStyle)
      : {
          shadowColor: '#000000',
          shadowOpacity: 0.14,
          shadowRadius: 6,
          shadowOffset: { width: 0, height: 2 },
        };

  const {
    orbInnerScale,
    orbPlusRotate,
    orbPlusScale,
    barTranslateY,
    barOpacity,
    clipTranslateY,
  } = useMemo(
    () => ({
      orbInnerScale: orbPresence.interpolate({
        inputRange: [0, 1],
        outputRange: [0.72, 1],
      }),
      orbPlusRotate: orbPresence.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '90deg'],
      }),
      orbPlusScale: orbPresence.interpolate({
        inputRange: [0, 1],
        outputRange: [1, 1.06],
      }),
      barTranslateY: Animated.add(
        barVisibility.interpolate({
          inputRange: [0, 1],
          outputRange: [26, 0],
        }),
        barRecess.interpolate({
          inputRange: [0, 1],
          outputRange: [0, 4],
        }),
      ),
      barOpacity: Animated.multiply(
        barVisibility,
        barRecess.interpolate({
          inputRange: [0, 1],
          outputRange: [1, 0.92],
        }),
      ),
      clipTranslateY: clipAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [10, 0],
      }),
    }),
    [barRecess, barVisibility, clipAnim, orbPresence],
  );

  return (
    <Animated.View
      pointerEvents={hidden ? 'none' : 'box-none'}
      style={[
        styles.outerHost,
        {
          bottom: bottomOffset,
          opacity: barOpacity,
          transform: [{ translateY: barTranslateY }],
        },
      ]}
    >
      {/* Floating Clipboard One-Tap Ingest Pill (Idea 7) */}
      {clipboardPrompt ? (
        <Animated.View
          style={[
            styles.clipWrap,
            {
              opacity: clipAnim,
              transform: [{ translateY: clipTranslateY }],
            },
          ]}
        >
          <View
            style={[
              styles.clipShell,
              elevationStyle,
              {
                borderWidth: rimWidth,
                borderColor: palette.isDark
                  ? 'rgba(255, 255, 255, 0.22)'
                  : 'rgba(13, 13, 15, 0.18)',
              },
            ]}
          >
            <GlassSurface
              intensity={blurIntensity}
              tint={palette.isDark ? 'dark' : 'light'}
              style={[
                styles.clipBlur,
                WEB_GLASS_STYLE,
                { backgroundColor: glassFill },
              ]}
            >
              <Pressable
                onPress={clipboardPrompt.onIngest}
                accessibilityRole="button"
                accessibilityLabel={t('clip.detectedA11y')}
                style={styles.clipPress}
              >
                <View style={[styles.clipDot, { backgroundColor: palette.info }]} />
                <Text style={[TYPE.caption, { color: palette.text, fontWeight: '600' }]}>
                  {t('clip.hasLink')}
                </Text>
                <View style={[styles.clipCta, { backgroundColor: palette.primary }]}>
                  <Text
                    style={[
                      TYPE.micro,
                      { color: palette.primaryFg, fontWeight: '600' },
                    ]}
                  >
                    {t('clip.quickIngest')}
                  </Text>
                </View>
              </Pressable>
              <Pressable
                onPress={clipboardPrompt.onDismiss}
                hitSlop={8}
                accessibilityLabel={t('clip.dismissA11y')}
                style={styles.clipDismiss}
              >
                <Icon name="close" size={14} color={palette.muted} />
              </Pressable>
            </GlassSurface>
          </View>
        </Animated.View>
      ) : null}

      <View
        pointerEvents="box-none"
        accessibilityRole="tablist"
        style={styles.host}
      >
        {/* Left: Apple Liquid Glass Floating Capsule with Drag-to-Select Sliding Lens */}
        <View
          style={[
            styles.capsuleShadow,
            elevationStyle,
            { borderWidth: rimWidth, borderColor: rimColor },
          ]}
        >
          <GlassSurface
            intensity={blurIntensity}
            tint={palette.isDark ? 'dark' : 'light'}
            style={[
              styles.capsuleClip,
              WEB_GLASS_STYLE,
              { backgroundColor: glassFill },
            ]}
          >
            <LinearGradient
              pointerEvents="none"
              colors={sheenColors}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.fillAbs}
            />

            <View
              onLayout={handleRowLayout}
              style={styles.capsuleRow}
              {...panResponder.panHandlers}
            >
              {slotWidth > 0 ? (
                <Animated.View
                  testID="bottom-tab-lens"
                  collapsable={false}
                  pointerEvents="none"
                  style={[
                    styles.slidingLens,
                    activePillShadow,
                    {
                      left: CAPSULE_PAD,
                      width: slotWidth,
                      backgroundColor: activePillBg,
                      borderColor: activePillBorder,
                      borderWidth: palette.isDark ? StyleSheet.hairlineWidth : 0,
                      opacity: pillPresence,
                      transform: [
                        { translateX: pillX },
                        { scaleX: pillStretchX },
                        { scaleY: pillStretchY },
                      ],
                    },
                  ]}
                />
              ) : null}

              {MAIN_TABS.map((tab, idx) => {
                const active = tab.key === activeTab;
                const labelFg = active ? activeIconColor : inactiveFg;
                const tabLabel = t(tab.labelKey);
                return (
                  <ScalePressable
                    key={tab.key}
                    pressScale={0.93}
                    haptic="selection"
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={tabLabel}
                    onPress={() => onSelect(tab.key)}
                    style={styles.tabTouch}
                    contentStyle={[
                      styles.tabBtn,
                      active && slotWidth <= 0
                        ? {
                            backgroundColor: activePillBg,
                            borderColor: activePillBorder,
                            borderWidth: StyleSheet.hairlineWidth,
                            borderRadius: BOTTOM_CAPSULE_HEIGHT / 2 - CAPSULE_PAD,
                          }
                        : null,
                    ]}
                  >
                    <Animated.View
                      style={[
                        styles.iconWrap,
                        { transform: [{ scale: tabPopAnims[idx] }] },
                      ]}
                    >
                      <DuotoneIcon
                        name={tab.icon}
                        size={21}
                        color={active ? activeIconColor : inactiveIconPrimary}
                        secondaryColor={
                          active ? undefined : inactiveIconSecondary
                        }
                        secondaryOpacity={activeSecondaryOpacity}
                      />
                      {tab.key === 'discover' && hasActiveFilters ? (
                        <View
                          style={[styles.dot, { backgroundColor: palette.info }]}
                        />
                      ) : null}
                    </Animated.View>
                    <Text
                      numberOfLines={1}
                      style={[
                        TYPE.micro,
                        {
                          color: labelFg,
                          fontWeight: active ? '600' : '500',
                        },
                      ]}
                    >
                      {tabLabel}
                    </Text>
                  </ScalePressable>
                );
              })}
            </View>
          </GlassSurface>
        </View>

        {/* Right: Detached Floating Liquid Glass "+" Orb (outer shell scales as one unit!) */}
        <ScalePressable
          pressScale={0.92}
          haptic="selection"
          accessibilityRole="tab"
          accessibilityState={{ selected: ingestActive }}
          accessibilityLabel={t('tab.ingest')}
          onPress={() => onSelect('ingest')}
          contentStyle={[
            styles.orbShell,
            elevationStyle,
            {
              borderWidth: rimWidth,
              borderColor: clipboardPrompt ? palette.info : rimColor,
            },
          ]}
        >
          <GlassSurface
            intensity={blurIntensity}
            tint={palette.isDark ? 'dark' : 'light'}
            style={[
              styles.orbFill,
              WEB_GLASS_STYLE,
              { backgroundColor: glassFill },
            ]}
          >
            <LinearGradient
              pointerEvents="none"
              colors={sheenColors}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.fillAbs}
            />
            {/* Clean concentric inner fill (zero double ring!) */}
            <Animated.View
              pointerEvents="none"
              style={[
                styles.orbInnerPill,
                activePillShadow,
                {
                  backgroundColor: activePillBg,
                  borderColor: activePillBorder,
                  borderWidth: palette.isDark ? StyleSheet.hairlineWidth : 0,
                  opacity: orbPresence,
                  transform: [{ scale: orbInnerScale }],
                },
              ]}
            />
            <Animated.View
              style={{
                transform: [
                  { rotate: orbPlusRotate },
                  { scale: orbPlusScale },
                ],
              }}
            >
              <Icon
                name="plus"
                size={22}
                color={orbIconColor}
              />
            </Animated.View>
          </GlassSurface>
        </ScalePressable>
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  outerHost: {
    position: 'absolute',
    left: SPACE.lg,
    right: SPACE.lg,
    zIndex: 30,
    gap: SPACE.sm,
  },
  host: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
  },
  fillAbs: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  capsuleShadow: {
    flex: 1,
    height: BOTTOM_CAPSULE_HEIGHT,
    borderRadius: BOTTOM_CAPSULE_HEIGHT / 2,
  },
  capsuleClip: {
    flex: 1,
    borderRadius: BOTTOM_CAPSULE_HEIGHT / 2,
    overflow: 'hidden',
  },
  capsuleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    padding: CAPSULE_PAD,
    position: 'relative',
    zIndex: 1,
  },
  slidingLens: {
    position: 'absolute',
    top: CAPSULE_PAD,
    bottom: CAPSULE_PAD,
    borderRadius: BOTTOM_CAPSULE_HEIGHT / 2 - CAPSULE_PAD,
    zIndex: 0,
  },
  tabTouch: {
    flex: 1,
    height: '100%',
    zIndex: 2,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  iconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    position: 'absolute',
    top: -1,
    right: -4,
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  orbShell: {
    width: BOTTOM_CAPSULE_HEIGHT,
    height: BOTTOM_CAPSULE_HEIGHT,
    borderRadius: BOTTOM_CAPSULE_HEIGHT / 2,
  },
  orbFill: {
    flex: 1,
    borderRadius: BOTTOM_CAPSULE_HEIGHT / 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  orbInnerPill: {
    position: 'absolute',
    width: BOTTOM_CAPSULE_HEIGHT - CAPSULE_PAD * 2,
    height: BOTTOM_CAPSULE_HEIGHT - CAPSULE_PAD * 2,
    borderRadius: BOTTOM_CAPSULE_HEIGHT / 2 - CAPSULE_PAD,
  },
  clipWrap: {
    alignSelf: 'flex-end',
  },
  clipShell: {
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  clipBlur: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: SPACE.md,
    paddingRight: SPACE.xs,
    paddingVertical: 6,
    gap: SPACE.xs,
  },
  clipPress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  clipDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  clipCta: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
  },
  clipDismiss: {
    padding: 4,
  },
});
