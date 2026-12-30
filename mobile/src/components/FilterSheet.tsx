import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { SPACE, TYPE } from '../design/tokens';
import { DEFAULT_SORT, getSortOptions, SYSTEM_TAGS } from '../format';
import { useI18n } from '../i18n';
import { PRESET_COLORS, type PresetColor } from '../paletteExtract';
import type { Palette } from '../theme';
import type { AspectKey, Filters, PlatformKey, SortKey, Tag } from '../types';
import {
  BottomSheet,
  Button,
  Chip,
  IconButton,
  ScalePressable,
  SectionHeader,
  SegmentedControl,
  TextField,
} from './ui';

export function FilterSheet({
  visible,
  palette,
  filters,
  tags,
  onClose,
  onApply,
  onRandom,
}: {
  visible: boolean;
  palette: Palette;
  filters: Filters;
  tags: Tag[];
  onClose: () => void;
  onApply: (next: Filters) => void;
  onRandom: () => void;
}) {
  const { locale, t, formatTagName } = useI18n();
  const [draft, setDraft] = useState<Filters>(filters);
  const prevSortRef = useRef<SortKey>(
    filters.sort === 'color' ? DEFAULT_SORT : filters.sort,
  );

  const mediaKinds = useMemo<{ value: string | null; label: string }[]>(
    () => [
      { value: null, label: t('kind.all') },
      { value: 'image', label: t('kind.image') },
      { value: 'video', label: t('kind.video') },
    ],
    [t],
  );

  const platformOptions = useMemo<{ value: PlatformKey; label: string }[]>(
    () => [
      { value: 'x', label: t('platform.x') },
      { value: 'threads', label: t('platform.threads') },
      { value: 'xiaohongshu', label: t('platform.xiaohongshu') },
    ],
    [t],
  );

  const aspectOptions = useMemo<{ value: AspectKey; label: string }[]>(
    () => [
      { value: 'landscape', label: t('aspect.landscape') },
      { value: 'portrait', label: t('aspect.portrait') },
      { value: 'square', label: t('aspect.square') },
      { value: 'tall', label: t('aspect.tall') },
    ],
    [t],
  );

  const sortOptions = useMemo(
    () => getSortOptions(locale, { includeColor: Boolean(draft.color) }),
    [locale, draft.color],
  );

  useEffect(() => {
    if (visible) {
      setDraft(filters);
      if (filters.sort !== 'color') {
        prevSortRef.current = filters.sort;
      }
    }
  }, [visible, filters]);

  const topicTags = tags.filter(
    (tg) => !SYSTEM_TAGS.has(tg.name) && (tg.count > 0 || draft.tag === tg.name),
  );

  const togglePresetColor = (preset: PresetColor) => {
    setDraft((d) => {
      if (d.color?.toUpperCase() === preset.hex) {
        return {
          ...d,
          color: null,
          colorThreshold: null,
          sort: d.sort === 'color' ? prevSortRef.current : d.sort,
        };
      }
      if (!d.color && d.sort !== 'color') {
        prevSortRef.current = d.sort;
      }
      return {
        ...d,
        color: preset.hex,
        colorThreshold: preset.threshold,
        sort: 'color',
      };
    });
  };

  const reset = () => {
    setDraft({
      tag: null,
      kind: null,
      q: '',
      author: null,
      platform: null,
      aspect: null,
      color: null,
      colorThreshold: null,
      sort: DEFAULT_SORT,
    });
  };

  return (
    <BottomSheet
      visible={visible}
      palette={palette}
      onClose={onClose}
      maxHeight="82%"
      header={
        <View style={styles.headerRow}>
          <Text style={[TYPE.headline, { color: palette.text }]}>
            {t('filter.title')}
          </Text>
          <View style={styles.headerRight}>
            <Button
              label={t('filter.random')}
              icon="shuffle"
              palette={palette}
              variant="secondary"
              size="sm"
              onPress={() => {
                onClose();
                onRandom();
              }}
            />
            <IconButton
              icon="close"
              variant="surface"
              palette={palette}
              color={palette.muted}
              size={32}
              iconSize={16}
              accessibilityLabel={t('filter.closeA11y')}
              onPress={onClose}
            />
          </View>
        </View>
      }
      footer={
        <>
          <Button
            label={t('common.resetFilters')}
            palette={palette}
            variant="secondary"
            size="lg"
            onPress={reset}
          />
          <Button
            label={t('filter.apply')}
            palette={palette}
            variant="primary"
            size="lg"
            flex
            onPress={() => {
              onApply(draft);
              onClose();
            }}
          />
        </>
      }
    >
      {/* Search */}
      <View style={styles.section}>
        <SectionHeader title={t('filter.keyword')} palette={palette} />
        <TextField
          palette={palette}
          leadingIcon="search"
          clearable
          value={draft.q}
          onChangeText={(q) => setDraft((d) => ({ ...d, q }))}
          placeholder={t('filter.keywordPlaceholder')}
          autoCapitalize="none"
          returnKeyType="search"
        />
      </View>

      {/* Author filter chip if active */}
      {draft.author ? (
        <View style={styles.section}>
          <SectionHeader title={t('filter.author')} palette={palette} />
          <View style={styles.chipWrap}>
            <Chip
              label={`@${draft.author.replace(/^@/, '')}`}
              palette={palette}
              trailingIcon="close"
              onPress={() => setDraft((d) => ({ ...d, author: null }))}
            />
          </View>
        </View>
      ) : null}

      {/* Media type segmented */}
      <View style={styles.section}>
        <SectionHeader title={t('filter.mediaType')} palette={palette} />
        <SegmentedControl
          options={mediaKinds}
          value={draft.kind}
          onChange={(kind) => setDraft((d) => ({ ...d, kind }))}
          palette={palette}
          size="md"
        />
      </View>

      {/* Platform source */}
      <View style={styles.section}>
        <SectionHeader title={t('filter.platform')} palette={palette} />
        <View style={styles.chipGrid}>
          {platformOptions.map((opt) => {
            const active = draft.platform === opt.value;
            return (
              <Chip
                key={opt.value}
                label={opt.label}
                palette={palette}
                selected={active}
                selectedTone="solid"
                onPress={() =>
                  setDraft((d) => ({
                    ...d,
                    platform: active ? null : opt.value,
                  }))
                }
              />
            );
          })}
        </View>
      </View>

      {/* Aspect ratio */}
      <View style={styles.section}>
        <SectionHeader title={t('filter.aspect')} palette={palette} />
        <View style={styles.chipGrid}>
          {aspectOptions.map((opt) => {
            const active = draft.aspect === opt.value;
            return (
              <Chip
                key={opt.value}
                label={opt.label}
                palette={palette}
                selected={active}
                selectedTone="solid"
                onPress={() =>
                  setDraft((d) => ({
                    ...d,
                    aspect: active ? null : opt.value,
                  }))
                }
              />
            );
          })}
        </View>
      </View>

      {/* Color palette presets */}
      <View style={styles.section}>
        <SectionHeader
          title={
            draft.color
              ? `${t('filter.color')} · ${draft.color}`
              : t('filter.color')
          }
          palette={palette}
        />
        <View style={styles.colorGrid}>
          {PRESET_COLORS.map((preset) => {
            const active = draft.color?.toUpperCase() === preset.hex;
            const name = locale === 'zh' ? preset.labelZh : preset.labelEn;
            return (
              <ScalePressable
                key={preset.key}
                pressScale={0.86}
                haptic="selection"
                onPress={() => togglePresetColor(preset)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={t('filter.colorPresetA11y', {
                  name,
                  hex: preset.hex,
                })}
                contentStyle={[
                  styles.colorRing,
                  active && {
                    borderColor: palette.text,
                    borderWidth: 2,
                  },
                ]}
              >
                <View
                  style={[
                    styles.colorDot,
                    {
                      backgroundColor: preset.hex,
                      borderColor: palette.isDark
                        ? 'rgba(255, 255, 255, 0.20)'
                        : 'rgba(0, 0, 0, 0.14)',
                    },
                  ]}
                />
              </ScalePressable>
            );
          })}
        </View>
      </View>

      {/* Sort */}
      <View style={styles.section}>
        <SectionHeader title={t('filter.sortBy')} palette={palette} />
        <View style={styles.chipGrid}>
          {sortOptions.map((opt) => (
            <Chip
              key={opt.value}
              label={opt.label}
              palette={palette}
              selected={draft.sort === opt.value}
              selectedTone="solid"
              onPress={() =>
                setDraft((d) => ({ ...d, sort: opt.value as SortKey }))
              }
            />
          ))}
        </View>
      </View>

      {/* Topic Tags */}
      <View style={styles.section}>
        <SectionHeader
          title={`${t('filter.topicTags')}${topicTags.length ? ` (${topicTags.length})` : ''}`}
          palette={palette}
        />
        <View style={styles.chipGrid}>
          <Chip
            label={t('filter.allTopics')}
            palette={palette}
            selected={draft.tag === null}
            selectedTone="solid"
            onPress={() => setDraft((d) => ({ ...d, tag: null }))}
          />
          {topicTags.map((tg) => {
            const active = draft.tag === tg.name;
            return (
              <Chip
                key={tg.name}
                label={formatTagName(tg.name)}
                count={tg.count}
                dotColor={tg.color}
                palette={palette}
                selected={active}
                selectedTone="solid"
                onPress={() =>
                  setDraft((d) => ({
                    ...d,
                    tag: active ? null : tg.name,
                  }))
                }
              />
            );
          })}
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.md,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  section: {
    gap: SPACE.sm,
  },
  chipWrap: {
    alignSelf: 'flex-start',
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACE.sm,
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACE.sm,
  },
  colorRing: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
