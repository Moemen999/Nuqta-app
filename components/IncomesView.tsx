import { Money } from '@/components/Money';
import { useNotice } from '@/components/NoticeProvider';
import { useConfirm } from '@/components/ConfirmProvider';
import { INCOME_DELETE_ALERT, incomeRecordNotice, useData } from '@/context/DataContext';
import { usePrivacy } from '@/context/PrivacyContext';
import { useTheme, type ThemeColors } from '@/context/ThemeContext';
import { selectableOptions } from '@/lib/archiving';
import { defaultWalletId } from '@/lib/defaultWallet';
import { useWalletDefault } from '@/lib/useWalletDefault';
import { dateText } from '@/lib/dateText';
import { toMoneyAmount, todayStr, walletHistoryName } from '@/lib/finance';
import { plainAmount } from '@/lib/money';
import {
  WEEKDAY_NAMES, incomeDueDate, incomeHasRecords, incomeOpenPeriods, incomePeriodLabel, incomeRescheduleStart, incomeScheduleKeysChange, incomeScheduleLabel,
  incomeUpcomingPeriod, validateIncomeDraft, type IncomeFrequency, type IncomeMode, type RecurringIncome,
} from '@/lib/recurringIncome';
import { selectionA11y, selectionStyle } from '@/lib/selection';
import { CHARGE_MODE_LABEL } from '@/lib/autoCharge';
import { cardElevation, MIN_TOUCH, overlayStyle, sheetStyle, sheetTitleStyle, stickyFooterStyle, typeScale, radius, space, bigAmountInputStyle, leading, scrollEndPad } from '@/lib/tokens';
import { reportAtomicFailure } from '@/lib/atomicFailure';
import { BUSY_NOTICE, useBusy, useBusyKey } from '@/lib/useBusy';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Text, TextInput } from '@/components/AppText';
import CountedText from '@/components/CountedText';
import { NAME_MAX_LENGTH } from '@/lib/textLimits';
import { useFabScroll } from '@/context/FabScrollContext';
import { PressableScale } from '@/components/PressableScale';

/** نفس أسامي الاشتراكات والجمعية — مصدر واحد في `lib/autoCharge.ts` */
export const INCOME_MODE_LABEL: Record<IncomeMode, string> = CHARGE_MODE_LABEL;

/**
 * "دخل ثابت" — نفس شكل الاشتراكات بالظبط (كارت، اسم ومبلغ فوق، سطر المواعيد،
 * زراير تحت)، بس الفلوس داخلة مش خارجة.
 */
