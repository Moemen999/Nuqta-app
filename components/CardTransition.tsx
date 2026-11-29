import React from 'react';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import type { ViewProps } from 'react-native';
import { cardMotion } from '@/lib/tokens';
import { useReduceMotion } from '@/lib/useReduceMotion';

// حركة ظهور/اختفاء الكارت بـreanimated مش `LayoutAnimation`: الأخير ما عملش أي حاجة
// على الجهاز (New Architecture). «تقليل الحركة» من النظام ← مفيش ولا حركة، الكارت بيظهر ويختفي زي الأول.
export function CardTransition({ children, ...rest }: ViewProps & { children?: React.ReactNode }) {
  const reduce = useReduceMotion();
  const motion = reduce
    ? {}
    : {
        entering: FadeIn.duration(cardMotion.enterMs),
        exiting: FadeOut.duration(cardMotion.exitMs),
        layout: LinearTransition.duration(cardMotion.layoutMs),
      };
  return <Animated.View {...rest} {...motion}>{children}</Animated.View>;
}
