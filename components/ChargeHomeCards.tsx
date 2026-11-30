import { Button } from '@/components/Button';
import DismissButton from '@/components/DismissButton';
import { Money } from '@/components/Money';
import { useNotice } from '@/components/NoticeProvider';
import { useConfirm } from '@/components/ConfirmProvider';
import {
  CHARGE_BAD_INSTALLMENT_ALERT, CHARGE_MISSING_ALERT, CHARGE_UNCERTAIN_ALERT, CHARGE_UNCERTAIN_ALERT_PAYOUT, GAMIYA_PAYOUT_AMOUNT_CHANGED_ALERT,
  PAY_OUTCOME_ALERT, PAY_OUTCOME_ALERT_GAMIYA, PAY_OUTCOME_ALERT_GAMIYA_PAYOUT, PERIOD_CHANGED_ALERT, useData,
  type ChargeEntry, type ChargeKind, type Gamiya, type Subscription,
} from '@/context/DataContext';
import {
  PAYOUT_INSTALLMENT_SAVE_DISABLED_HINT, PAYOUT_INSTALLMENT_UNREADABLE_LINE, PayoutInstallmentError, PayoutInstallmentField, parseInstallment,
} from '@/components/PayoutInstallmentField';
import { storableAmount } from '@/lib/linkedEdit';
import { usePrivacy } from '@/context/PrivacyContext';
import { useTheme, type ThemeColors } from '@/context/ThemeContext';
import { chargeDateLabel, gamiyaOpenCharges, subscriptionOpenCharges, type OpenCharge } from '@/lib/autoCharge';
import { todayStr, walletHistoryName } from '@/lib/finance';
import { MONEY_MASK, moneyText, speakable } from '@/lib/money';
import { incomeDiffNote, morePeriodsPhrase } from '@/lib/recurringIncome';
import { cardElevation, overlayStyle, sheetStyle, sheetTitleStyle, stickyFooterStyle, typeScale, radius, space, bigAmountInputStyle, leading } from '@/lib/tokens';
import { CardTransition } from '@/components/CardTransition';
import { BUSY_NOTICE, useBusyKey } from '@/lib/useBusy';
import { useChargeAutoRecord } from '@/lib/useChargeAutoRecord';
import { useLockAwareAnnounce } from '@/lib/useLockAwareAnnounce';
import { useLockShown } from '@/context/LockShownContext';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  KeyboardAvoidingView, Modal, Platform, ScrollView,
  StyleSheet, View,
} from 'react-native';
import { Text, TextInput } from '@/components/AppText';
import { LineIcon } from '@/components/LineIcon';

/**
 * كروت "اتخصم؟" — الاشتراكات وأقساط الجمعية اللي "بتأكيد" (الافتراضي) ومعادها
 * جه، + أي فترة رجعت تسأل بعد ما عمليتها اتمسحت، + شهر استلام الجمعية (بيسأل
 * دايمًا). نفس شكل كارت الدخل الثابت "نزل؟". الكروت في شيت "مستنيين ردك"
 * (`PendingSheet`) من 2026-09-29، ورسايل التلقائي في الرئيسية نفسها.
 */

export type PendingCharge = {
  kind: ChargeKind;
  id: string;
  name: string;
  walletId: string;
  charges: OpenCharge[];
  /** شهر الاستلام: فلوس داخلة مش خصم */
  payout: boolean;
  /** شهر الاستلام: قسطك في الشهر ده — بيتسجل مصروف مع الاستلام (اختيار أ، 2026-11-18)، فالكارت بيقوله */
  installment?: number;
  labelOf: (key: string) => string;
};

/** سطر الكارت (وشيت "المبلغ مختلف") تحت مبلغ الاستلام */
export const PAYOUT_INSTALLMENT_LINE = 'ومعاه هيتسجل قسطك في الشهر ده من نفس المحفظة:';

/**
 * قسطك في شهر الاستلام زي ما هيتسجل: رقم، أو `null` لو المتخزّن مش مقروء (المستخدم بيكتبه — الجولة 1 على 3a72d99)،
 * أو `undefined` لو ده مش كارت استلام
 */
