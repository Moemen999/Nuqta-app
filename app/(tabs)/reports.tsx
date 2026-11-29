import { cardElevation, MIN_TOUCH, categoryIconSize, radius, space, typeScale, scrollEndPad } from '@/lib/tokens';
import { PeriodChips } from '@/components/PeriodChips';
import { HeroAmount } from '@/components/HeroAmount';
import { Money } from '@/components/Money';
import { usePrivacy } from '@/context/PrivacyContext';
import CalendarPickerModal from '@/components/CalendarPickerModal';
import { useData } from '@/context/DataContext';
import { useTheme, type ThemeColors } from '@/context/ThemeContext';
import { useChartColors } from '@/hooks/use-chart-colors';
import { dateText } from '@/lib/dateText';
import { addDays, buildCategorySpend, buildPieSlices, categoryLabel, endOfMonth, groupDebtsByPerson, PIASTRE_EPS, periodExpenseTotal, snapPiastre, startOfMonth, todayStr } from '@/lib/finance';
import { barRows } from '@/lib/barRows';
import { barFillStyle, barFrameStyle, rangeText, sixMonthsStart, spendTimeline, TIMELINE_PARTIAL_NOTE, TIMELINE_ROUNDED_NOTE, TIMELINE_TITLE, type TimelineBucket } from '@/lib/spendTimeline';
import { previousPeriodLabel } from '@/lib/periodPresets';
import { changeText, comparisonWindows } from '@/lib/periodCompare';
import { takeReportsRequest } from '@/lib/reportsRequest';
import FoldedSection from '@/components/FoldedSection';
import { FILTER_CLEARED_ANNOUNCEMENT, selectedCategoriesPhrase } from '@/lib/archiving';
import { CATEGORY_NAMES_MISSING, DEBTS_LOAD_FAILED, TX_LOAD_ERROR, spendInRange, spendingExpenses, thisMonthRange, transferTransactionIds } from '@/lib/spending';
import { brokenTransactionsBannerText } from '@/lib/brokenDocs';
import { SpendLoading, TransfersFailedNote } from '@/components/SpendStatus';
import { quietSelectionStyle, selectionA11y } from '@/lib/selection';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { ScreenTitle } from '@/components/ScreenTitle';
import { CategoryIcon } from '@/components/CategoryIcon';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFabScroll } from '@/context/FabScrollContext';
import { useReduceMotion } from '@/lib/useReduceMotion';
import { PressableScale } from '@/components/PressableScale';

/** مدة نمو الأعمدة من صفر لقيمتها */
const BAR_GROW_MS = 400;
const TREND_TRACK_H = 110;

type Preset = 'thisMonth' | 'last7' | 'lastMonth' | 'last6Months' | 'custom';
const REPORT_PRESETS: Preset[] = ['thisMonth', 'last7', 'lastMonth', 'last6Months', 'custom'];

