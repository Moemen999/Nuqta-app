import { useTheme, type ThemeColors } from '@/context/ThemeContext';
import { MIN_TOUCH, overlayCenteredStyle, radius, space, typeScale, leading } from '@/lib/tokens';
import { Component, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Alert, Animated, Dimensions, Easing, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { LineIcon } from '@/components/LineIcon';
import { hapticSuccess } from '@/lib/haptics';
import { Text } from '@/components/AppText';
import { PressableScale } from '@/components/PressableScale';

/**
 * رسالة نتيجة بزرار واحد ("تمام") بشكل التطبيق نفسه — بديل `Alert.alert` في
 * مسارات الفلوس (2026-09-29).
 *
 * الـAlert الأصلي على أندرويد عنوانه على الشمال، وزراره "OK" بالإنجليزي، وأبيض
 * حتى في الثيم الغامق — وده بالظبط لحظة رقم فلوس اتغيّر ("الأقساط بقت 8 بدل
 * 6")، أو ما اتسجلش. الرسالة هنا عربي من اليمين، بألوان الثيمين، وزرار "تمام".
 * `accessibilityViewIsModal` لـiOS بس؛ في أندرويد الـModal شباك لوحده فالتركيز
 * محبوس جواه أصلاً.
 *
 * **ليه في الجذر مش جوه كل مودال:** مودالات الدفعة والزيادة بتتقفل بعد الحفظ
 * على طول، فرسالة جواها كانت هتختفي معاها. هنا الرسالة بتفضل لحد ما تتقفل.
 *
 * **ومبتضيّعش رسالة:** رسايل ورا بعض بتتصف (اللي جاية بتظهر بعد ما اللي قبلها
 * تتقفل)، ومن غير Provider (اختبار، أو كومبوننت برّه الشجرة) بترجع للـAlert
 * الأصلي.
 *
 * **أندرويد بس:** التطبيق مفيهوش `ios` في app.config.js. لو اتضاف iOS، اتأكد
 * الأول إن Modal فوق Modal مفتوح (زي فشل الدفعة والمودال لسه مفتوح) بيظهر هناك —
 * iOS مبيضمنش ده، ورسالة فشل مختفية أوحش من رسالة شكلها مش بتاعنا.
 */

/**
 * `celebrate`: «لحظة حلوة واحدة بس» (بحث «فخم» اقتراح 10، اختيار اللوب 2026-11-07 — ممكن يترجع): علامة صح بتترسم فوق
 * العنوان + اهتزاز نجاح. **لدين اتقفل خالص بس** (`settledNow` من السيرفر) — مش مع كل عملية، عشان تفضل نادرة وليها معنى.
 */
export type NoticeOptions = { celebrate?: boolean };
export type Notice = { title: string; body: string; onDismiss?: () => void; celebrate?: boolean };
/** `onDismiss` اختياري: بيتنادى مرة واحدة لما الرسالة دي بالذات تتقفل ("تمام" أو رجوع) */
type Show = (title: string, body: string, onDismiss?: () => void, opts?: NoticeOptions) => void;

const NoticeContext = createContext<Show | null>(null);

/**
 * «استنى لحد ما القفل يتفتح» (قرار مؤمن 2026-11-07 على الترشيح): الـProvider برّه القفل عن قصد (رسالة «ما اتحفظش» متضيعش
 * لما التطبيق يتقفل — 2026-11-02)، بس كده رسالة بتوصل والتطبيق مقفول كانت **بتظهر فوق شاشة القفل** وفيها كلام عن الفلوس.
 * دلوقتي بتفضل في الطابور (مبتتشالش) وبتظهر أول ما القفل يتفتح. `RootNavigator` (جوه القفل) هو اللي بيقول مقفول ولا لأ.
 */
type Hold = { setHeld: (held: boolean) => void; clear: () => void };
const NoticeHoldContext = createContext<Hold | null>(null);

export function useHoldNotices(held: boolean) {
  const h = useContext(NoticeHoldContext);
  // قبل الرسم (layout effect): مع effect عادي الرسالة كانت بتبان فريم واحد فوق شاشة القفل وقت الرجوع للتطبيق (silent-failure-hunter)
  useLayoutEffect(() => { h?.setHeld(held); }, [h, held]);
  // الـgate اتشال ← ميفضلش ماسك الرسايل للأبد
  useEffect(() => () => { h?.setHeld(false); }, [h]);
}

/**
 * الحساب اتغيّر أو خرج ← الرسايل المستنية بتتشال من غير ما تتعرض. «نسيت الكود؟» بيعمل خروج ويفك القفل، فالرسالة
 * المستنية (فيها اسم السجل) كانت هتظهر على شاشة الدخول قدام اللي معرفش الكود — يعني غالبًا مش صاحب الموبايل (security-reviewer)
 */
export function useClearNoticesOnAccountChange(uid: string | null) {
  const h = useContext(NoticeHoldContext);
  const prev = useRef(uid);
  useLayoutEffect(() => {
    if (prev.current !== uid && prev.current !== null) h?.clear();
    prev.current = uid;
  }, [h, uid]);
}

const nativeAlert: Show = (title, body, onDismiss) =>
  onDismiss
    ? Alert.alert(title, body, [{ text: 'تمام', onPress: onDismiss }], { onDismiss })
    : Alert.alert(title, body);

/** `notice(عنوان، جملة)` — نفس توقيع `Alert.alert(عنوان، جملة)` بزرار واحد */
export function useNotice(): Show {
  const ctx = useContext(NoticeContext);
  return ctx ?? nativeAlert;
}

export function NoticeProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<Notice[]>([]);
  const [held, setHeld] = useState(false);
  const hold = useMemo<Hold>(() => ({ setHeld, clear: () => setQueue([]) }), []);
  const show = useCallback<Show>((title, body, onDismiss, opts) => {
    setQueue(q => [...q, { title, body, onDismiss, celebrate: !!opts?.celebrate }]);
  }, []);
  const current = queue[0] ?? null;
  // `onDismiss` بيتنادى برّه دالة setQueue (ممكن تتنادى مرتين في الـStrictMode)، ومرة بس:
  // دوستين في نفس الفريم بيشوفوا نفس الـrender، فالعلامة متزامنة (ref) مش من الطابور
  const closed = useRef(new WeakSet<Notice>());
  const dismiss = (shown: Notice) => {
    if (closed.current.has(shown)) return;
    closed.current.add(shown);
    setQueue(q => (q[0] === shown ? q.slice(1) : q));
    try { shown.onDismiss?.(); } catch (e) { console.warn('[notice] onDismiss threw', e instanceof Error ? e.name : 'unknown'); }
  };

  return (
    <NoticeContext.Provider value={show}>
    <NoticeHoldContext.Provider value={hold}>
      {children}
      {/* بيقفل الرسالة اللي اتعرضت بس: دوستين بسرعة على "تمام" وقت الاختفاء كانت
          هتقفل الجاية كمان من غير ما تتشاف — ودي ممكن تبقى "ما اتسجلش" (a11y-architect) */}
      <NoticeDialog notice={held ? null : current} onDismiss={dismiss} />
    </NoticeHoldContext.Provider>
    </NoticeContext.Provider>
  );
}