function payoutInstallment(p: PendingCharge): number | null | undefined {
  if (!p.payout) return undefined;
  return typeof p.installment === 'number' ? storableAmount(p.installment) : null;
}

// "لسه" في الجمعية: الكارت بيستخبّى النهاردة بس (القسط لسه عليك — مش بيتقفل).
// في الذاكرة بس عن قصد: فتحة التطبيق الجاية بكرة بترجّعه
const snoozed = new Set<string>();
const listeners = new Set<() => void>();
let snoozeVersion = 0;
function snooze(key: string) {
  snoozed.add(key);
  snoozeVersion += 1;
  listeners.forEach(l => l());
}
function useSnoozeVersion() {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    () => snoozeVersion,
  );
}

function pendingFromSubscription(s: Subscription, today: string): PendingCharge | null {
  const charges = subscriptionOpenCharges(s, today).filter(c => !(s.chargeMode === 'auto' && c.autoOk));
  if (charges.length === 0) return null;
  return {
    kind: 'subscription', id: s.id, name: s.name, walletId: s.walletId, charges, payout: false,
    labelOf: key => chargeDateLabel(key, today),
  };
}

/** الأقساط والاستلام منفصلين: الاستلام فلوس داخلة وكارته بيقول كده */
function pendingFromGamiya(g: Gamiya, today: string): PendingCharge[] {
  const open = gamiyaOpenCharges(g, today).filter(c => !(g.chargeMode === 'auto' && c.autoOk));
  const monthOf = (key: string) => g.months.find(m => m.id === key);
  const base = { kind: 'gamiya' as const, id: g.id, name: g.name, walletId: g.walletId, labelOf: (key: string) => `شهر ${monthOf(key)?.monthIndex ?? ''}` };
  const installments = open.filter(c => !monthOf(c.key)?.isPayoutMonth);
  const payouts = open.filter(c => monthOf(c.key)?.isPayoutMonth);
  return [
    ...(installments.length ? [{ ...base, charges: installments, payout: false }] : []),
    ...(payouts.length ? [{ ...base, charges: payouts, payout: true, installment: g.monthlyAmount }] : []),
  ];
}

/** الكارت اتدَس على فترة اتقفلت "ما اتخصمش" من جهاز تاني — مش "اتسجلت قبل كده" (مفيش خصم اتسجل) */
export const CHARGE_SKIPPED_ELSEWHERE_ALERT = {
  title: 'اتقفلت على إنها ما اتخصمتش',
  body: 'المرة دي اتقفلت قبل كده على إنها ما اتخصمتش (يمكن من جهاز تاني)، فما سجلناش خصم. لو اتخصم فعلاً، سجّله مصروف عادي من "+".',
};
/** "ما اتخصمش" على فترة اتسجل عليها خصم فعلاً — ممنوع "مش هنسجل خصم" والخصم موجود */
export const SKIP_ALREADY_RECORDED_ALERT = {
  title: 'اتسجل عليها خصم خلاص',
  body: 'المرة دي اتسجل عليها خصم قبل كده (يمكن من جهاز تاني)، فما غيّرناش حاجة. لو ما اتخصمش فعلاً، امسح العملية من الأرشيف.',
};
export const SKIP_STOPPED_ALERT = {
  title: 'الاشتراك ده اتوقف',
  body: 'اتوقف من جهاز تاني، فما غيّرناش حاجة.',
};
/** مفيش حساب مفتوح — السبب مش النت (الجولة الأخيرة 2026-11-18) */
export const SKIP_NO_ACCOUNT_ALERT = {
  title: 'ما اتغيّرش حاجة',
  body: 'مفيش حساب مفتوح دلوقتي، فلسه هيسألك. سجّل دخول تاني وجرب.',
};
export const SKIP_UNCERTAIN_ALERT = {
  title: 'مش متأكدين اتحفظ ولا لأ',
  body: 'النت قطع واحنا بنحفظ. لو الكارت لسه موجود في "مستنيين ردك"، جرّب تاني.',
};
/** المبلغ المتخزّن مش رقم صالح (بيانات قديمة) — ما اتسجلش، والمستخدم يكتب المبلغ بنفسه */
export const CHARGE_BAD_AMOUNT_ALERT = {
  title: 'المبلغ مش مقروء',
  body: 'المبلغ المتسجل مش رقم صالح، فما اتسجلش أي خصم. دوس "المبلغ مختلف" واكتب المبلغ اللي اتخصم.',
};
/** نفس الحالة على شهر الاستلام — فلوس داخلة، فـ"خصم" غلط هناك (الجولة 1 على 3a72d99) */
export const CHARGE_BAD_AMOUNT_ALERT_PAYOUT = {
  title: 'المبلغ مش مقروء',
  body: 'مبلغ الاستلام المتسجل مش رقم صالح، فما اتسجلش حاجة. دوس "المبلغ مختلف" واكتب المبلغ اللي استلمته.',
};
/** الجمعية: الشهر مابقاش مستني ردك (اتغيّر من جهاز تاني) */
const GAMIYA_CHANGED_ALERT = {
  title: 'الجمعية اتغيّرت',
  body: 'الشهر ده اتغيّر من جهاز تاني، فما اتسجلش حاجة. راجعه تاني.',
};

