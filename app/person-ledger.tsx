import { Money } from '@/components/Money';
import BackButton from '@/components/BackButton';
import { AddDebtModal, DebtIncreaseModal, DebtPaymentModal } from '@/components/DebtEntryModals';
import { useData, type Debt } from '@/context/DataContext';
import { debtHasPendingEntry, isDebtSettled } from '@/lib/doneSections';
import { usePrivacy } from '@/context/PrivacyContext';
import { useTheme, type ThemeColors } from '@/context/ThemeContext';
import { dateText, dayText } from '@/lib/dateText';
import { todayStr, debtExcess, debtGrandTotal, debtPaid, findPersonGroup, snapPiastre } from '@/lib/finance';
import { MIN_TOUCH, radius, space, typeScale, leading } from '@/lib/tokens';
import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { ScreenTitle } from '@/components/ScreenTitle';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale } from '@/components/PressableScale';

type Row = {
  date: string;
  label: string;
  delta: number; // موجب = زوّد رصيدك عنده، سالب = قلل
  /** الدين اللي الحركة دي منه — الصفحة بتجمّع كذا دين لنفس الشخص */
  debtLabel: string;
};

/** يوم الجهاز المحلي لـ timestamp (ISO) — `slice(0, 10)` كان بيدّي يوم UTC، وده بيفرق عن اليوم اللي المستخدم عايشه قرب منتصف الليل. عرض بس */
function localDayOf(iso?: string): string {
  if (!iso) return '';
  const t = new Date(iso);
  if (isNaN(t.getTime())) return '';
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())}`;
}

/** وصف قصير يفرّق الدين عن باقي ديون نفس الشخص */
function debtLabelOf(d: Debt) {
  const side = d.direction === 'owed_to_me' ? 'ليا' : 'عليا';
  if (d.note?.trim()) return `${side} · ${d.note.trim()}`;
  const when = d.date || localDayOf(d.createdAt);
  // من غير تاريخ خالص ← من غير فاصل متدلّي («ليا · »)
  return when ? `${side} · ${dateText(when, todayStr())}` : side;
}

export default function PersonLedgerScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  // personKey جاي من groupDebtsByPerson — مش الاسم، عشان نفس الشخص ميتقسمش
  // لو اسمه مكتوب بمسافة زايدة أو اتعدّل في دين من ديونه
  const { personKey } = useLocalSearchParams<{ personKey?: string }>();
  const { debts, pendingTxIds } = useData();
  const { money, amountsHidden } = usePrivacy();

  const group = useMemo(() => (personKey ? findPersonGroup(debts, personKey) : undefined), [debts, personKey]);
  const personName = group?.displayName || '';

  const [paymentForDebt, setPaymentForDebt] = useState<Debt | null>(null);
  const [increaseForDebt, setIncreaseForDebt] = useState<Debt | null>(null);
  const [showAddDebt, setShowAddDebt] = useState(false);

  /**
   * الصفحة بتجمّع كذا دين لنفس الشخص، فسؤال "الدفعة دي على أنهي دين؟" مالوش
   * إجابة تلقائية — أي اختيار من عندنا (الأقدم؟ الأكبر؟ بالتوزيع؟) بيبقى
   * سياسة محاسبية المستخدم ما اختارهاش. فالأزرار بتبقى **لكل دين لوحده**،
   * والمستخدم هو اللي بيحدد بالدوس. الاستثناء المريح: لو فيه دين واحد مفتوح
   * بس، الزرار الرئيسي بيشتغل عليه على طول وبيقول اسمه — الحالة الشايعة
   * بتبقى دوسة واحدة وبرضه من غير أي تخمين.
   */
  const openDebts = useMemo(
    // نفس تعريف تاب الديون بالظبط (`isFolded` في debts.tsx): متسدد ومفيش حاجة لسه بترفع عليه —
    // دفعة بتقفل الدين ولسه بترفع ← يفضل باين هنا زي هناك، عشان لو اترفضت ميختفيش
    () => (group?.debts || []).filter(d => !isDebtSettled(d) || debtHasPendingEntry(d, pendingTxIds)),
    [group, pendingTxIds]
  );
  const soleOpenDebt = openDebts.length === 1 ? openDebts[0] : null;

  const rows: Row[] = useMemo(() => {
    const list: Row[] = [];
    (group?.debts || []).forEach((d: Debt) => {
      const sign = d.direction === 'owed_to_me' ? 1 : -1;
      const initDate = d.date || (d.createdAt ? d.createdAt.slice(0, 10) : '');
      const debtLabel = debtLabelOf(d);
      list.push({
        date: initDate,
        label: d.direction === 'owed_to_me' ? 'دين جديد (أنا قرضته)' : 'دين جديد (هو قرضني)',
        delta: sign * d.totalAmount,
        debtLabel,
      });
      (d.increases || []).forEach(inc => {
        list.push({
          date: inc.date,
          label: d.direction === 'owed_to_me' ? 'زيادة (أنا قرضته)' : 'زيادة (هو قرضني)',
          delta: sign * inc.amount,
          debtLabel,
        });
      });
      d.payments.forEach(p => {
        list.push({
          date: p.date,
          label: d.direction === 'owed_to_me' ? 'سداد (هو دفعلي)' : 'سداد (أنا دفعتله)',
          delta: -sign * p.amount,
          debtLabel,
        });
      });
    });
    return list.sort((a, b) => a.date.localeCompare(b.date));
  }, [group]);

  let running = 0;
  const rowsWithBalance = rows.map(r => {
    running += r.delta;
    return { ...r, balance: snapPiastre(running) };
  });

  const lastBalance = rowsWithBalance.length > 0 ? rowsWithBalance[rowsWithBalance.length - 1].balance : 0;
  // كل الديون متسددة (نفس تعريف الكارت) ومفيش زيادة ← صفر، حتى لو باقي كذا دين قديم اتجمع فوق نص قرش
  // (money-reviewer: "ليك عنده 0.01" وتحتها "كل حاجة متسددة")
  // الراس من الديون اللي فعلًا مش متسددة — مش `openDebts` (فيها المتسدد اللي دفعته لسه بترفع، عشان
  // يفضل باين في القايمة): دين واحد دفعته الأخيرة بترفع كان بيطلّع "اللي ليك قد اللي عليك" (silent-failure-hunter جولة 2)
  const unsettled = (group?.debts || []).filter(d => !isDebtSettled(d));
  const allSettled = unsettled.length === 0 && (group?.debts || []).every(d => debtExcess(d) === 0);
  const finalBalance = allSettled ? 0 : lastBalance;
  // صفر وفيه ديون مفتوحة فعلًا في الاتجاهين = قد بعض، مش "متسدد بالكامل"
  const evenWithOpen = finalBalance === 0
    && unsettled.some(d => d.direction === 'owed_to_me') && unsettled.some(d => d.direction === 'i_owe');

  const summaryLabel = finalBalance > 0 ? 'ليا عنده' : finalBalance < 0 ? 'عليا له' : 'الرصيد الحالي';
  const summaryZeroText = evenWithOpen ? 'اللي ليا قد اللي عليا' : 'متسدد بالكامل';

  return (
    <ScrollView style={styles.container} contentContainerStyle={[styles.content, { paddingTop: insets.top + space.xxl }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag">
      <View style={styles.headerRow}>
        <BackButton />
        <ScreenTitle>{personName ? `كشف حساب — ${personName}` : 'كشف حساب'}</ScreenTitle>
      </View>

      {!group ? (
        <Text style={styles.emptyState}>الشخص ده مبقاش ليه ديون — يمكن اتمسحت.</Text>
      ) : (
      <>
      <View style={styles.summaryCard} accessible accessibilityLabel={`${summaryLabel}، ${finalBalance === 0 ? summaryZeroText : amountsHidden ? 'المبلغ مخفي' : `${money(Math.abs(finalBalance))} ج.م`}`}>
        {/* دراسة الشكل خطوة 5: الرصيد الحالي هو البطل — الاتجاه بالكلمة فوقه، والرقم 34 */}
        <Text style={styles.summaryLabel}>{summaryLabel}</Text>
        {finalBalance === 0
          ? <Text style={[styles.summaryValue, { color: colors.textSecondary }]}>{summaryZeroText}</Text>
          : <Money value={Math.abs(finalBalance)} fit style={[styles.summaryHero, { color: finalBalance > 0 ? colors.incomeText : colors.dangerText }]} />}
      </View>

      {/* قايمة مش جدول (دراسة الشكل): 4 عواميد بخط 10–12 على عرض موبايل ← البيان والتاريخ يمين، الحركة والرصيد شمال */}
      <Text style={[styles.sectionTitle, { marginTop: 0 }]}>الحركات</Text>
      {/* تفسير العلامات قبل القايمة مش بعدها (القايمة ممكن تطول) — ومبيظهرش من غير حركات */}
      {rowsWithBalance.length > 0 && <Text style={styles.hintText}>موجب (+) = ليا عنده أكتر · سالب (−) = عليا له أكتر</Text>}
      {rowsWithBalance.length === 0 && <Text style={styles.emptyState}>مفيش حركات لسه</Text>}
      {rowsWithBalance.length > 0 && (
        <View style={styles.listCard}>
          {rowsWithBalance.map((r, i) => (
            <View key={i} testID={`ledger_row_${i}`} style={[styles.listRow, i > 0 && styles.listDivider]}
              accessible
              accessibilityLabel={`${r.label}، ${r.debtLabel}، ${dayText(r.date, todayStr())}، ${r.delta >= 0 ? 'ليا عنده أكتر' : 'عليا له أكتر'}${amountsHidden ? '' : ` ${money(Math.abs(r.delta))} ج.م`}، الرصيد بعدها ${r.balance > 0 ? 'ليا عنده' : r.balance < 0 ? 'عليا له' : 'صفر'}${amountsHidden || r.balance === 0 ? '' : ` ${money(Math.abs(r.balance))} ج.م`}`}>
              <View style={styles.listMain}>
                <Text style={styles.listLabel}>{r.label}</Text>
                {/* التاريخ لوحده: الملاحظة الطويلة كانت بتقصّه من آخر السطر */}
                <Text style={styles.listSub} numberOfLines={1}>{r.debtLabel}</Text>
                <Text style={styles.listSub}>{dayText(r.date, todayStr())}</Text>
              </View>
              <View style={styles.listSide}>
                {/* العلامة صريحة للاتنين ("−" مش من fmt): مع قناع الخصوصية السالب كان بيبان "••••" من غير علامة */}
                <Money value={Math.abs(r.delta)} sign={r.delta >= 0 ? '+' : '−'} currency={false}
                  style={[styles.listDelta, { color: r.delta >= 0 ? colors.incomeText : colors.dangerText }]} />
                <View style={styles.balanceRow}>
                  <Text style={styles.listSub}>الرصيد</Text>
                  <Money value={Math.abs(r.balance)} sign={r.balance < 0 ? '−' : ''} currency={false} style={styles.listSub} />
                </View>
              </View>
            </View>
          ))}
        </View>
      )}


      <View style={styles.sectionTitleRow}>
        {/* من غير اتجاه مقفول هنا — الصفحة دي بتجمّع اتجاهين ممكنين لنفس
            الشخص، فمفيش اتجاه "عكسي" واحد نحدده تلقائي زي كارت الدين */}
        <PressableScale accessibilityRole="button" style={styles.addDebtBtn} onPress={() => setShowAddDebt(true)}>
          <Text style={{ color: colors.onAccent, fontWeight: '700', fontSize: typeScale.body }}>+ دين جديد</Text>
        </PressableScale>
        <Text style={[styles.sectionTitle, { marginTop: 0 }]}>سجّل حركة</Text>
      </View>
      {soleOpenDebt ? (
        <>
          <Text style={styles.hintText}>دين واحد مفتوح بس، فالحركة هتتسجل عليه</Text>
          <View style={styles.actionsRow}>
            <PressableScale accessibilityRole="button" style={styles.payBtn} onPress={() => setPaymentForDebt(soleOpenDebt)}>
              <Text style={{ color: colors.onAccent, fontWeight: '700', fontSize: typeScale.body }}>
                تسجيل دفعة على: {debtLabelOf(soleOpenDebt)}
              </Text>
            </PressableScale>
            <PressableScale accessibilityRole="button" accessibilityLabel={`زيادة على ${debtLabelOf(soleOpenDebt)}`} style={styles.secondaryBtn} onPress={() => setIncreaseForDebt(soleOpenDebt)}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: typeScale.body }}>زيادة</Text>
            </PressableScale>
          </View>
        </>
      ) : (
        <>
          <Text style={styles.hintText}>
            {openDebts.length === 0
              ? 'مفيش دين مفتوح دلوقتي — كل حاجة متسددة. الزيادة بتتسجل من الالتزامات ← الديون.'
              : 'اختار الدين اللي الحركة عليه — الصفحة دي فيها أكتر من دين لنفس الشخص.'}
          </Text>
          {openDebts.map(d => {
            const remaining = debtGrandTotal(d) - debtPaid(d);
            return (
              <View key={d.id} style={styles.debtBlock}>
                <View style={styles.debtBlockHead}>
                  <Text style={styles.debtBlockTitle}>{debtLabelOf(d)}</Text>
                  <Text style={[styles.debtBlockRemaining, { color: d.direction === 'owed_to_me' ? colors.incomeText : colors.dangerText }]}>
                    متبقي <Money value={remaining} />
                  </Text>
                </View>
                <View style={styles.actionsRow}>
                  <PressableScale accessibilityRole="button" accessibilityLabel={`تسجيل دفعة على ${debtLabelOf(d)}`} style={styles.payBtn} onPress={() => setPaymentForDebt(d)}>
                    <Text style={{ color: colors.onAccent, fontWeight: '700', fontSize: typeScale.body }}>تسجيل دفعة</Text>
                  </PressableScale>
                  <PressableScale accessibilityRole="button" accessibilityLabel={`زيادة على ${debtLabelOf(d)}`} style={styles.secondaryBtn} onPress={() => setIncreaseForDebt(d)}>
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: typeScale.body }}>زيادة</Text>
                  </PressableScale>
                </View>
              </View>
            );
          })}
        </>
      )}

      {paymentForDebt && <DebtPaymentModal debtId={paymentForDebt.id} onClose={() => setPaymentForDebt(null)} />}
      {increaseForDebt && <DebtIncreaseModal debtId={increaseForDebt.id} onClose={() => setIncreaseForDebt(null)} />}
      {showAddDebt && (
        <AddDebtModal
          onClose={() => setShowAddDebt(false)}
          prefill={{ personName, personContactId: group?.personContactId }}
        />
      )}
      </>
      )}
    </ScrollView>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.bg },
    content: { padding: space.xxl, paddingBottom: space.huge * 2 },
    headerRow: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.xxl },
    summaryCard: { backgroundColor: c.surface, borderRadius: radius.xl, padding: space.xxxl, alignItems: 'center', marginBottom: space.xxl },
    summaryLabel: { color: c.textSecondary, fontSize: typeScale.body },
    summaryValue: { fontSize: typeScale.title, fontWeight: '700', marginTop: space.xs },
    summaryHero: { fontSize: typeScale.hero, fontWeight: '700', marginTop: space.xxs },
    listCard: { backgroundColor: c.surface, borderRadius: radius.xl, paddingHorizontal: space.xxl },
    listRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: space.md, paddingVertical: space.md, minHeight: MIN_TOUCH },
    listDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
    listMain: { flex: 1 },
    listLabel: { color: c.text, fontSize: typeScale.body, textAlign: 'right' },
    listSide: { alignItems: 'flex-end' },
    balanceRow: { flexDirection: 'row-reverse', alignItems: 'baseline', gap: space.xxs },
    listDelta: { fontSize: typeScale.body, fontWeight: '700' },
    listSub: { color: c.textSecondary, fontSize: typeScale.caption, textAlign: 'right', marginTop: space.hair },
    emptyState: { color: c.textSecondary, fontSize: typeScale.body, textAlign: 'center', paddingVertical: space.xxxl },
    sectionTitle: { color: c.text, fontSize: typeScale.title, fontWeight: '700', textAlign: 'right', marginTop: space.huge, marginBottom: space.xs },
    sectionTitleRow: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center', marginTop: space.huge, marginBottom: space.xs },
    addDebtBtn: { backgroundColor: c.accent, borderRadius: radius.md, paddingHorizontal: space.lg, paddingVertical: space.sm, minHeight: MIN_TOUCH, justifyContent: 'center' },
    hintText: { color: c.textSecondary, fontSize: typeScale.caption, textAlign: 'right', marginBottom: space.md, lineHeight: leading.caption },
    debtBlock: { backgroundColor: c.surface, borderRadius: radius.lg, padding: space.lg, borderWidth: 1, borderColor: c.border, marginBottom: space.md },
    debtBlockHead: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.md, gap: space.sm },
    debtBlockTitle: { color: c.text, fontSize: typeScale.body, fontWeight: '700', textAlign: 'right', flexShrink: 1 },
    debtBlockRemaining: { fontSize: typeScale.body, fontWeight: '700' },
    actionsRow: { flexDirection: 'row-reverse', gap: space.sm, flexWrap: 'wrap' },
    payBtn: { flexShrink: 1, minHeight: MIN_TOUCH, justifyContent: 'center', backgroundColor: c.accent, borderRadius: radius.md, paddingHorizontal: space.xl },
    secondaryBtn: { minHeight: MIN_TOUCH, justifyContent: 'center', borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, paddingHorizontal: space.xl },
  });
}