export default function IncomesView() {
  const fabScroll = useFabScroll();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { incomes, wallets, transactions, recordIncomePeriods, setIncomeStatus, deleteIncome } = useData();
  const notice = useNotice();
  const confirm = useConfirm();
  // دوسة على دخل تاني والأولى لسه بتلف كانت بتتسقط ساكت (الجولة الأخيرة 2026-11-18)
  const { busyKey, run } = useBusyKey(() => notice(BUSY_NOTICE.title, BUSY_NOTICE.body));
  const [editing, setEditing] = useState<RecurringIncome | 'new' | null>(null);
  const [showStopped, setShowStopped] = useState(false);
  const today = todayStr();

  const live = incomes.filter(i => i.status !== 'stopped');
  const stopped = incomes.filter(i => i.status === 'stopped');

  /**
   * "نزل": لو فيه فترة معادها جه ولسه ما اتأكدتش بياخدها هي (الأقدم)، غير
   * كده الجاية — يعني قبل المعاد بيسجل دلوقتي وبيقفلها. الرقم في التأكيد
   * حقيقي حتى لو المبالغ مخفية: ده تأكيد قبل كتابة.
   */
  function confirmArrived(inc: RecurringIncome) {
    const key = incomeOpenPeriods(inc, today)[0] ?? incomeUpcomingPeriod(inc, today);
    if (!key) return;
    const label = incomePeriodLabel(inc, key, today);
    const early = incomeDueDate(inc, key) > today;
    confirm(
      `"${inc.name}" نزل؟`,
      `هنسجل ${plainAmount(inc.amount)} ج.م في "${walletHistoryName(wallets, inc.walletId)}" عن ${label}.`
        + (early ? ` ولما ييجي معاده مش هنسألك عنه تاني.` : ''),
      [
        { text: 'رجوع', style: 'cancel' },
        {
          text: 'نزل',
          onPress: () => run(`rec_${inc.id}`, async () => {
            // التأكيد عرض المبلغ المعتاد ← `seenAmount`: لو اتغيّر من جهاز تاني الذرة بترفض (M3)
            const r = await recordIncomePeriods(inc.id, [{ key, amount: inc.amount }], { seenAmount: inc.amount });
            // "اتسجل" بس لو `recorded` فيه حاجة — غير كده السبب الحقيقي (M2)
            const m = incomeRecordNotice(r);
            if (m) notice(m.title, m.body);
            else AccessibilityInfo.announceForAccessibility(`اتسجل "${inc.name}" عن ${label}`);
          }),
        },
      ],
    );
  }

  function confirmStop(inc: RecurringIncome) {
    confirm(
      `هتوقّف "${inc.name}" خالص؟`,
      'مش هيتسجل ولا هيسألك عنه تاني. اللي اتسجل قبل كده بيفضل في الأرشيف ورصيدك زي ما هو.',
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'وقّفه', style: 'destructive',
          onPress: () => { setIncomeStatus(inc.id, 'stopped'); AccessibilityInfo.announceForAccessibility(`اتوقف "${inc.name}"`); },
        },
      ],
    );
  }

  /**
   * المسح للي عمره ما سجّل حاجة بس — اللي سجّل بيتوقف (تاريخه بيفضل). والذرة
   * بتتأكد تاني من السيرفر، فلو جهاز تاني سجّل في النص بيرجع `has-records`.
   */
  function confirmDelete(inc: RecurringIncome) {
    confirm(
      `تمسح "${inc.name}"؟`,
      'لسه ما اتسجلش منه أي حاجة، فرصيدك مش هيتلمس. هيتشال خالص ومش هنفكرك بيه تاني.',
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'امسحه',
          style: 'destructive',
          onPress: () => run(`del_${inc.id}`, async () => {
            const r = await deleteIncome(inc.id);
            if (r !== 'done') notice(INCOME_DELETE_ALERT[r].title, INCOME_DELETE_ALERT[r].body);
          }),
        },
      ],
    );
  }

  function deleteButton(inc: RecurringIncome) {
    const busy = busyKey === `del_${inc.id}`;
    return (
      <PressableScale
        testID={`income_delete_${inc.id}`}
        style={[styles.stopBtn, busy && styles.btnBusy]}
        onPress={() => confirmDelete(inc)}
        disabled={busyKey !== null}
        accessibilityRole="button"
        accessibilityLabel={busy ? `بنمسح "${inc.name}"` : `امسح "${inc.name}"`}
        accessibilityState={{ busy, disabled: busyKey !== null }}>
        {busy ? (
          <View style={styles.btnLoading}>
            <ActivityIndicator size="small" color={colors.danger} />
            <Text style={{ color: colors.dangerText, fontSize: typeScale.body }}>بنمسح</Text>
          </View>
        ) : (
          <Text style={{ color: colors.dangerText, fontSize: typeScale.body }}>امسحه</Text>
        )}
      </PressableScale>
    );
  }

  function nextLine(inc: RecurringIncome) {
    if (inc.status === 'paused') return 'واقف مؤقتًا — مش هيتسجل ولا هيسألك لحد ما ترجّعه';
    const open = incomeOpenPeriods(inc, today);
    if (open.length > 0) {
      return inc.mode === 'confirm'
        ? `مستني تأكيدك عن ${incomePeriodLabel(inc, open[0], today)}`
        : `لسه ما اتسجلش — هنجرب تاني أول ما تفتح التطبيق`;
    }
    const up = incomeUpcomingPeriod(inc, today);
    return up ? `الجاي: ${dateText(incomeDueDate(inc, up), today)}` : '';
  }

  return (
    <ScrollView style={styles.scrollArea} contentContainerStyle={styles.content} {...fabScroll.scrollProps}>
      <View style={styles.titleRow}>
        <Button testID="income_add_button" size="sm" label="+ دخل ثابت" accessibilityLabel="إضافة دخل ثابت" onPress={() => setEditing('new')} />
        <Text style={styles.title} accessibilityRole="header">الدخل الثابت</Text>
      </View>

      {live.length === 0 && (
        <Text style={styles.emptyState}>
          مفيش دخل ثابت لسه. ضيف مرتبك أو أي فلوس بتنزلك بمعاد، وهنفكرك بيه أو نسجله لوحده.
        </Text>
      )}

      {live.map(inc => {
        const recBusy = busyKey === `rec_${inc.id}`;
        const paused = inc.status === 'paused';
        return (
          <View key={inc.id} style={[styles.card, paused && styles.cardPaused]}>
            <View style={styles.cardHead}>
              <Text style={styles.name}>{inc.name}</Text>
              <Money value={inc.amount} sign="+" style={[styles.amount, { color: colors.incomeText }]} />
            </View>
            <Text style={styles.sub}>
              {walletHistoryName(wallets, inc.walletId)} · {incomeScheduleLabel(inc)} · {INCOME_MODE_LABEL[inc.mode]}
            </Text>
            <Text style={styles.due}>{nextLine(inc)}</Text>
            <View style={styles.actionsRow}>
              {!paused && (
                <PressableScale
                  testID={`income_arrived_${inc.id}`}
                  style={[styles.payBtn, recBusy && styles.btnBusy]}
                  onPress={() => confirmArrived(inc)}
                  disabled={busyKey !== null}
                  accessibilityRole="button"
                  accessibilityLabel={`"${inc.name}" نزل`}
                  accessibilityState={{ busy: recBusy, disabled: busyKey !== null }}>
                  {recBusy ? (
                    <View style={styles.btnLoading}>
                      <ActivityIndicator size="small" color={colors.onAccent} />
                      <Text style={styles.payText}>بنسجّل</Text>
                    </View>
                  ) : (
                    <Text style={styles.payText}>نزل</Text>
                  )}
                </PressableScale>
              )}
              <PressableScale style={styles.editBtn} onPress={() => setEditing(inc)} accessibilityRole="button"
                accessibilityLabel={`تعديل "${inc.name}"`}>
                <Text style={styles.editText}>تعديل</Text>
              </PressableScale>
              <PressableScale
                style={styles.editBtn}
                onPress={() => {
                  setIncomeStatus(inc.id, paused ? 'active' : 'paused');
                  AccessibilityInfo.announceForAccessibility(paused ? `رجع "${inc.name}"` : `"${inc.name}" واقف مؤقتًا`);
                }}
                accessibilityRole="button"
                accessibilityLabel={paused ? `رجّع "${inc.name}"` : `وقّف "${inc.name}" مؤقتًا`}>
                <Text style={styles.editText}>{paused ? 'رجّعه' : 'وقّفه مؤقتًا'}</Text>
              </PressableScale>
              {/* اللي عمره ما سجّل: المسح مكان "وقّفه" — التوقيف كان هيسيب كارت مالوش لازمة */}
              {incomeHasRecords(inc, transactions) ? (
                <PressableScale testID={`income_stop_${inc.id}`} style={styles.stopBtn} onPress={() => confirmStop(inc)} accessibilityRole="button"
                  accessibilityLabel={`وقّف "${inc.name}"`}>
                  <Text style={{ color: colors.dangerText, fontSize: typeScale.body }}>وقّفه</Text>
                </PressableScale>
              ) : deleteButton(inc)}
            </View>
          </View>
        );
      })}

      {stopped.length > 0 && (
        <PressableScale style={styles.stoppedToggle} onPress={() => setShowStopped(s => !s)} accessibilityRole="button"
          accessibilityLabel={showStopped ? 'اخفِ المتوقف' : `المتوقف، ${stopped.length}`} accessibilityState={{ expanded: showStopped }}>
          {showStopped
            ? <Text style={styles.stoppedToggleText}>اخفِ المتوقف</Text>
            : <CountedText title="المتوقف" count={stopped.length} style={styles.stoppedToggleText} />}
        </PressableScale>
      )}
      {showStopped && stopped.map(inc => (
        <View key={inc.id} style={[styles.card, styles.cardPaused]}>
          <View style={styles.cardHead}>
            <Text style={styles.name}>{inc.name}</Text>
            <Money value={inc.amount} sign="+" style={styles.amount} />
          </View>
          <View style={styles.actionsRow}>
            <PressableScale style={styles.editBtn} onPress={() => {
              setIncomeStatus(inc.id, 'active');
              AccessibilityInfo.announceForAccessibility(`رجع "${inc.name}" من النهاردة`);
            }} accessibilityRole="button" accessibilityLabel={`رجّع "${inc.name}" من النهاردة`}>
              <Text style={styles.editText}>رجّعه من النهاردة</Text>
            </PressableScale>
            {!incomeHasRecords(inc, transactions) && deleteButton(inc)}
          </View>
        </View>
      ))}

      {editing && (
        <IncomeSetupModal income={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </ScrollView>
  );
}

const STEPS = ['الاسم والمبلغ', 'بينزل فين وامتى', 'تسجّله إزاي'];

/**
 * الإعداد في ٣ خطوات: كل خطوة سؤال واحد، والتحقق بيحصل قبل ما تعدّي — مش
 * آخر الفورم. نفس المودال للتعديل (متعبّي).
 */
function IncomeSetupModal({ income, onClose }: { income: RecurringIncome | null; onClose: () => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { wallets, transactions, addIncome, updateIncome } = useData();
  const { amountsHidden } = usePrivacy();
  // ref متزامن: ضغطتين في نفس الفريم قبل الـre-render (`useBusy`)، و`saved` بيمنع أي دوسة بعد النجاح وقبل ما المودال يتشال
  const { busy: saving, run: runSave } = useBusy();
  const saved = useRef(false);

  const [step, setStep] = useState(0);
  const [name, setName] = useState(income?.name ?? '');
  // التعديل وهو مخبّي: الخانة فاضية بقناع، والفاضي معناه "زي ما هو"
  const [amount, setAmount] = useState(income && !amountsHidden ? String(income.amount) : '');
  // إضافة: آخر محفظة اتستخدمت، بتتبع البيانات لحد أول إدخال وبعدها بتتثبّت (ب4). تعديل: محفظة الدخل نفسه،
  // من غير أي أثر للافتراضي. مفيش محفظة شغّالة ← '' زي الأول، والخطوة بترفض (`validateIncomeDraft`)
  const { walletId: pickedWallet, pickWallet, freeze } = useWalletDefault(
    useMemo(() => defaultWalletId({ wallets, transactions, nowMs: Date.now() }), [wallets, transactions]),
    !income,
    income?.walletId,
  );
  const walletId = pickedWallet ?? '';
  const [frequency, setFrequency] = useState<IncomeFrequency>(income?.frequency ?? 'monthly');
  const [day, setDay] = useState(String(income?.dayOfMonth ?? 1));
  const [weekday, setWeekday] = useState(income?.weekday ?? 4);
  const [mode, setMode] = useState<IncomeMode>(income?.mode ?? 'confirm');
  const [error, setError] = useState('');

  // `accessibilityLiveRegion` أندرويد بس — VoiceOver كان هيسكت عن الغلط وعن
  // تغيير الخطوة (المحتوى كله بيتغيّر بعد "التالي" من غير ما حد يقول)
  // مكانيزم إعلان واحد: أندرويد بالـliveRegion على نص الغلط، وiOS بالإعلان — من غير ما الاتنين يقروه مرتين
  useEffect(() => {
    if (error && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(error);
  }, [error]);
  useEffect(() => {
    if (step > 0) AccessibilityInfo.announceForAccessibility(`الخطوة ${step + 1} من 3: ${STEPS[step]}`);
  }, [step]);

  const amt = amount.trim() === '' && income ? income.amount : Number(amount.replace(/,/g, ''));
  const scheduleChanges = !!income
    && incomeScheduleKeysChange(income, { frequency, weekday: frequency === 'weekly' ? weekday : undefined });
  const pendingOnScheduleChange = scheduleChanges ? incomeOpenPeriods(income!, todayStr())[0] ?? null : null;
  const draft = {
    name, amount: amt, walletId, frequency,
    ...(frequency === 'monthly' ? { dayOfMonth: Number(day) } : { weekday }),
  };

  /**
   * بيتحقق من الخطوة دي بس — غلط في خطوة جاية مش ذنب المستخدم دلوقتي. الخطوة
   * الأولى بتتفحص بحقول الخطوة التانية متعبّية بقيم سليمة، فالغلط الوحيد اللي
   * ممكن يرجع هو بتاعها.
   */
  function stepError(s: number) {
    if (s === 0) return validateIncomeDraft({ name, amount: amt, walletId: 'x', frequency: 'monthly', dayOfMonth: 1 });
    // جدول جديد والفترات اللي معادها جه لسه ما اتأكدتش: مفاتيحها مش هتبقى
    // موجودة في الجدول الجديد، فكانت هتختفي من غير ما حد يقول (money-reviewer)
    if (income && pendingOnScheduleChange) {
      const period = incomePeriodLabel(income, pendingOnScheduleChange, todayStr());
      return income.mode === 'auto'
        ? `"${income.name}" عن ${period} لسه ما اتسجلش. دوس "نزل" عليه في الصفحة دي أو استنى لما يتسجل، وبعدين غيّر المعاد.`
        : `"${income.name}" عن ${period} لسه ما اتأكدش. أكّده أو قول "ما نزلش" من "مستنيين ردك" في الرئيسية الأول، وبعدين غيّر المعاد.`;
    }
    return validateIncomeDraft(draft);
  }

  /** رجوع خطوة (أو إلغاء من الأولى) — نفس الزرار وزرار الرجوع بتاع أندرويد */
  function goBack() {
    freeze();
    setError('');
    if (step === 0) onClose(); else setStep(step - 1);
  }

  function next() {
    if (saved.current) return;
    freeze();
    const e = stepError(step);
    if (e) { setError(e); return; }
    setError('');
    if (step < 2) { setStep(step + 1); return; }
    const full = validateIncomeDraft(draft);
    if (full) { setError(full); return; }
    const payload = {
      // M4: المبلغ اللي بيتخزّن مقرّب للقرش (`validateIncomeDraft` اتأكد إنه مش null)
      ...draft, amount: toMoneyAmount(draft.amount)!, name: name.trim(), mode,
      // التغيير بين شهري وأسبوعي بيشيل الحقل التاني بدل ما يفضل معلّق
      dayOfMonth: frequency === 'monthly' ? Number(day) : undefined,
      weekday: frequency === 'weekly' ? weekday : undefined,
    };
    // الحارس بس حوالين الكتابة (من غير await على السيرفر — `addIncome` بتعدّي على `track`)
    // بعد حفظ ناجح الـbusy بيفضل true لحد ما المودال يتشال (`keepOnSuccess`) — NUQTA-3
    void runSave(async () => {
      if (saved.current) return;
      try {
        // الدالتين بترجعوا بعد الكتابة المحلية (`track`/`addDocNoWait`) مش بعد تأكيد السيرفر — قاعدة 7
        if (income) await updateIncome(income.id, payload);
        else await addIncome(payload);
      } catch (e) {
        console.warn('[income] حفظ الدخل الثابت فشل');
        reportAtomicFailure('حفظ الدخل الثابت', e);
        // رمية متزامنة (تجهيز البيانات): المودال يفضل مفتوح والرسالة تبان
        setError('حصل خطأ، جرب تاني');
        return;
      }
      // بعد النجاح الحارس مبيتفكش: المودال بيتشال والدوسة التانية مفروض متكتبش حاجة
      saved.current = true;
      onClose();
    }, () => saved.current);
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={goBack}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.overlay}>
          <View style={styles.sheet} accessibilityViewIsModal>
            <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.sheetTitle} accessibilityRole="header">{income ? 'تعديل الدخل الثابت' : 'دخل ثابت جديد'}</Text>
              <View style={styles.stepsRow} accessible accessibilityLabel={`الخطوة ${step + 1} من 3: ${STEPS[step]}`}>
                {STEPS.map((s, i) => (
                  <View key={s} style={[styles.stepDot, i <= step && { backgroundColor: colors.accent }]} />
                ))}
              </View>
              <Text style={styles.stepTitle} accessibilityRole="header">{STEPS[step]}</Text>

              {step === 0 && (
                <>
                  <Text style={styles.label}>اسمه</Text>
                  <TextInput maxLength={NAME_MAX_LENGTH} testID="income_name" accessibilityLabel="اسم الدخل" style={styles.input} value={name} onChangeText={v => { freeze(); setName(v); }}
                    placeholder="المرتب" placeholderTextColor={colors.textMuted} textAlign="right" autoFocus={!income} />
                  <Text style={styles.label}>المبلغ المعتاد</Text>
                  <TextInput testID="income_amount" accessibilityLabel="المبلغ المعتاد"
                    accessibilityHint={income && amountsHidden ? 'المبلغ مخفي — سيبه فاضي عشان يفضل زي ما هو' : undefined} style={styles.bigInput} value={amount} onChangeText={v => { freeze(); setAmount(v); }}
                    keyboardType="numeric" textAlign="right" placeholderTextColor={colors.textMuted}
                    placeholder={income && amountsHidden ? '•••• (زي ما هو)' : '0'} />
                  <Text style={styles.hint}>لو مرة نزل فيها مبلغ مختلف، بتكتبه وقتها للمرة دي بس والمبلغ ده يفضل زي ما هو.</Text>
                </>
              )}

              {step === 1 && (
                <>
                  <Text style={styles.label}>بينزل في محفظة</Text>
                  <View style={styles.chipRow}>
                    {selectableOptions(wallets, walletId).map(w => (
                      <PressableScale key={w.id} onPress={() => pickWallet(w.id)}
                        {...selectionA11y(walletId === w.id, 'radio')}
                        style={[styles.chip, selectionStyle(colors, walletId === w.id)]}>
                        <Text style={{ color: colors.text, fontSize: typeScale.body }}>{walletHistoryName(wallets, w.id)}</Text>
                      </PressableScale>
                    ))}
                  </View>
                  <Text style={styles.label}>كل قد إيه</Text>
                  <View style={styles.row}>
                    {(['monthly', 'weekly'] as const).map(f => (
                      <PressableScale key={f} onPress={() => { freeze(); setFrequency(f); }}
                        {...selectionA11y(frequency === f, 'radio')}
                        style={[styles.typeBtn, selectionStyle(colors, frequency === f)]}>
                        <Text style={{ color: colors.text, fontSize: typeScale.body }}>{f === 'monthly' ? 'كل شهر' : 'كل أسبوع'}</Text>
                      </PressableScale>
                    ))}
                  </View>
                  {income && scheduleChanges && !pendingOnScheduleChange && (
                    <Text style={styles.hint}>
                      الجدول الجديد هيبدأ من {dateText(incomeRescheduleStart(income, todayStr()), todayStr())} — اللي اتسجل قبل كده مش هيتكرر.
                    </Text>
                  )}
                  {frequency === 'monthly' ? (
                    <>
                      <Text style={styles.label}>يوم كام في الشهر؟</Text>
                      <TextInput testID="income_day" accessibilityLabel="يوم الشهر" accessibilityHint="من 1 لـ 31" style={styles.input} value={day} onChangeText={v => { freeze(); setDay(v); }}
                        keyboardType="number-pad" textAlign="right" maxLength={2} />
                      {Number(day) >= 29 && Number(day) <= 31 && (
                        <Text style={styles.hint}>الشهور اللي أقصر بتاخد آخر يوم فيها.</Text>
                      )}
                    </>
                  ) : (
                    <>
                      <Text style={styles.label}>أنهي يوم؟</Text>
                      <View style={styles.chipRow}>
                        {WEEKDAY_NAMES.map((n, i) => (
                          <PressableScale key={n} onPress={() => { freeze(); setWeekday(i); }}
                            {...selectionA11y(weekday === i, 'radio')}
                            style={[styles.chip, selectionStyle(colors, weekday === i)]}>
                            <Text style={{ color: colors.text, fontSize: typeScale.body }}>{n}</Text>
                          </PressableScale>
                        ))}
                      </View>
                    </>
                  )}
                </>
              )}

              {step === 2 && (
                <>
                  {(['confirm', 'auto'] as const).map(m => (
                    <PressableScale key={m} testID={`income_mode_${m}`} onPress={() => { freeze(); setMode(m); }}
                      {...selectionA11y(mode === m, 'radio')}
                      style={[styles.modeCard, selectionStyle(colors, mode === m)]}>
                      <Text style={styles.modeTitle}>{INCOME_MODE_LABEL[m]}{m === 'confirm' ? ' (مقترح)' : ''}</Text>
                      <Text style={styles.modeBody}>
                        {m === 'confirm'
                          ? 'يوم المعاد هيجيلك إشعار (لو الإشعارات شغّالة)، وفي الرئيسية سطر "مستنيين ردك" بيفتحلك كارت "نزل؟" — تأكد أو تعدّل المبلغ.'
                          : 'أول ما تفتح التطبيق بعد المعاد هيتسجل، وهيجيلك إشعار إنه اتسجل عشان لو الرقم مختلف تعدّله.'}
                      </Text>
                    </PressableScale>
                  ))}
                  <Text style={styles.summary}>
                    {`"${name.trim()}"`} · {incomeScheduleLabel(draft)} · {walletHistoryName(wallets, walletId)}
                  </Text>
                </>
              )}

            </ScrollView>

            {/* برّه الـScrollView: فوق الفوتر وظاهر دايمًا من غير تمرير */}
            {!!error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}

            <View style={styles.footer}>
              <Button variant="secondary" testID="income_setup_back" label={step === 0 ? 'إلغاء' : 'رجوع'} style={styles.cancelBtn}
                onPress={goBack} />
              <Button testID="income_setup_next" label={step < 2 ? 'التالي' : 'حفظ'} style={styles.saveBtn} onPress={next} busy={saving} />
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    scrollArea: { flex: 1 },
    content: { padding: space.xxl, paddingBottom: scrollEndPad },
    titleRow: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.xxl },
    title: { color: c.text, fontSize: typeScale.title, fontWeight: '700' },
    emptyState: { color: c.textSecondary, fontSize: typeScale.body, textAlign: 'center', paddingVertical: space.xxxl, lineHeight: leading.body },
    card: { backgroundColor: c.surface, borderRadius: radius.lg, padding: space.xl, marginBottom: space.md, ...cardElevation(c) },
    cardPaused: { backgroundColor: c.surface2, borderWidth: 1, borderColor: c.borderStrong },
    cardHead: { flexDirection: 'row-reverse', justifyContent: 'space-between' },
    name: { color: c.text, fontSize: typeScale.body, fontWeight: '700' },
    amount: { color: c.text, fontSize: typeScale.body, fontWeight: '700' },
    sub: { color: c.textSecondary, fontSize: typeScale.caption, textAlign: 'right', marginTop: space.xxs },
    due: { color: c.textSecondary, fontSize: typeScale.caption, textAlign: 'right', marginTop: space.xs, fontWeight: '600' },
    actionsRow: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: space.sm, marginTop: space.md },
    payBtn: { backgroundColor: c.accent, borderRadius: radius.sm, paddingHorizontal: space.xxl, minHeight: MIN_TOUCH, justifyContent: 'center' },
    payText: { color: c.onAccent, fontWeight: '700', fontSize: typeScale.body },
    btnLoading: { flexDirection: 'row-reverse', alignItems: 'center', gap: space.xs },
    editBtn: { borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.sm, paddingHorizontal: space.xl, minHeight: MIN_TOUCH, justifyContent: 'center' },
    editText: { color: c.text, fontSize: typeScale.body },
    stopBtn: { borderWidth: 1, borderColor: c.dangerBorder, borderRadius: radius.sm, paddingHorizontal: space.xl, minHeight: MIN_TOUCH, justifyContent: 'center' },
    btnBusy: { opacity: 0.6 },
    stoppedToggle: { alignSelf: 'center', paddingVertical: space.md, paddingHorizontal: space.xxl, minHeight: MIN_TOUCH, justifyContent: 'center' },
    stoppedToggleText: { color: c.textSecondary, fontSize: typeScale.body },
    overlay: overlayStyle,
    sheet: { ...sheetStyle(c, { maxHeight: '90%' }), padding: 0, overflow: 'hidden' },
    sheetScroll: { flexShrink: 1 },
    sheetContent: { padding: space.xxxl },
    sheetTitle: sheetTitleStyle(c, 10),
    stepsRow: { flexDirection: 'row-reverse', gap: space.xs, justifyContent: 'center', marginBottom: space.sm },
    stepDot: { width: 28, height: 4, borderRadius: radius.track, backgroundColor: c.borderStrong },
    stepTitle: { color: c.text, fontSize: typeScale.body, fontWeight: '700', textAlign: 'right', marginTop: space.xxs },
    label: { color: c.textSecondary, fontSize: typeScale.caption, textAlign: 'right', marginTop: space.xl, marginBottom: space.xs },
    hint: { color: c.textMuted, fontSize: typeScale.caption, textAlign: 'right', marginTop: space.xs, lineHeight: leading.caption },
    input: { backgroundColor: c.surface2, borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, color: c.text, fontSize: typeScale.body, paddingHorizontal: space.xl, paddingVertical: space.md },
    bigInput: { ...bigAmountInputStyle(c), fontVariant: ['tabular-nums'] },
    chipRow: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: space.sm },
    chip: { borderWidth: 1.5, borderRadius: radius.md, paddingHorizontal: space.lg, justifyContent: 'center', minHeight: MIN_TOUCH },
    row: { flexDirection: 'row-reverse', gap: space.sm },
    typeBtn: { flex: 1, borderWidth: 1.5, borderRadius: radius.md, alignItems: 'center', minHeight: MIN_TOUCH, justifyContent: 'center' },
    modeCard: { borderWidth: 1.5, borderRadius: radius.lg, padding: space.xl, marginTop: space.lg },
    modeTitle: { color: c.text, fontSize: typeScale.body, fontWeight: '700', textAlign: 'right' },
    modeBody: { color: c.textSecondary, fontSize: typeScale.caption, textAlign: 'right', marginTop: space.xxs, lineHeight: leading.caption },
    summary: { color: c.textMuted, fontSize: typeScale.caption, textAlign: 'center', marginTop: space.xxl },
    error: { color: c.dangerText, fontSize: typeScale.body, textAlign: 'center', paddingHorizontal: space.xxxl, paddingVertical: space.md, backgroundColor: c.nav },
    footer: stickyFooterStyle(c, c.nav),
    cancelBtn: { flex: 1 },
    saveBtn: { flex: 2 },
  });
}