/** اشتراك فترته من شهر فات: التأكيد بإيدك بيتسجل بتاريخ النهاردة (قرار مؤمن 2026-11-12) فبيتحسب على الشهر ده */
export const SUB_RECORDS_TODAY_HINT = 'هيتسجل بتاريخ النهاردة، فهيتحسب على الشهر ده';

const snoozeKey = (p: PendingCharge, today: string) => `${p.id}:${p.charges[0].key}:${today}`;

/** اللي بيستنى تأكيد دلوقتي — مصدر واحد للكروت ولعدّاد سطر "مستنيين ردك" */
export function usePendingCharges(): PendingCharge[] {
  const { subscriptions, gamiyas } = useData();
  useSnoozeVersion();
  const today = todayStr();
  return [
    ...subscriptions.map(s => pendingFromSubscription(s, today)).filter((x): x is PendingCharge => !!x),
    ...gamiyas.flatMap(g => pendingFromGamiya(g, today)),
  ].filter(p => !snoozed.has(snoozeKey(p, today)));
}

/** عنوان الكارت — الأيقونة جنبه (`LineIcon`، كانت إيموجي لحد 9.5-5) */
function plainTitleOf(p: PendingCharge) {
  if (p.kind === 'subscription') return `اشتراك "${p.name}" اتخصم؟`;
  return p.payout ? `استلمت جمعية "${p.name}"؟` : `قسط جمعية "${p.name}" اتدفع؟`;
}
function yesLabel(p: PendingCharge) {
  if (p.kind === 'subscription') return 'اتخصم';
  return p.payout ? 'استلمت' : 'اتدفع';
}

/**
 * رسايل الخصم التلقائي ("سجلنا …" / "ما سجلناش …") — في الرئيسية على طول.
 * هنا كمان بيشتغل الخصم التلقائي نفسه (`useChargeAutoRecord`)، فلازم يفضل
 * متركّب في الرئيسية حتى لو الشيت مقفول.
 */
