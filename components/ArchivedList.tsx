import { useTheme, type ThemeColors } from '@/context/ThemeContext';
import { useMemo } from 'react';
import FoldedSection from '@/components/FoldedSection';
import { MIN_TOUCH, typeScale, space } from '@/lib/tokens';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { PressableScale } from '@/components/PressableScale';

/**
 * بيتقال لقارئ الشاشة لحظة الدوسة على «رجّعها» في التأكيد (a11y-architect، الميزة 10): الصف بيختفي من القسم والتركيز
 * بيضيع. الكتابة بتتبعت من غير انتظار السيرفر (`track`)، فده مش تأكيد من السيرفر — لو فشلت، رسالة الكتابة بتقول
 */
export const restoredAnnouncement = (name: string) => `رجعت ${name}`;

/**
 * قسم المؤرشف — مطوي افتراضيًا. المستخدم أرشفها عشان تختفي، فلو فتحناها
 * على طول كنا رجّعنا نفس الزحمة اللي هرب منها. العنوان بيقول العدد عشان
 * يعرف إن فيه حاجة هناك أصلاً من غير ما يفتح.
 */
export default function ArchivedList({ title, items, onRestore }: {
  title: string;
  items: { id: string; name: string }[];
  onRestore: (id: string, name: string) => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <FoldedSection framed title={title} count={items.length}>
      {items.map(item => (
        <View key={item.id} style={styles.row}>
          <Text style={styles.name}>{item.name}</Text>
          <PressableScale onPress={() => onRestore(item.id, item.name)} style={styles.restoreBtn}
            accessibilityRole="button" accessibilityLabel={`رجّعها: ${item.name}`}>
            <Text style={styles.restore}>رجّعها</Text>
          </PressableScale>
        </View>
      ))}
    </FoldedSection>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingVertical: space.md, borderTopWidth: 1, borderTopColor: c.border },
    name: { color: c.textSecondary, fontSize: typeScale.body, textAlign: 'right' },
    restoreBtn: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, justifyContent: 'center', alignItems: 'center' },
    restore: { color: c.accentText, fontSize: typeScale.caption, fontWeight: '700' },
  });
}