/** العنوان والجملة في جملة واحدة للقارئ — من غير "؟." ولا نقطة زيادة لو الجملة فاضية */
export function spoken({ title, body }: Notice): string {
  const t = title.trim();
  const b = body.trim();
  if (!b) return t;
  return /[.؟!؛:]$/.test(t) ? `${t} ${b}` : `${t}. ${b}`;
}

function NoticeDialog({ notice, onDismiss }: { notice: Notice | null; onDismiss: (shown: Notice) => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  // Dimensions مش useWindowDimensions: الرسالة قصيرة العمر، والهوك كان بيكسر
  // اختبار الـsplash اللي بيعمل mock لجزء من react-native
  const height = Dimensions.get('window').height;
  const dismiss = () => { if (notice) onDismiss(notice); };

  // قارئ الشاشة: الـModal شباك لوحده، فالـTalkBack بيدخله لوحده ويقرا أول عنصر.
  // العنوان والجملة عنصر واحد بـ`spoken` — مرة واحدة، من غير إعلان تاني فوقه
  // كان بيكرر العنوان ويقطع القراية (a11y-architect)
  return (
    <Modal visible={!!notice} transparent animationType="fade" onRequestClose={dismiss} statusBarTranslucent>
      <View style={styles.overlay}>
        {notice && (
          <View testID="notice_dialog" style={styles.card} accessibilityViewIsModal>
            {/* بتتسكرول: جملة طويلة بخط كبير (200%) كانت هتطلع برّه الشاشة */}
            {notice.celebrate && <DecorBoundary><Celebrate /></DecorBoundary>}
            <ScrollView style={{ maxHeight: height * 0.6 }} contentContainerStyle={styles.textBlock}>
              <View accessible accessibilityLabel={spoken(notice)}>
                <Text testID="notice_title" style={styles.title}>{notice.title}</Text>
                <Text testID="notice_body" style={styles.body}>{notice.body}</Text>
              </View>
            </ScrollView>
            <PressableScale testID="notice_ok" style={styles.okBtn} onPress={dismiss} accessibilityRole="button">
              <Text style={styles.okText}>تمام</Text>
            </PressableScale>
          </View>
        )}
      </View>
    </Modal>
  );
}

/**
 * العلامة بتكبر من 0.6 لـ1 وبتظهر في ~350ms (Animated بتاع RN على الـnative driver — مفيش اعتمادية جديدة على مسار
 * الرسايل). «قلّل الحركة» مفعّل ← بتظهر ثابتة من غير حركة. زينة: مخفية عن قارئ الشاشة (العنوان بيقول اللي حصل).
 */
/** زينة جوه رسالة فلوس: لو وقعت متترسمش — الرسالة و«تمام» لازم يفضلوا (مفيش ErrorBoundary تاني في التطبيق) */
class DecorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.warn('[notice] decoration failed', e instanceof Error ? e.name : 'unknown'); }
  render() { return this.state.failed ? null : this.props.children; }
}