export function ChargeAutoNotices() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  // التطبيق مقفول ← التسجيل التلقائي والإعلان بيستنوا الفتح (security M1: إشعار وإعلان بالاسم فوق شاشة القفل)
  const lockShown = useLockShown();
  const { notices, dismiss } = useChargeAutoRecord({ paused: lockShown });
  const announce = useLockAwareAnnounce();

  // نتيجة فلوس (اتسجل / ما اتسجلش): بتتقال بـ`announceForAccessibility` مرة واحدة (من غير liveRegion على نفس الرسالة — كانت بتتقال مرتين)
  const announced = useRef(new Set<string>());
  useEffect(() => {
    notices.forEach(n => {
      if (announced.current.has(n.id)) return;
      announced.current.add(n.id);
      announce(n.text);
    });
  }, [notices, announce]);

  if (notices.length === 0) return null;

  return (
    <View style={styles.wrap}>
      {notices.map(n => (
        <CardTransition key={n.id} testID={`charge_notice_${n.kind}`} style={[styles.notice, n.kind === 'error' && { borderWidth: 1, borderColor: colors.dangerBorder }]}>
          {n.kind === 'recorded' && <View style={styles.noticeIcon}><LineIcon name="checkmark-circle-outline" size={16} color={colors.textSecondary} /></View>}
          <Text style={[styles.noticeText, n.kind === 'error' && { color: colors.dangerText }]}>
            {n.text}
            {n.kind === 'recorded' ? '. لو الرقم مختلف عدّله من الأرشيف.' : ''}
          </Text>
          {/* رسالة حدث (اتسجل/ما اتسجلش) مش حالة — الـ✕ هنا بيقفلها خالص ومبترجعش */}
          <DismissButton onPress={() => dismiss(n.id)} label="اقفل الرسالة" />
        </CardTransition>
      ))}
    </View>
  );
}

