import React from 'react';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import type { ViewProps } from 'react-native';
import { cardMotion } from '@/lib/tokens';
import { useReduceMotionKnown } from '@/lib/useReduceMotion';

// حركة ظهور/اختفاء الكارت بـreanimated مش `LayoutAnimation`: الأخير ما عملش أي حاجة
// على الجهاز (New Architecture). «تقليل الحركة» من النظام ← مفيش ولا حركة، الكارت بيظهر ويختفي زي الأول.
// متعرّفين مرة واحدة برّه الرسم عشان reanimated مايعيدش تركيبهم كل render (react-reviewer).
const MOTION = {
  entering: FadeIn.duration(cardMotion.enterMs),
  exiting: FadeOut.duration(cardMotion.exitMs),
  layout: LinearTransition.duration(cardMotion.layoutMs),
};

export function CardTransition({ children, ...rest }: ViewProps & { children?: React.ReactNode }) {
  // `null` = النظام لسه ما ردّش ← من غير حركة: `entering` بيتقري لحظة التركيب بس، فلو استنينا false
  // اللي مفعّل «تقليل الحركة» كان هيشوف الظهور في أول رسمة للرئيسية (react-reviewer، MEDIUM)
  const reduce = useReduceMotionKnown();
  return <Animated.View {...rest} {...(reduce === false ? MOTION : {})}>{children}</Animated.View>;
}