function Celebrate() {
  const { colors } = useTheme();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    hapticSuccess();
    let alive = true;
    let anim: Animated.CompositeAnimation | undefined;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then(reduce => {
        if (!alive) return;
        if (reduce) { progress.setValue(1); return; }
        anim = Animated.timing(progress, { toValue: 1, duration: 350, easing: Easing.out(Easing.back(1.6)), useNativeDriver: true });
        anim.start();
      });
    return () => { alive = false; anim?.stop(); };
  }, [progress]);
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });
  return (
    <Animated.View testID="notice_celebrate" style={{ alignSelf: 'center', opacity: progress, transform: [{ scale }] }}
      accessible={false} importantForAccessibility="no-hide-descendants">
      <LineIcon name="checkmark-circle" size={56} color={colors.incomeText} />
    </Animated.View>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    overlay: { ...overlayCenteredStyle, paddingHorizontal: space.huge },
    card: {
      alignSelf: 'stretch', backgroundColor: c.nav, borderRadius: radius.xl, borderWidth: 1, borderColor: c.borderStrong,
      borderRightWidth: 4, borderRightColor: c.accent, padding: space.xxxl, gap: space.sm,
    },
    textBlock: { gap: space.md },
    title: { color: c.text, fontSize: typeScale.title, fontWeight: '700', textAlign: 'right' },
    body: { color: c.textSecondary, fontSize: typeScale.body, lineHeight: leading.body, textAlign: 'right' },
    okBtn: {
      marginTop: space.sm, backgroundColor: c.accent, borderRadius: radius.md, minHeight: MIN_TOUCH,
      alignItems: 'center', justifyContent: 'center',
    },
    okText: { color: c.onAccent, fontSize: typeScale.body, fontWeight: '700' },
  });
}