/** كروت "اتخصم؟"/"اتدفع؟"/"استلمت؟" — جوه شيت "مستنيين ردك". `kind` بيقسمهم مجموعات */
export default function ChargeHomeCards({ kind }: { kind?: ChargeKind } = {}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { wallets, recordCharges, skipSubscriptionCharge } = useData();
  const { amountsHidden } = usePrivacy();
  const notice = useNotice();
  const confirm = useConfirm();
  // دوسة اتسقطت عشان عملية تانية شغالة ← بتتقال (مش بتختفي) — نفس شاشة الاشتراكات
  const { busyKey, run } = useBusyKey(() => notice(BUSY_NOTICE.title, BUSY_NOTICE.body));
  // النتيجة ممكن توصل والتطبيق اتقفل في النص (الذرة بتستنى السيرفر) ← بتتقال بعد الفتح مش فوق القفل
  const announce = useLockAwareAnnounce();
  const [editing, setEditing] = useState<{ p: PendingCharge; charge: OpenCharge } | null>(null);
  const today = todayStr();
  const pending = usePendingCharges().filter(p => !kind || p.kind === kind);

  // شهر الاستلام فلوس داخلة: "مفيش أي خصم اتسجل" غلط هناك (مراجعة الجمعية 2026-11-18)
  const alertFor = (p: PendingCharge) => (p.kind === 'gamiya' ? (p.payout ? PAY_OUTCOME_ALERT_GAMIYA_PAYOUT : PAY_OUTCOME_ALERT_GAMIYA) : PAY_OUTCOME_ALERT);
  const busyId = (p: PendingCharge) => `charge_${p.id}_${p.payout ? 'in' : 'out'}`;

  /** بيرجّع اتسجل ولا لأ — شيت المبلغ مبيتقفلش على فشل عشان الرقم اللي اتكتب مايضيعش */
  async function record(p: PendingCharge, charge: OpenCharge, amount: number, typedInstallment?: number) {
    let ok = false;
    // شهر الاستلام: قسطك اللي على الكارت (اتغيّر ← الذرة بترفض)، أو اللي المستخدم كتبه لما المتخزّن مش مقروء
    const inst = payoutInstallment(p);
    const entry: ChargeEntry = inst === undefined ? { key: charge.key, amount }
      : inst !== null ? { key: charge.key, amount, seenInstallment: p.installment }
      : { key: charge.key, amount, ...(typedInstallment !== undefined ? { installment: typedInstallment } : {}) };
    await run(busyId(p), async () => {
      const r = await recordCharges(p.kind, p.id, [entry]);
      // اتمسح من جهاز تاني ← مفيش حاجة تتعاد، فالشيت بيتقفل
      if (r.outcome === 'missing') {
        ok = true;
        notice(CHARGE_MISSING_ALERT[p.kind].title, CHARGE_MISSING_ALERT[p.kind].body);
        return;
      }
      // ممكن يكون اتسجل — الشيت بيتقفل عشان "اتخصم" تاني ميتداسش قبل ما يبص في الأرشيف
      if (r.outcome === 'uncertain') {
        ok = true;
        // شهر الاستلام فلوس داخلة — "الخصم" غلط هناك
        const m = p.kind === 'gamiya' && p.payout ? CHARGE_UNCERTAIN_ALERT_PAYOUT : CHARGE_UNCERTAIN_ALERT;
        notice(m.title, m.body);
        return;
      }
      // قسطك (أو الاستلام) اتغيّر من جهاز تاني والكارت مفتوح — مفيش فلوس اتحركت، والكارت بيتحدّث بالرقم الجديد
      if (r.outcome === 'amount-changed') {
        notice(GAMIYA_PAYOUT_AMOUNT_CHANGED_ALERT.title, GAMIYA_PAYOUT_AMOUNT_CHANGED_ALERT.body);
        return;
      }
      if (r.outcome !== 'done') {
        notice(alertFor(p)[r.outcome].title, alertFor(p)[r.outcome].body);
        return;
      }
      ok = true;
      // اتقفلت قبلنا (جهاز تاني، أو "سدّد" من الشاشة) ← مبلغنا ما اتكتبش، ولازم يتقال **السبب الحقيقي**
      if (r.recorded.length === 0 && r.stopped) {
        notice('الاشتراك ده اتوقف', 'اتوقف من جهاز تاني، فما اتسجلش أي خصم. لو عايز تسجّله، رجّعه من شاشة الاشتراكات الأول.');
        return;
      }
      if (r.recorded.length === 0 && r.skipped) {
        notice(CHARGE_SKIPPED_ELSEWHERE_ALERT.title, CHARGE_SKIPPED_ELSEWHERE_ALERT.body);
        return;
      }
      if (r.recorded.length === 0 && r.badInstallment) {
        // مفيش حاجة اتسجلت — الشيت بيفضل مفتوح عشان قسطك المكتوب مايضيعش (الجولة 2)
        ok = false;
        notice(CHARGE_BAD_INSTALLMENT_ALERT.title, CHARGE_BAD_INSTALLMENT_ALERT.body);
        return;
      }
      if (r.recorded.length === 0 && r.badAmount) {
        const m = p.payout ? CHARGE_BAD_AMOUNT_ALERT_PAYOUT : CHARGE_BAD_AMOUNT_ALERT;
        notice(m.title, m.body);
        return;
      }
      if (r.recorded.length === 0 && r.changed) {
        const m = p.kind === 'subscription' ? PERIOD_CHANGED_ALERT : GAMIYA_CHANGED_ALERT;
        notice(m.title, m.body);
        return;
      }
      if (r.recorded.length === 0) {
        notice('اتسجلت قبل كده', 'المرة دي كانت اتسجلت خلاص (من جهاز تاني أو من الالتزامات)، فما سجلناش تاني. لو المبلغ مختلف عدّله من الأرشيف.');
        return;
      }
      announce(`اتسجل "${p.name}"`);
    });
    return ok;
  }

  function confirmSkip(p: PendingCharge, charge: OpenCharge) {
    const label = p.labelOf(charge.key);
    confirm(`اشتراك "${p.name}" ما اتخصمش ${label}؟`, `مش هنسجل خصم عن ${label} ومش هنسألك عنه تاني.`, [
      { text: 'رجوع', style: 'cancel' },
      {
        text: 'ما اتخصمش',
        onPress: () => {
          run(busyId(p), async () => {
            const r = await skipSubscriptionCharge(p.id, charge.key);
            // بند E (2026-11-17): كل نتيجة بتقول اللي حصل فعلاً — "مش هنسجل خصم" بس لما الفترة اتقفلت فعلاً من غير خصم
            if (r === 'done') announce(`مش هنسجل خصم "${p.name}" عن ${label}`);
            else if (r === 'already-recorded') notice(SKIP_ALREADY_RECORDED_ALERT.title, SKIP_ALREADY_RECORDED_ALERT.body);
            else if (r === 'stopped') notice(SKIP_STOPPED_ALERT.title, SKIP_STOPPED_ALERT.body);
            else if (r === 'missing') notice(CHARGE_MISSING_ALERT.subscription.title, CHARGE_MISSING_ALERT.subscription.body);
            else if (r === 'period-changed') notice(PERIOD_CHANGED_ALERT.title, PERIOD_CHANGED_ALERT.body);
            else if (r === 'uncertain') notice(SKIP_UNCERTAIN_ALERT.title, SKIP_UNCERTAIN_ALERT.body);
            else if (r === 'no-account') notice(SKIP_NO_ACCOUNT_ALERT.title, SKIP_NO_ACCOUNT_ALERT.body);
            else notice(PAY_OUTCOME_ALERT[r].title, 'ما اتغيّرش حاجة — لسه هيسألك. جرب تاني أول ما النت يرجع.');
          });
        },
      },
    ]);
  }

  // الشيت مفتوح على نسخة الكارت وقت ما اتفتح — قسطك ممكن يتغيّر (أو يبقى مقروء) وهو مفتوح، والذرة بترفض (amount-changed).
  // من غير النسخة الحالية الإعادة كانت هتبعت نفس الرقم القديم وتترفض للأبد (الجولة 2، مع M1)
  const editingLive = editing ? (pending.find(x => busyId(x) === busyId(editing.p)) ?? editing.p) : null;

  if (pending.length === 0) return null;

  return (
    <View style={styles.wrap}>
      {pending.map(p => {
        const charge = p.charges[0];
        const busy = busyKey === busyId(p);
        const more = p.charges.length - 1;
        const inst = payoutInstallment(p);
        const showInst = typeof inst === 'number';
        // قسطك مش مقروء ← "استلمت" بيفتح الشيت بخانة قسطك (مش تسجيل هيترفض)
        const instUnreadable = inst === null;
        return (
          <CardTransition key={busyId(p)} style={styles.card} testID={`charge_card_${p.id}${p.payout ? '_payout' : ''}`}>
            <View accessible accessibilityLabel={speakable(`${plainTitleOf(p)} ${p.kind === 'subscription' ? `معاده ${p.labelOf(charge.key)}` : p.labelOf(charge.key)}، من ${walletHistoryName(wallets, p.walletId)}${more > 0 ? `، ${morePeriodsPhrase(more)} بعدها` : ''}${p.kind === 'subscription' && charge.key.slice(0, 7) !== today.slice(0, 7) ? `، ${SUB_RECORDS_TODAY_HINT}` : ''}، ${p.payout ? 'هتستلم' : 'هيتخصم'} ${moneyText(charge.amount, amountsHidden)}${showInst ? `، ${PAYOUT_INSTALLMENT_LINE} ${moneyText(inst, amountsHidden)}` : ''}${instUnreadable ? `، ${PAYOUT_INSTALLMENT_UNREADABLE_LINE}` : ''}`)}>
            <View style={styles.titleRow}>
              <View style={styles.titleIcon}><LineIcon name={p.kind === 'subscription' ? 'receipt-outline' : 'people-outline'} size={typeScale.title} color={colors.accentText} /></View>
              <Text numberOfLines={2} style={styles.title} accessibilityRole="header">{plainTitleOf(p)}</Text>
            </View>
            <Text style={styles.sub}>
              {p.kind === 'subscription' ? `معاده ${p.labelOf(charge.key)}` : p.labelOf(charge.key)} · من {walletHistoryName(wallets, p.walletId)}
              {more > 0 ? ` · ${morePeriodsPhrase(more)} بعدها` : ''}
            </Text>
            {p.kind === 'subscription' && charge.key.slice(0, 7) !== today.slice(0, 7) && (
              <Text style={styles.sub} testID={`charge_card_today_hint_${p.id}`}>{SUB_RECORDS_TODAY_HINT}</Text>
            )}
            <Money value={charge.amount} sign={p.payout ? '+' : '−'} style={[styles.amount, !p.payout && { color: colors.expenseText }]} />
            {showInst && (
              <Text style={styles.sub} testID={`charge_card_installment_${p.id}`}>
                {PAYOUT_INSTALLMENT_LINE} <Money value={inst} sign="−" />
              </Text>
            )}
            {instUnreadable && (
              <Text style={styles.sub} testID={`charge_card_installment_${p.id}`}>{PAYOUT_INSTALLMENT_UNREADABLE_LINE}</Text>
            )}
            </View>
            <View style={styles.cardActions}>
              <Button
                testID={`charge_card_yes_${p.id}`}
                label={yesLabel(p)}
                disabled={busyKey !== null}
                busy={busy}
                onPress={() => (instUnreadable ? setEditing({ p, charge }) : record(p, charge, charge.amount))}
                accessibilityLabel={`"${p.name}" ${yesLabel(p)}`} />
              <Button variant="secondary" size="sm" label="المبلغ مختلف" disabled={busyKey !== null}
                onPress={() => setEditing({ p, charge })}
                accessibilityLabel={`"${p.name}" المبلغ مختلف`} />
              {p.kind === 'subscription' ? (
                <Button variant="secondary" size="sm" label="ما اتخصمش" disabled={busyKey !== null}
                  onPress={() => confirmSkip(p, charge)}
                  accessibilityLabel={`"${p.name}" ما اتخصمش`} />
              ) : (
                <Button variant="secondary" size="sm" label="لسه" disabled={busyKey !== null}
                  onPress={() => {
                    snooze(snoozeKey(p, today));
                    announce(`"${p.name}" هيسألك تاني بكرة`);
                  }}
                  accessibilityLabel={`"${p.name}" لسه`} accessibilityHint="الكارت هيستخبّى النهاردة بس" />
              )}
            </View>
          </CardTransition>
        );
      })}

      {editing && editingLive && (
        <ChargeAmountSheet
          name={editing.p.name}
          question={`${editing.p.payout ? 'استلمت' : editing.p.kind === 'gamiya' ? 'اتدفع' : 'اتخصم'} كام في ${editing.p.labelOf(editing.charge.key)}؟`}
          yes={yesLabel(editing.p)}
          base={editing.charge.amount}
          installment={payoutInstallment(editingLive)}
          busy={busyKey === busyId(editing.p)}
          onSave={async (amount, inst) => { if (await record(editingLive, editing.charge, amount, inst)) setEditing(null); }}
          onClose={() => setEditing(null)}
        />
      )}
    </View>
  );
}