export default function ReportsScreen() {
  const fabScroll = useFabScroll();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const {
    categories, transactions, debts, gamiyas, transfersStatus, brokenTransactions = [],
    figuresPending = [], loadErrors = [], categoriesReady = true, debtsReady = true,
  } = useData();
  // بند 11: من غير الديون والجمعية السلفة بتتعدّ مصروف — الأرقام مبتظهرش لحد ما يوصلوا. **والعمليات نفسها** (Feature 9
  // بند 1): نفس شرط الرئيسية والميزانية — من غيره التقارير كانت بتقول «0» و«مفيش مصاريف» لحد أول snapshot للعمليات
  const spendLoading = transfersStatus === 'loading' || figuresPending.includes('transactions');
  // العمليات اترفضت (بند 2): رسالة خطأ مكان كل رقم — مش «0» ولا «مفيش مصاريف» (زي كارت الرئيسية)
  const txError = loadErrors.includes('transactions');
  const categoriesFailed = loadErrors.includes('categories');
  // الفئات لسه ما وصلتش: المصروف بفئة مش لاقيين اسمها كان هيتحط في «فئات ممسوحة» ← الأعمدة بتستنى
  const barsLoading = spendLoading || (!categoriesReady && !categoriesFailed);
  // كشف حساب الأشخاص: الديون بس — `debtsReady` مش `transfersStatus` (الجولة الأخيرة): ده الديون والجمعية مع بعض، فالجمعية
  // لسه بتحمّل كانت بتخبّي الأشخاص، والجمعية اترفضت والديون لسه كانت بتقول «مفيش حركة ديون»
  const debtsFailed = loadErrors.includes('debts');
  const debtsLoading = !debtsReady && !debtsFailed;
  // السلفة والجمعية مش مصروف (خطوة 8) — بتتعرف من المعرّفات المتخزّنة جوه الدين والجمعية
  const transfers = useMemo(() => transferTransactionIds(debts, gamiyas), [debts, gamiyas]);
  const { money } = usePrivacy();
  const { categoryColors } = useChartColors();
  const reduceMotion = useReduceMotion();
  // 0 ← 1: كل الأعمدة (الأفقية والزمنية) بتكبر بنفس القيمة. الأرقام والارتفاعات مبتتغيّرش — تحويل scale على الرسم بس
  const grow = useRef(new Animated.Value(1)).current;
  const playedKey = useRef<string | null>(null);
  const [preset, setPreset] = useState<Preset>('thisMonth');
  const [selectedCats, setCatFilter] = useState<string[]>([]);
  // فئة اتمسحت والشاشة مفتوحة تخرج من الفلتر: الرقم كان هيعدّها والشرايح لأ، فالعمود يبقى من غير جزء يوضّحه
  const catFilter = useMemo(() => selectedCats.filter(id => categories.some(c => c.id === id)), [selectedCats, categories]);
  // كارت «صرفت الشهر ده» في الرئيسية بيسجّل طلب واحد (`lib/reportsRequest.ts`) وبيفتح التاب من غير باراميترز: لما التاب
  // ياخد الفوكس (وعند أول فتح) بناخد الطلب مرة واحدة ← «الشهر ده» والفلتر يتمسح. من غير طلب (زيارة عادية، أو تركيب
  // تاني) مفيش أي تغيير في اللي المستخدم اختاره
  useFocusEffect(useCallback(() => {
    const req = takeReportsRequest();
    if (!req) return;
    setPreset(req.preset);
    if (req.clearFilter) setCatFilter([]);
  }, []));
  const [customFrom, setCustomFrom] = useState(todayStr());
  const [customTo, setCustomTo] = useState(todayStr());
  const [pickerFor, setPickerFor] = useState<'from' | 'to' | null>(null);

  // اليوم في الـdeps: لو الشاشة فضلت مفتوحة بعد نص الليل، الفترة والعمود الحالي بيتحرّكوا معاه
  const today = todayStr();
  const range = useMemo(() => {
    if (preset === 'last7') return { from: addDays(today, -6), to: today };
    if (preset === 'lastMonth') {
      const prevMonthDay = addDays(startOfMonth(today), -1);
      return { from: startOfMonth(prevMonthDay), to: endOfMonth(prevMonthDay) };
    }
    if (preset === 'last6Months') return { from: sixMonthsStart(today), to: endOfMonth(today) };
    if (preset === 'custom') {
      const from = customFrom <= customTo ? customFrom : customTo;
      const to = customFrom <= customTo ? customTo : customFrom;
      return { from, to };
    }
    return thisMonthRange(today);
  }, [preset, customFrom, customTo, today]);

  const filtered = useMemo(
    () => transactions.filter(t => t.date >= range.from && t.date <= range.to),
    [transactions, range]
  );
  // `undefined` معناها مفيش فلتر — وساعتها بس الشريحة الممسوحة بتظهر،
  // عشان الرسم والرقم اللي جنبه يفضلوا محسوبين بنفس القاعدة
  const visibleIds = catFilter.length > 0 ? catFilter : undefined;

  const periodExpenses = useMemo(
    () => spendingExpenses(filtered, transfers),
    [filtered, transfers]
  );

  const expenseByCat = useMemo(
    () => buildCategorySpend(periodExpenses, categories, {
      // الشرايح المحايدة (ممسوحة، من غير فئة، فئات تانية) textSecondary مش textMuted: كعمود على surface2 الـMuted
      // كان تحت 3:1 في الثيمين (visual-identity-reviewer) — مش نص، فحد العنصر غير النصي 3:1
      colorFor: id => categoryColors.get(id) || colors.textSecondary,
      deletedColor: colors.textSecondary,
      visibleIds,
      ...(categoriesFailed ? { deletedName: CATEGORY_NAMES_MISSING } : {}),
    }),
    [periodExpenses, categories, categoryColors, colors.textSecondary, visibleIds, categoriesFailed]
  );

  // الرقم البطل من الدالة المشتركة مع كارت الرئيسية (`spendInRange`) — نفس الصفوف ونفس ترتيب الجمع
  const periodExpense = useMemo(
    () => spendInRange(transactions, transfers, range, visibleIds),
    [transactions, transfers, range, visibleIds]
  );

  // الشرايح الزيادة بتتلمّ في شريحة واحدة بلون محايد برّه باليتة الفئات.
  // التفاصيل (وليه اسمها بالعدد) في `buildPieSlices`.
  const pieSlices = useMemo(
    () => buildPieSlices(expenseByCat, colors.textSecondary),
    [expenseByCat, colors.textSecondary]
  );

  // كل المصروف الحقيقي (من غير سلفة وجمعية) على كل التواريخ — للفترة اللي فاتت
  const allSpending = useMemo(() => spendingExpenses(transactions, transfers), [transactions, transfers]);

  const change = useMemo(() => {
    const windows = comparisonWindows(range, today, preset);
    if (!windows) return null;
    const { current, previous } = windows;
    // البسط مصروف الفترة لحد النهارده بس، عشان عملية تاريخها جاي ميبوّظش النسبة
    const curExpense = periodExpenseTotal(
      allSpending.filter(t => t.date >= current.from && t.date <= current.to),
      visibleIds,
    );
    // نفس قاعدة الفترة الحالية بالظبط. قبل كده الفترة السابقة كانت بتتفلتر
    // على الفئات الموجودة حتى وإحنا مش فالتين حاجة، فالمصروف اللي فئته
    // اتمسحت كان بيتشال من فترة واحدة بس — ومقارنة بقاعدتين بتدي نسبة غلط
    const prevExpenses = allSpending
      .filter(t => t.date >= previous.from && t.date <= previous.to);
    const prevExpense = periodExpenseTotal(prevExpenses, visibleIds);
    if (Math.abs(prevExpense) < PIASTRE_EPS) return null;
    // الفرق الخام كمان: النسبة المقرّبة لصفر مش معناها «زي ما هو» (`changeText`)
    return { pct: Math.round(((curExpense - prevExpense) / prevExpense) * 100), diff: curExpense - prevExpense };
  }, [range, today, preset, visibleIds, allSpending]);

  // الأعمدة من الفترة والفئات المختارين ومن نفس صفوف الرقم البطل — `lib/spendTimeline.ts`
  const sliceIds = useMemo(() => visibleIds ? pieSlices.map(s => s.id) : undefined, [visibleIds, pieSlices]);
  const timeline = useMemo(
    () => spendTimeline(periodExpenses, range, today, visibleIds, sliceIds),
    [periodExpenses, range, today, visibleIds, sliceIds]
  );
  const timelineEmpty = timeline.buckets.every(b => b.amount === 0);
  const timelineHasPartial = timeline.buckets.some(b => b.partial);
  // فئة واحدة = عمود بلونها، أكتر من فئة = العمود متقسم بألوانهم، ومن غير فلتر = الإجمالي بلون التطبيق.
  // اللون تبع الفئة مش ترتيبها (`useChartColors`)، فالفلتر مبيغيّرش لون اللي فضل
  const stacked = catFilter.length > 0 && pieSlices.length > 1;
  const columnColor = catFilter.length > 0 && pieSlices.length === 1 ? pieSlices[0].color : colors.accentText;
  // مرة لما الشاشة تتفتح وكل ما الفترة أو الفلتر يتغيّر (وبعد التحميل). من غير حركة مع «تقليل الحركة»
  const growKey = `${range.from}|${range.to}|${catFilter.join(',')}`;
  useEffect(() => {
    if (reduceMotion) { grow.setValue(1); return; }
    // مرة لكل growKey: رجوع التحميل بعد أول مرة مبيعيدش الحركة
    if (playedKey.current === growKey) { grow.setValue(1); return; }
    if (spendLoading) { grow.setValue(0); return; }
    playedKey.current = growKey;
    grow.setValue(0);
    const anim = Animated.timing(grow, { toValue: 1, duration: BAR_GROW_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [growKey, spendLoading, reduceMotion, grow]);
  // ارتفاع العمود بالنقط (من نفس قاعدة ارتفاعه) — للإزاحة اللي بتحاكي النمو من تحت
  const barHeight = (b: TimelineBucket) => Math.max(
    b.share * TREND_TRACK_H, b.amount > 0 ? TREND_TRACK_H * 0.02 : 0,
    b.partial && b.amount > 0 ? 6 : 0,
    stacked && b.segments.length > 1 ? b.segments.length * 4 - 2 + (b.partial ? 4 : 0) : 0,
  );
  const sliceColors = useMemo(() => new Map(pieSlices.map(s => [s.id, s.color])), [pieSlices]);
  const catById = useMemo(() => new Map(categories.map(c => [c.id, c])), [categories]);
  const plainName = (id: string) => categoryLabel(catById.get(id), { icon: false });
  const sliceNames = useMemo(() => new Map(pieSlices.map(s => [s.id, s.name])), [pieSlices]);
  // فوق 6 أعمدة العرض حوالي 36 نقطة: القروش بتصغّر الرقم لحد ما يتقص. الرسم للمقارنة، والرقم بالقرش في الرقم البطل
  const roundColumns = timeline.buckets.length > 6;
  // القارئ مبيشوفش ألوان العمود: نسب مش مبالغ عشان القناع يفضل شغال
  function columnLabel(b: TimelineBucket) {
    const parts = stacked ? b.segments.map(s => {
      const pct = (s.amount / b.amount) * 100;
      return `${sliceNames.get(s.id) ?? ''} ${pct < 1 ? 'أقل من 1' : Math.round(pct)} بالمية`;
    }) : [];
    return [b.spoken, ...(b.partial ? ['مش فترة كاملة'] : []), ...parts].join('، ');
  }

  /**
   * الفئة المؤرشفة مالهاش لازمة في الفلتر إلا لو ليها مصروف في الفترة دي
   * فعلاً — وإلا القايمة بتطول بفئات المستخدم أرشفها خلاص. بنسيبها كمان لو
   * هي مختارة دلوقتي، عشان يقدر يشيلها من الفلتر.
   */
  const chipCategories = useMemo(() => {
    const spent = new Set(periodExpenses.map(t => t.categoryId).filter(Boolean) as string[]);
    return categories.filter(c => !c.archived || spent.has(c.id) || catFilter.includes(c.id));
  }, [categories, periodExpenses, catFilter]);

  function toggleCat(id: string) {
    setCatFilter(f => f.includes(id) ? f.filter(x => x !== id) : [...f, id]);
  }

  // كشف حساب موحّد لكل شخص — مجمّع على الشخص (مش على الاتجاه)، زي كشف حساب بنكي.
  // التجميع بيمر من groupDebtsByPerson عشان جهة الاتصال هي اللي تحدد الشخص،
  // مش تطابق الاسم بالحرف — قبل كده مسافة زايدة في الاسم كانت بتقسم الحساب نصين.
  type PersonSummary = { key: string; personName: string; outFlow: number; inFlow: number; balance: number };
  const personSummaries = useMemo(() => {
    return groupDebtsByPerson(debts)
      .map(group => {
        const s: PersonSummary = { key: group.key, personName: group.displayName, outFlow: 0, inFlow: 0, balance: 0 };
        group.debts.forEach(d => {
          const initDate = d.date || (d.createdAt ? d.createdAt.slice(0, 10) : '');
          const sign = d.direction === 'owed_to_me' ? 1 : -1;

          if (initDate >= range.from && initDate <= range.to) {
            if (d.direction === 'owed_to_me') s.outFlow += d.totalAmount; else s.inFlow += d.totalAmount;
          }
          s.balance += sign * d.totalAmount;

          (d.increases || []).forEach(inc => {
            if (inc.date >= range.from && inc.date <= range.to) {
              if (d.direction === 'owed_to_me') s.outFlow += inc.amount; else s.inFlow += inc.amount;
            }
            s.balance += sign * inc.amount;
          });
          d.payments.forEach(p => {
            if (p.date >= range.from && p.date <= range.to) {
              if (d.direction === 'owed_to_me') s.inFlow += p.amount; else s.outFlow += p.amount;
            }
            s.balance -= sign * p.amount;
          });
        });
        // نص قرش زي كشف الشخص و`isDebtSettled`: كسور الجمع كانت بتطلّع "ليك عنده 0.00"
        s.balance = snapPiastre(s.balance);
        return s;
      })
      .filter(s => s.outFlow > 0 || s.inFlow > 0 || s.balance !== 0);
  }, [debts, range]);

  const changeShown = changeText(change?.pct ?? null, change?.diff ?? 0);
  const changePct = change?.pct ?? null;
  // نفس جملة العمودين (arabic-copy-reviewer): «مفيش مصاريف للفئات دي في الفترة دي» لما فيه فلتر
  const noSpendText = `مفيش مصاريف${catFilter.length > 0 ? ' للفئات دي' : ''} في الفترة دي`;
  const personLabel = (s: PersonSummary) => [
    s.personName,
    s.balance > 0 ? `ليك عنده ${money(s.balance)} جنيه` : s.balance < 0 ? `عليك له ${money(Math.abs(s.balance))} جنيه` : 'متسدد بالكامل',
    `منك ليه ${money(s.outFlow)} جنيه`, `منه ليك ${money(s.inFlow)} جنيه`,
  ].join('، ');

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
    <ScrollView style={styles.scrollArea} contentContainerStyle={styles.content}
      {...fabScroll.scrollProps}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag">
      <ScreenTitle style={styles.screenTitle}>التقارير</ScreenTitle>

      <PeriodChips keys={REPORT_PRESETS} value={preset} onChange={setPreset} testIDPrefix="reports_preset" bleed={space.xxl} />

      {preset === 'custom' && (
        <View style={styles.dateRow}>
          <PressableScale accessibilityRole="button" style={styles.dateBtn} onPress={() => setPickerFor('from')}>
            <Text style={styles.dateBtnText}>من: {dateText(customFrom, today)}</Text>
          </PressableScale>
          <PressableScale accessibilityRole="button" style={styles.dateBtn} onPress={() => setPickerFor('to')}>
            <Text style={styles.dateBtnText}>لحد: {dateText(customTo, today)}</Text>
          </PressableScale>
        </View>
      )}

      {/* دراسة الشكل خطوة 5: رقم بطل واحد (مصروف الفترة) والمقارنة سطر صغير تحته — كانوا كارتين بنفس الوزن */}
      <View testID="reports_hero" style={styles.heroCard}>
        <Text style={styles.metricLabel} accessibilityRole="header">مصروفات الفترة{catFilter.length > 0 ? ' (الفئات المختارة)' : ''}</Text>
        {txError ? (
          <Text testID="reports_tx_error" style={styles.errorText} accessibilityLiveRegion="polite">{TX_LOAD_ERROR}</Text>
        ) : spendLoading ? <SpendLoading testID="reports_period_loading" style={styles.heroLoading} /> : (
          // التقارير برّه نطاق العين (`PrivacyContext`) فالرقم دايمًا ظاهر — الاسم بـ«جنيه» زي باقي الأرقام المقرية
          <HeroAmount unitTestID="reports_hero_unit" style={styles.heroRow} label={`${money(periodExpense)} جنيه`}><Money value={periodExpense} currency={false} fit style={styles.heroValue} /></HeroAmount>
        )}
        {!txError && (
          <View style={styles.changeRow}>
            <Text style={styles.metricLabel}>{previousPeriodLabel(preset)}</Text>
            {spendLoading ? <SpendLoading announce={false} shape="line" style={styles.changeValue} /> : (
              <Text testID="reports_change" accessibilityLabel={changeShown.label}
                style={[styles.changeValue, { color: changePct === null || changePct === 0 ? colors.textSecondary : changePct > 0 ? colors.dangerText : colors.incomeText }]}>
                {changeShown.text}
              </Text>
            )}
          </View>
        )}
      </View>
      {transfersStatus === 'failed' && !txError && <TransfersFailedNote testID="reports_transfers_failed" />}
      {/* بند 7: العمليات البايظة مش محسوبة في أي رقم هنا — نفس سطر بانر الرئيسية */}
      {brokenTransactions.length > 0 && (
        <Text testID="reports_broken_note" style={styles.brokenNote}>{brokenTransactionsBannerText(brokenTransactions.length)}</Text>
      )}

      <Text style={styles.sectionTitle} accessibilityRole="header">توزيع المصاريف حسب الفئة</Text>
      {/* الفلتر مطوي افتراضيًا: السطر بيقول كام فئة مختارة، و«مسح الفلتر» جنبه من غير ما تفتح — الاختيار عمره ما يستخبّى ساكت */}
      <FoldedSection testID="reports_filter" title="فلتر الفئات" count={catFilter.length} showCount={false} alwaysShow
        status={catFilter.length > 0 ? selectedCategoriesPhrase(catFilter.length) : undefined}
        action={catFilter.length > 0 ? { label: 'مسح الفلتر', onPress: () => { setCatFilter([]); AccessibilityInfo.announceForAccessibility(FILTER_CLEARED_ANNOUNCEMENT); }, testID: 'reports_filter_clear' } : undefined}>
      <View style={styles.chipRow}>
        {chipCategories.map(c => {
          const active = catFilter.includes(c.id);
          return (
            <PressableScale {...selectionA11y(active)} key={c.id} testID={`reports_filter_chip_${c.id}`} onPress={() => toggleCat(c.id)}
              style={[styles.chip, quietSelectionStyle(colors, active)]}>
              <View style={styles.chipInner}>
                <CategoryIcon icon={c.icon} size={categoryIconSize.chip} tint={categoryColors.get(c.id)} />
                <Text numberOfLines={1} ellipsizeMode="middle" style={{ color: colors.text, fontSize: typeScale.body, flexShrink: 1 }}>{categoryLabel(c, { icon: false })}</Text>
              </View>
            </PressableScale>
          );
        })}
      </View>
      </FoldedSection>

      {txError ? (
        <Text style={styles.emptyState}>{TX_LOAD_ERROR}</Text>
      ) : barsLoading ? (
        <SpendLoading announce={false} testID="reports_bars_loading" shape="bars" style={styles.emptyState} />
      ) : expenseByCat.length === 0 ? (
        <Text style={styles.emptyState} accessibilityLiveRegion="polite">{noSpendText}</Text>
      ) : (
        <>
          {/* أعمدة أفقية بدل الدائري (ترشيح "جرد رسم التقارير" 2026-10-29 — على فرع، مستني مؤمن): الاسم والمبلغ
              والنسبة في سطر، والعمود تحته بطوله نسبةً لأكبر فئة. نفس الشرايح والألوان (`buildPieSlices`)، من غير اعتمادية */}
          <View testID="reports_bars" style={styles.bars}>
            {barRows(pieSlices, periodExpense).map(c => (
              // الصف مش عنصر واحد لقارئ الشاشة (a11y-architect BLOCKER): كان بيبلع المبلغ وزرار الكشف بتاع Money والعين
              // مقفولة. الاسم، والمبلغ (Money أخ مستقل)، والنسبة — كل واحد محطة، بنفس ترتيب العين
              <View key={c.id} testID={`reports_bar_${c.id}`} style={styles.barRow}>
                <View style={styles.barHead}>
                  {catById.has(c.id) ? (
                    <View style={styles.barNameWrap}>
                      <CategoryIcon icon={catById.get(c.id)!.icon} tint={c.color} />
                      {/* بتلف مع تكبير الخط (a11y) — مش شريحة بطول ثابت، فمفيش numberOfLines */}
                      <Text style={styles.barNameText}>{plainName(c.id)}</Text>
                    </View>
                  ) : <Text style={styles.barName}>{c.name}</Text>}
                  <Money value={c.amount} currency={false} style={styles.barValue} labelPrefix={catById.has(c.id) ? plainName(c.id) : c.name} />
                  <Text style={styles.barPercent} accessibilityLabel={`${c.percent.replace('%', ' بالمية')} من المصروف`}>{c.percent}</Text>
                </View>
                {/* زخرفي: الرقم والنسبة مكتوبين فوقه */}
                <View style={styles.barTrack} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                  <Animated.View style={[styles.barFill, { width: `${Math.max(c.share * 100, c.amount > 0 ? 2 : 0)}%`, backgroundColor: c.color, opacity: grow }]} />
                </View>
              </View>
            ))}
          </View>
        </>
      )}

      <Text style={styles.sectionTitle} accessibilityRole="header">{TIMELINE_TITLE[timeline.unit]}{catFilter.length > 0 ? ' (الفئات المختارة)' : ''}</Text>
      <Text testID="reports_trend_range" style={styles.hintText}>{rangeText(range.from, range.to, today)}</Text>
      {txError ? (
        <Text style={styles.emptyState}>{TX_LOAD_ERROR}</Text>
      ) : spendLoading ? (
        <SpendLoading announce={false} testID="reports_trend_loading" shape="bars" style={styles.emptyState} />
      ) : timelineEmpty ? (
        <Text style={styles.emptyState}>{noSpendText}</Text>
      ) : (
        <>
          {/* الأقدم يمين والأحدث شمال (RTL). العمود زخرفي؛ القارئ بيسمع التاريخ كامل وبعده المبلغ (الشجرة: التاريخ ← المبلغ، و`column-reverse` بيرسم المبلغ فوق) (و"مش فترة كاملة" لو ناقص) — Money أخ مستقل عشان القناع والكشف بتاعه ميتبلعوش (نفس قاعدة الأعمدة الأفقية) */}
          <View testID="reports_trend" style={styles.trendRow}>
            {timeline.buckets.map(b => (
              <View key={b.key} testID={`reports_trend_${b.key}`} style={styles.trendCol}>
                <Text style={styles.trendLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}
                  accessibilityLabel={columnLabel(b)}>{b.label}</Text>
                {b.sublabel !== '' && (
                  <Text style={styles.trendSublabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}
                    importantForAccessibility="no" accessibilityElementsHidden>{b.sublabel}</Text>
                )}
                <View style={styles.trendTrack} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                  <Animated.View style={[
                    styles.trendFill,
                    { height: `${Math.max(b.share * 100, b.amount > 0 ? 2 : 0)}%` },
                    barFrameStyle(b, columnColor),
                    // العمود الناقص ملو بارتفاعه الحقيقي بس أخف وبإطار (مش إطار فاضي بيتقري صفر) — لازم يبان حتى لو صغير
                    b.partial && b.amount > 0 && { minHeight: 6 },
                    // كل جزء 2 + فاصل 2، فالعمود القصير مبيقصّش الأجزاء
                    stacked && b.segments.length > 1 && { minHeight: b.segments.length * 4 - 2 + (b.partial ? 4 : 0) },
                    // scale حوالين المنتصف + إزاحة نص الارتفاع = نمو من تحت من غير `transformOrigin` (مش مضمون مع native driver)
                    { transform: [{ translateY: grow.interpolate({ inputRange: [0, 1], outputRange: [barHeight(b) / 2, 0] }) }, { scaleY: grow }] },
                  ]}>
                    {/* الملو جوه الإطار: الشفافية عليه هو بس، فالإطار بيفضل بلون العمود كامل */}
                    <View style={[styles.trendInner, barFillStyle(b, stacked, columnColor)]}>
                      {stacked && b.segments.map(s => (
                        <View key={s.id} testID={`reports_trend_${b.key}_${s.id}`} style={[styles.trendSegment, { flex: s.amount, backgroundColor: sliceColors.get(s.id) ?? colors.textSecondary }]} />
                      ))}
                    </View>
                  </Animated.View>
                </View>
                {b.future && b.amount === 0
                  ? <Text style={styles.trendValue} accessibilityLabel="لسه ما جاش">—</Text>
                  : <Money value={roundColumns ? Math.round(b.amount) : b.amount} currency={false} fit style={styles.trendValue} labelPrefix={b.spoken} />}
              </View>
            ))}
          </View>
          {/* المفتاح نسخة من أسامي الأعمدة الأفقية اللي فوقه، فالقارئ مش محتاج يسمعها تاني */}
          {stacked && (
            <View testID="reports_trend_legend" style={styles.legend} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              {pieSlices.map(s => (
                <View key={s.id} style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: s.color }]} />
                  <Text numberOfLines={1} style={styles.legendText}>{s.name}</Text>
                </View>
              ))}
            </View>
          )}
          {/* بند 6: فوق 6 أعمدة الرقم على العمود متقرّب للجنيه — مجموعهم ممكن يفرق عن الرقم البطل بقروش */}
          {roundColumns && timeline.buckets.some(b => Math.abs(Math.round(b.amount) - b.amount) > PIASTRE_EPS / 2) && <Text testID="reports_trend_rounded" style={styles.hintText}>{TIMELINE_ROUNDED_NOTE}</Text>}
          {timelineHasPartial && <Text style={styles.hintText}>{TIMELINE_PARTIAL_NOTE}</Text>}
        </>
      )}

      <Text style={styles.sectionTitle} accessibilityRole="header">كشف حساب الأشخاص</Text>
      <Text style={styles.hintText}>دوس على أي شخص تشوف كشف حساب تفصيلي زي كشف البنك</Text>
      {debtsFailed ? (
        <Text testID="reports_people_failed" style={styles.errorText}>{DEBTS_LOAD_FAILED}</Text>
      ) : debtsLoading ? (
        <SpendLoading announce={false} testID="reports_people_loading" shape="bars" style={styles.emptyState} />
      ) : personSummaries.length === 0 ? (
        <Text style={styles.emptyState}>مفيش حركة ديون في الفترة دي</Text>
      ) : (
        personSummaries.map(s => (
          <PressableScale accessibilityRole="button"
            key={s.key}
            testID={`reports_person_${s.key}`}
            // عقدة واحدة: الاسم والرصيد واللي اتحرّك في الفترة (a11y-architect)
            accessibilityLabel={personLabel(s)}
            accessibilityHint="بيفتح كشف حساب الشخص"
            style={styles.personCard}
            onPress={() => router.push({ pathname: '/person-ledger', params: { personKey: s.key } })}>
            <View style={styles.personHead}>
              <Text style={styles.personName}>{s.personName}</Text>
              <Text style={[styles.personBadge, { color: s.balance > 0 ? colors.incomeText : s.balance < 0 ? colors.dangerText : colors.textSecondary }]}>
                {s.balance > 0 ? `ليك عنده ${money(s.balance)}` : s.balance < 0 ? `عليك له ${money(Math.abs(s.balance))}` : 'متسدد بالكامل'}
              </Text>
            </View>
            <View style={styles.personRow}>
              <Text style={styles.personSub}>منك ليه: <Money value={s.outFlow} currency={false} /></Text>
              <Text style={styles.personSub}>منه ليك: <Money value={s.inFlow} currency={false} /></Text>
            </View>
          </PressableScale>
        ))
      )}

      <CalendarPickerModal
        visible={pickerFor !== null}
        value={pickerFor === 'from' ? customFrom : customTo}
        onSelect={(d) => { if (pickerFor === 'from') setCustomFrom(d); else setCustomTo(d); }}
        onClose={() => setPickerFor(null)}
      />
    </ScrollView>
    </View>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    screenTitle: { marginBottom: space.xl },
    container: { flex: 1, backgroundColor: c.bg },
    scrollArea: { flex: 1 },
    content: { padding: space.xxl, paddingBottom: scrollEndPad },
    dateRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: space.sm, marginTop: space.md },
    // نفس زرار التاريخ في الأرشيف (visual-identity-reviewer: كان نفس الزرار بشكلين)
    dateBtn: { flex: 1, backgroundColor: c.surface2, borderWidth: 1.5, borderColor: c.controlEdge, borderRadius: radius.md, paddingHorizontal: space.lg, minHeight: MIN_TOUCH, justifyContent: 'center' },
    dateBtnText: { color: c.text, fontSize: typeScale.body, textAlign: 'center' },
    heroCard: { backgroundColor: c.surface, borderRadius: radius.xl, padding: space.xxxl, marginTop: space.xl, ...cardElevation(c) },
    // "بنحمّل…" مكان الرقم البطل بحجم هادي — بمقاس الرقم كانت جملة "لسه بنحمّل…" بتلف 3 سطور (visual-identity-reviewer)
    heroLoading: { color: c.textSecondary, fontSize: typeScale.body, textAlign: 'right', marginTop: space.sm },
    heroRow: { marginTop: space.xxs },
    errorText: { color: c.dangerText, fontSize: typeScale.body, textAlign: 'right', marginTop: space.sm },
    brokenNote: { color: c.dangerText, fontSize: typeScale.caption, textAlign: 'right', marginTop: space.sm },
    heroValue: { flexShrink: 1, color: c.text, fontSize: typeScale.hero, fontWeight: '700', textAlign: 'right' },
    changeRow: { flexDirection: 'row-reverse', alignItems: 'baseline', gap: space.sm, marginTop: space.sm },
    changeValue: { fontSize: typeScale.body, fontWeight: '700' },
    metricLabel: { color: c.textSecondary, fontSize: typeScale.caption, textAlign: 'right' },
    sectionTitle: { color: c.text, fontSize: typeScale.title, fontWeight: '700', textAlign: 'right', marginTop: space.huge, marginBottom: space.xxs },
    hintText: { color: c.textSecondary, fontSize: typeScale.caption, textAlign: 'right', marginBottom: space.md },
    chipRow: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: space.sm, marginBottom: space.lg },
    chip: { borderWidth: 1.5, borderRadius: radius.md, paddingHorizontal: space.lg, minHeight: MIN_TOUCH, justifyContent: 'center' },
    emptyState: { color: c.textSecondary, fontSize: typeScale.body, textAlign: 'center', paddingVertical: space.xxxl },
    bars: { marginTop: space.sm, gap: space.xl, backgroundColor: c.surface, borderRadius: radius.xl, paddingHorizontal: space.xxl, paddingVertical: space.xxl, ...cardElevation(c) },
    barRow: { gap: space.xs },
    // بيلف مع تكبير الخط بدل ما يقص الاسم (a11y-architect)
    barHead: { flexDirection: 'row-reverse', flexWrap: 'wrap', alignItems: 'baseline', gap: space.sm },
    barName: { flex: 1, minWidth: 120, color: c.text, fontSize: typeScale.body, textAlign: 'right' },
    barNameWrap: { flex: 1, minWidth: 120, flexDirection: 'row-reverse', alignItems: 'center', gap: space.sm },
    barNameText: { flex: 1, color: c.text, fontSize: typeScale.body, textAlign: 'right' },
    chipInner: { flexDirection: 'row-reverse', alignItems: 'center', gap: space.sm },
    barValue: { color: c.text, fontSize: typeScale.body },
    barPercent: { color: c.textSecondary, fontSize: typeScale.caption, minWidth: 36, textAlign: 'left' },
    // العمود بيبدأ من اليمين (RTL)
    barTrack: { height: 6, borderRadius: radius.pill, backgroundColor: c.border, flexDirection: 'row-reverse', overflow: 'hidden' },
    barFill: { height: '100%', borderRadius: radius.pill },
    trendRow: { flexDirection: 'row-reverse', gap: space.xs, marginTop: space.sm, marginBottom: space.xs },
    trendCol: { flex: 1, alignItems: 'center', gap: space.xxs, flexDirection: 'column-reverse' },
    // العمود بيطلع من تحت
    trendTrack: { height: TREND_TRACK_H, width: '70%', justifyContent: 'flex-end', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.surface2 },
    // اللون على العمود نفسه: accentText مش accent — الدهبي الفاتح على surface2 في الثيم الفاتح 1.8:1، تحت 3:1 بتاع الرسوم (a11y-architect).
    // العمود الناقص: إطار بلون العمود كامل + ملو أخف جواه (الشفافية على الملو بس، مش على الإطار)، عشان قصره ميتقريش "صرفت أقل" ولا صفر.
    // الأجزاء من تحت لفوق والأكبر تحت، و2 فاصل بلون المسار بين كل جزء والتاني
    trendFill: { width: '100%', borderTopLeftRadius: radius.xxs, borderTopRightRadius: radius.xxs, overflow: 'hidden' },
    // الفاصل 2 شفاف: بيبان بلون خلفية الشاشة (c.bg) اللي ورا المسار الشفاف (مفيش صندوق)
    trendInner: { flex: 1, flexDirection: 'column-reverse', gap: space.hair },
    trendSegment: { minHeight: 2 },
    // alignSelf: من غيره عرض النص بيتحسب على قده والتصغير مبيشتغلش
    trendLabel: { color: c.textSecondary, opacity: 0.85, fontSize: typeScale.caption, textAlign: 'center', alignSelf: 'stretch' },
    trendSublabel: { color: c.textSecondary, fontSize: typeScale.caption, textAlign: 'center', alignSelf: 'stretch', marginTop: -space.xxs },
    trendValue: { color: c.text, fontSize: typeScale.caption, fontWeight: '700', textAlign: 'center', alignSelf: 'stretch' },
    legend: { flexDirection: 'row-reverse', flexWrap: 'wrap', columnGap: space.lg, rowGap: space.xs, marginTop: space.sm, marginBottom: space.sm },
    legendItem: { flexDirection: 'row-reverse', alignItems: 'center', gap: space.xs, maxWidth: '100%' },
    legendDot: { width: 10, height: 10, borderRadius: radius.pill },
    legendText: { color: c.textSecondary, fontSize: typeScale.caption },
    personCard: { backgroundColor: c.surface, borderRadius: radius.xl, padding: space.xxl, marginBottom: space.sm },
    personHead: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' },
    personName: { color: c.text, fontSize: typeScale.body, fontWeight: '700' },
    personBadge: { fontSize: typeScale.caption, fontWeight: '700' },
    personRow: { flexDirection: 'row-reverse', justifyContent: 'space-between', marginTop: space.sm },
    personSub: { color: c.textSecondary, fontSize: typeScale.caption },
  });
}