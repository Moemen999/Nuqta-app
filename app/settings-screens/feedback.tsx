import BackButton from '@/components/BackButton';
import { useData } from '@/context/DataContext';
import { useTheme, type ThemeColors } from '@/context/ThemeContext';
import {
  FEEDBACK_FAILED, FEEDBACK_MAX_LENGTH, FEEDBACK_PENDING, FEEDBACK_PRIVACY_NOTE, FEEDBACK_SENT,
  FEEDBACK_TYPES, FEEDBACK_TYPE_LABEL, feedbackRemaining, feedbackRemainingLabel,
  feedbackTextValid, type FeedbackType,
} from '@/lib/feedback';
import { selectionA11y, selectionStyle } from '@/lib/selection';
import { MIN_TOUCH, stickyFooterStyle, typeScale, space, radius, leading } from '@/lib/tokens';
import { useBusy } from '@/lib/useBusy';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/components/AppText';
import { ScreenTitle } from '@/components/ScreenTitle';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale } from '@/components/PressableScale';

/**
 * "شاركنا رأيك".
 *
 * حاجتين مقصودين هنا:
 *
 * 1. **مبنقولش "اتبعت" غير لما يبقى اتبعت فعلاً.** القراية من مجموعة
 *    `feedback` ممنوعة من العميل (القواعد)، فمش هنعرف حال المستند من
 *    `onSnapshot` زي أي حاجة تانية — الطريق الوحيد هو وعد الكتابة، وهو
 *    مبيتحلش خالص وإحنا أوفلاين. فلو مفيش نت بنقول "هيتبعت أول ما النت
 *    يرجع"، وده الصح: الرأي في الطابور بجد.
 *
 * 2. **الضغط مرتين بيبعت مستند واحد.** `useBusy` بيقفل الزرار من أول
 *    ضغطة لحد ما الإجابة توصل.
 */
export default function FeedbackScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors, insets.bottom), [colors, insets.bottom]);
  const { submitFeedback } = useData();
  const { busy, run } = useBusy();

  const [type, setType] = useState<FeedbackType | null>(null);
  const [text, setText] = useState('');
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null);

  const remaining = feedbackRemaining(text);
  const canSend = !!type && feedbackTextValid(text) && !busy;

  function handleSend() {
    if (!canSend || !type) return;
    setResult(null);
    run(async () => {
      const outcome = await submitFeedback(type, text);
      if (outcome === 'failed') { setResult({ text: FEEDBACK_FAILED, ok: false }); return; }
      setResult({ text: outcome === 'sent' ? FEEDBACK_SENT : FEEDBACK_PENDING, ok: true });
      setText('');
      setType(null);
    });
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space.xxl }]}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <View style={styles.headerRow}>
          <BackButton />
          <ScreenTitle>شاركنا رأيك</ScreenTitle>
        </View>

        <Text style={styles.label}>الرأي ده عن إيه؟</Text>
        <View style={styles.chipRow}>
          {FEEDBACK_TYPES.map(t => (
            <PressableScale {...selectionA11y(type === t, 'radio')}
              key={t}
              testID={`feedback_type_${t}`}
              onPress={() => setType(t)}
              style={[styles.chip, selectionStyle(colors, type === t)]}>
              <Text style={{ color: colors.text, fontSize: typeScale.body }}>{FEEDBACK_TYPE_LABEL[t]}</Text>
            </PressableScale>
          ))}
        </View>

        <Text style={styles.label}>اكتب اللي في بالك</Text>
        <TextInput
          testID="feedback_text_input"
          style={styles.textArea}
          value={text}
          onChangeText={v => setText(v.slice(0, FEEDBACK_MAX_LENGTH))}
          multiline
          textAlignVertical="top"
          maxLength={FEEDBACK_MAX_LENGTH}
          placeholder="اكتب هنا..."
          placeholderTextColor={colors.textSecondary}
          textAlign="right"
        />
        <Text style={[styles.counter, remaining === 0 && { color: colors.dangerText }]}>
          {feedbackRemainingLabel(text)}
        </Text>

        <Text style={styles.note}>{FEEDBACK_PRIVACY_NOTE}</Text>

        {!!result && (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite"
            style={[styles.result, !result.ok && { color: colors.dangerText }]}>{result.text}</Text>
        )}
      </ScrollView>

      <View style={styles.footer}>
        <PressableScale accessibilityRole="button" style={styles.cancelBtn} onPress={() => router.back()} disabled={busy}>
          <Text style={{ color: colors.textSecondary }}>إلغاء</Text>
        </PressableScale>
        <PressableScale accessibilityRole="button"
          testID="feedback_send_button"
          style={[styles.sendBtn, !canSend && styles.btnBusy]}
          disabled={!canSend}
          onPress={handleSend}>
          <Text style={{ color: colors.onAccent, fontWeight: '700' }}>{busy ? '...' : 'ابعت'}</Text>
        </PressableScale>
      </View>
    </KeyboardAvoidingView>
  );
}

function makeStyles(c: ThemeColors, bottomInset: number) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.bg },
    content: { padding: space.xxl, paddingBottom: space.huge },
    headerRow: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.xl },
    label: { color: c.textSecondary, fontSize: typeScale.caption, textAlign: 'right', marginTop: space.xl, marginBottom: space.sm },
    chipRow: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: space.sm },
    chip: { borderWidth: 1.5, borderRadius: radius.md, paddingHorizontal: space.xl, paddingVertical: space.sm, minHeight: MIN_TOUCH, justifyContent: 'center' },
    textArea: { backgroundColor: c.surface2, borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, color: c.text, fontSize: typeScale.body, paddingHorizontal: space.xl, paddingVertical: space.lg, minHeight: 150 },
    counter: { color: c.textMuted, fontSize: typeScale.caption, textAlign: 'left', marginTop: space.xs },
    note: { color: c.textMuted, fontSize: typeScale.caption, textAlign: 'right', marginTop: space.xxl, lineHeight: leading.caption },
    result: { color: c.incomeText, fontSize: typeScale.body, textAlign: 'right', marginTop: space.xxl, fontWeight: '700' },
    footer: stickyFooterStyle(c, c.nav, bottomInset),
    cancelBtn: { flex: 1, borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, alignItems: 'center', paddingVertical: space.lg },
    sendBtn: { flex: 2, backgroundColor: c.accent, borderRadius: radius.md, alignItems: 'center', paddingVertical: space.lg },
    btnBusy: { opacity: 0.5 },
  });
}
