import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { takePlanningRequest, type PlanningSection } from '@/lib/planningRequest';
import { StyleSheet, View } from 'react-native';
import { SegmentedControl } from '@/components/SegmentedControl';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BudgetView from '@/components/BudgetView';
import IncomesView from '@/components/IncomesView';
import ShakhbataView from '@/components/ShakhbataView';
import { useTheme, type ThemeColors } from '@/context/ThemeContext';
import { useFabScroll } from '@/context/FabScrollContext';
import { space } from '@/lib/tokens';

type Section = PlanningSection;

export default function PlanningScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [section, setSection] = useState<Section>('budget');
  const { show: showFab } = useFabScroll();
  // التاب الفرعي الجديد بيبدأ من أوله ← الزرار ظاهر (قرار مؤمن 2026-11-16)
  const changeSection = (s: Section) => { showFab(); setSection(s); };
  // بانر الميزانية في الرئيسية بيطلب تاب «الميزانية» (`requestPlanning`) — زيارة عادية من غير طلب مبتغيّرش اختيار المستخدم
  useFocusEffect(useCallback(() => {
    const req = takePlanningRequest();
    if (req) setSection(req);
  }, []));

  return (
    <View style={[styles.container, { paddingTop: insets.top + space.xxl }]}>
      <SegmentedControl style={styles.switcher} value={section} onChange={changeSection} segments={[
        { key: 'budget', label: 'الميزانية', testID: 'planning_tab_budget' },
        { key: 'shakhbata', label: 'توزيع الدخل', testID: 'planning_tab_shakhbata' },
        { key: 'incomes', label: 'دخل ثابت', testID: 'planning_tab_incomes' },
      ]} />

      {section === 'budget' ? <BudgetView /> : section === 'shakhbata' ? <ShakhbataView /> : <IncomesView />}
    </View>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.bg },
    switcher: { marginHorizontal: space.xxl, marginBottom: space.sm },
  });
}
