import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/**
 * Standard "sliders" filter glyph (exact lucide `sliders-horizontal` geometry)
 * plus the Filters label and an active-filter badge.
 *
 * Replaces the gear emoji that used to sit under the search bar: the sliders
 * mark is the conventional affordance for a filter sheet, and drawing it as an
 * SVG keeps it crisp and theme-coloured instead of rendering as a platform
 * emoji.
 */
const SLIDER_LINES = [
  'M21 4h-7',
  'M10 4H3',
  'M21 12h-9',
  'M8 12H3',
  'M21 20h-5',
  'M12 20H3',
  'M14 2v4',
  'M8 10v4',
  'M16 18v4',
];

export function FilterGlyph({ size = 17, color = '#FFFFFF' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {SLIDER_LINES.map((d) => (
        <Path
          key={d}
          d={d}
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          fill="none"
        />
      ))}
    </Svg>
  );
}

export function FilterButton({
  onPress,
  activeCount = 0,
  tint = '#0A4D8C',
  variant = 'solid',
}: {
  onPress: () => void;
  activeCount?: number;
  tint?: string;
  variant?: 'solid' | 'outline';
}) {
  const solid = variant === 'solid';
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={activeCount > 0 ? `Filters, ${activeCount} active` : 'Open filters'}
      style={[styles.wrap, solid ? [styles.solid, { backgroundColor: tint }] : styles.outline]}
    >
      <FilterGlyph size={17} color={solid ? '#FFFFFF' : tint} />
      <Text style={[styles.label, { color: solid ? '#FFFFFF' : tint }]}>Filters</Text>
      {activeCount > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{activeCount}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

/** Same control, icon-only — for narrow rows. */
export function FilterIconButton({
  onPress,
  activeCount = 0,
  tint = '#0A4D8C',
}: {
  onPress: () => void;
  activeCount?: number;
  tint?: string;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={activeCount > 0 ? `Filters, ${activeCount} active` : 'Open filters'}
      style={styles.iconWrap}
    >
      <FilterGlyph size={18} color={tint} />
      {activeCount > 0 ? (
        <View style={styles.iconBadge}>
          <Text style={styles.badgeText}>{activeCount}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  solid: {},
  outline: { backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: '#CBD5E1' },
  label: { fontSize: 13, fontWeight: '900', letterSpacing: 0.2 },
  badge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#F59E0B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#0B1220', fontSize: 10.5, fontWeight: '900' },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  iconBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#F59E0B',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
