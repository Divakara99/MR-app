import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { colors, radius } from '@/lib/theme';

/** One pulsing placeholder card used while vacancies load. */
export function SkeletonCard() {
  const opacity = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 650, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.4, duration: 650, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);

  return (
    <Animated.View style={[styles.card, { opacity }]}>
      <View style={styles.lineWide} />
      <View style={styles.lineMedium} />
      <View style={styles.lineShort} />
      <View style={styles.chipsRow}>
        <View style={styles.chip} />
        <View style={styles.chip} />
        <View style={styles.chip} />
      </View>
    </Animated.View>
  );
}

export function SkeletonList({ count = 4 }: { count?: number }) {
  return (
    <View>
      {Array.from({ length: count }, (_, index) => (
        <SkeletonCard key={index} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 12,
  },
  lineWide: { height: 14, borderRadius: 6, backgroundColor: '#E2E8F0', width: '80%' },
  lineMedium: { height: 12, borderRadius: 6, backgroundColor: '#E2E8F0', width: '55%', marginTop: 8 },
  lineShort: { height: 12, borderRadius: 6, backgroundColor: '#E2E8F0', width: '40%', marginTop: 8 },
  chipsRow: { flexDirection: 'row', gap: 6, marginTop: 12 },
  chip: { height: 22, width: 64, borderRadius: 6, backgroundColor: '#E2E8F0' },
});
