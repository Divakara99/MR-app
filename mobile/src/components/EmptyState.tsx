import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { colors, radius } from '@/lib/theme';

type Props = {
  emoji?: string;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
};

/** Centered empty / error state with an optional retry action. */
export function EmptyState({ emoji = '🔍', title, message, actionLabel, onAction }: Props) {
  return (
    <View style={styles.wrap}>
      <Text style={styles.emoji}>{emoji}</Text>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.message}>{message}</Text>
      {actionLabel && onAction ? (
        <TouchableOpacity style={styles.button} onPress={onAction} activeOpacity={0.85}>
          <Text style={styles.buttonText}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    paddingHorizontal: 32,
    paddingVertical: 48,
  },
  emoji: { fontSize: 40, marginBottom: 12 },
  title: { fontSize: 16.5, fontWeight: '800', color: colors.text, textAlign: 'center' },
  message: {
    marginTop: 6,
    fontSize: 13.5,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 20,
  },
  button: {
    marginTop: 18,
    backgroundColor: colors.primary,
    borderRadius: radius.xl,
    paddingHorizontal: 26,
    paddingVertical: 12,
  },
  buttonText: { color: colors.white, fontWeight: '800', fontSize: 14 },
});
