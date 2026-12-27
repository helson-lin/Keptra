import { StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import type { Palette } from '../theme';

export type BrandMarkVariant = 'solid' | 'subtle' | 'bare';

/**
 * Liquid K brand emblem — smooth metaball constellation matching the Web SVG
 * and mobile app icon.
 */
export function BrandMark({
  size = 24,
  palette,
  circle = false,
  variant = 'solid',
}: {
  size?: number;
  palette: Palette;
  circle?: boolean;
  variant?: BrandMarkVariant;
}) {
  const radius = circle ? size / 2 : Math.round(size * 0.28);
  const iconSize =
    variant === 'bare'
      ? size
      : Math.round(size * (circle ? 0.56 : 0.66));

  const fg = variant === 'solid' ? palette.primaryFg : palette.text;
  const containerStyle =
    variant === 'solid'
      ? { backgroundColor: palette.primary }
      : variant === 'subtle'
        ? {
            backgroundColor: palette.surface,
            borderWidth: 1,
            borderColor: palette.hairline,
          }
        : undefined;

  return (
    <View
      style={[
        styles.mark,
        {
          width: size,
          height: size,
          borderRadius: radius,
        },
        containerStyle,
      ]}
    >
      <Svg width={iconSize} height={iconSize} viewBox="0 0 100 100" fill="none">
        <G fill={fg}>
          <Path d="M28 15A11 11 0 0 1 39 26C39 35.5 34.2 41.5 34.2 50C34.2 58.5 39 64.5 39 74A11 11 0 1 1 17 74C17 64.5 21.8 58.5 21.8 50C21.8 41.5 17 35.5 17 26A11 11 0 0 1 28 15Z" />
          <Circle cx={74} cy={26} r={11} />
          <Circle cx={52} cy={50} r={10.5} />
          <Circle cx={74} cy={74} r={11} />
          <Path d="M52.82 39.53Q60.05 35.3 63.15 27.82L73.14 36.97Q65.95 40.7 62.35 48.27Z" />
          <Path d="M52.82 60.47Q60.05 64.7 63.15 72.18L73.14 63.03Q65.95 59.3 62.35 51.73Z" />
        </G>
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  mark: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