/**
 * مبلغ الفترة دي بس — المبلغ المعتاد مبيتغيّرش. لو المبالغ مخفية الخانة
 * بتبدأ فاضية بقناع، والفاضي معناه "المعتاد" (زي شيت الدخل الثابت).
 */
/**
 * شهر الاستلام (`installment` مش `undefined`): قسطك بيتسجل مع الاستلام، فالشيت بيقوله (قاعدة 7 — الجولة 1 على 3a72d99)؛
 * ولو مش مقروء (`null`) بيتكتب هنا للشهر ده بس، والزرار مقفول لحد ما يبقى مبلغ.
 */
function ChargeAmountSheet({ name, question, yes, base, installment, busy, onSave, onClose }: {
  name: string; question: string; yes: string; base: number; installment?: number | null; busy: boolean;
  onSave: (amount: number, installment?: number) => void; onClose: () => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { amountsHidden, money } = usePrivacy();
  const [value, setValue] = useState(amountsHidden ? '' : String(base));
  const [instValue, setInstValue] = useState('');
  const typedInst = installment === null ? parseInstallment(instValue) : undefined;
  const typed = value.trim() === '' ? base : Number(value.replace(/,/g, ''));
  const valid = Number.isFinite(typed) && typed > 0;
  const instValid = installment !== null || typedInst !== null;
  const diff = valid && value.trim() !== '' ? incomeDiffNote(typed, base, money) : null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.overlay}>
          <View style={styles.sheet} accessibilityViewIsModal>
            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.sheetTitle} accessibilityRole="header">{question}</Text>
              <TextInput
                testID="charge_amount_input"
                style={styles.bigInput}
                value={value}
                onChangeText={setValue}
                keyboardType="numeric"
                textAlign="center"
                autoFocus
                placeholder={amountsHidden ? `${MONEY_MASK} (المعتاد)` : '0'}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={question}
              />
              {!valid && <Text style={styles.error} accessibilityLiveRegion="polite">المبلغ لازم يبقى أكبر من صفر.</Text>}
              {!!diff && <Text style={styles.diff} accessibilityLiveRegion="polite">{diff}</Text>}
              {typeof installment === 'number' && (
                <Text style={styles.diff} testID="charge_amount_installment_line" accessible
                  accessibilityLabel={speakable(`${PAYOUT_INSTALLMENT_LINE} ${moneyText(installment, amountsHidden)}`)}>
                  {PAYOUT_INSTALLMENT_LINE} <Money value={installment} sign="−" />
                </Text>
              )}
              {installment === null && <PayoutInstallmentField value={instValue} onChange={setInstValue} />}
              <Text style={styles.hint}>{`ده للمرة دي بس — "${name}" هيفضل بمبلغه المعتاد.`}</Text>
            </ScrollView>
            {installment === null && <PayoutInstallmentError value={instValue} />}
            <View style={styles.footer}>
              <Button variant="secondary" label="إلغاء" style={styles.cancelBtn} onPress={onClose} />
              <Button testID="charge_amount_save" label={yes} style={styles.saveBtn}
                disabled={!valid || !instValid} busy={busy} onPress={() => onSave(typed, typedInst ?? undefined)}
                accessibilityHint={!instValid ? PAYOUT_INSTALLMENT_SAVE_DISABLED_HINT : undefined} />
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    wrap: { marginBottom: space.xs },
    card: {
      backgroundColor: c.surface, borderRadius: radius.lg, padding: space.xl, marginBottom: space.md,
      borderWidth: 1, borderColor: c.border, borderRightWidth: 4, borderRightColor: c.accent,
    },
    titleRow: { flexDirection: 'row-reverse', alignItems: 'flex-start', gap: space.sm },
    titleIcon: { marginTop: space.hair },
    title: { color: c.text, fontSize: typeScale.title, fontWeight: '700', textAlign: 'right', flexShrink: 1 },
    noticeIcon: { marginTop: space.hair },
    sub: { color: c.textSecondary, fontSize: typeScale.caption, textAlign: 'right', marginTop: space.xxs },
    amount: { color: c.incomeText, fontSize: typeScale.figure, fontWeight: '700', textAlign: 'right', marginTop: space.sm },
    cardActions: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: space.sm, marginTop: space.lg },
    notice: {
      flexDirection: 'row-reverse', alignItems: 'flex-start', gap: space.sm, backgroundColor: c.surface,
      borderRadius: radius.lg, padding: space.lg, marginBottom: space.md, ...cardElevation(c),
    },
    noticeText: { flex: 1, color: c.textSecondary, fontSize: typeScale.body, textAlign: 'right', lineHeight: leading.body },
    overlay: overlayStyle,
    sheet: { ...sheetStyle(c, { maxHeight: '70%' }), padding: 0, overflow: 'hidden' },
    sheetContent: { padding: space.xxxl },
    sheetTitle: sheetTitleStyle(c, 14),
    bigInput: { ...bigAmountInputStyle(c), fontVariant: ['tabular-nums'] },
    diff: { color: c.textSecondary, fontSize: typeScale.body, textAlign: 'center', marginTop: space.md },
    error: { color: c.dangerText, fontSize: typeScale.body, textAlign: 'center', marginTop: space.md },
    hint: { color: c.textMuted, fontSize: typeScale.caption, textAlign: 'center', marginTop: space.md },
    footer: stickyFooterStyle(c, c.nav),
    cancelBtn: { flex: 1 },
    saveBtn: { flex: 2 },
  });
}
