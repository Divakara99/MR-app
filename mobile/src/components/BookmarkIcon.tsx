import React, { useRef } from 'react';
import { Animated, Pressable, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/**
 * Bookmark icon for Save job — exact lucide bookmark path:
 * M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z
 *  - Unsaved: outlined bookmark (stroke #64748B, width 2, no fill)
 *  - Saved:   solid royal blue bookmark (#1D4ED8)
 * Tap feedback: subtle scale-down to 0.9 while pressed (active:scale-90).
 */

const BOOKMARK_PATH = 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z';

export function BookmarkIcon({ saved, size = 24 }: { saved: boolean; size?: number }): React.JSX.Element {
  const fill = saved ? '#1D4ED8' : 'none';
  const stroke = saved ? '#1D4ED8' : '#64748B';
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={BOOKMARK_PATH} fill={fill} stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function BookmarkButton({
  saved,
  onPress,
  size = 24,
}: {
  saved: boolean;
  onPress: () => void;
  size?: number;
}): React.JSX.Element {
  const scale = useRef(new Animated.Value(1)).current;

  const pressIn = () => {
    Animated.spring(scale, { toValue: 0.9, useNativeDriver: true, speed: 40, bounciness: 4 }).start();
  };
  const pressOut = () => {
    Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 28, bounciness: 6 }).start();
  };

  return (
    <Pressable
      onPress={onPress}
      onPressIn={pressIn}
      onPressOut={pressOut}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={saved ? 'Remove bookmark' : 'Save job'}
      accessibilityState={{ selected: saved }}
    >
      <Animated.View style={[styles.wrap, { transform: [{ scale }] }]}>
        <BookmarkIcon saved={saved} size={size} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
