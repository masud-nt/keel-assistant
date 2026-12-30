import { useState } from "react";
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, "style"> & { style?: StyleProp<ViewStyle>; /** How far it sinks when pressed. */ sink?: number };

/** Anything that can be tapped. It answers the finger at once, on the UI thread. */
export function Press({ style, sink = 0.97, disabled, onPressIn, onPressOut, accessibilityRole = "button", ...rest }: Props) {
  const [down, setDown] = useState(false);
  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      accessibilityRole={accessibilityRole}
      accessibilityState={{ disabled: !!disabled, ...rest.accessibilityState }}
      onPressIn={(e) => {
        setDown(true);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setDown(false);
        onPressOut?.(e);
      }}
      style={[style, { opacity: disabled ? 0.38 : down ? 0.8 : 1, transform: [{ scale: down ? sink : 1 }], transitionProperty: ["transform", "opacity"], transitionDuration: 120 }]}
    />
  );
}
