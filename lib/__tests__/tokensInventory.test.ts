import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';

/**
 * جرد التوكنز (موجة البريميم 2 — الدفعة الأخيرة): التطبيق كله (`app/**` و`components/**`، ملفات `.tsx`)
 * مفيش فيه `fontSize` ولا `borderRadius` ولا `lineHeight` برقم حرفي — المقاسات من `typeScale` و`radius` و`glyphSize` و`leading`
 * في `lib/tokens.ts`. المسح تلقائي، فأي ملف جديد بيتفحص من غير ما حد يضيفه لقايمة.
 */
const root = join(__dirname, '..', '..');

/** استثناءات صريحة (ملف ← السبب). فاضية دلوقتي: `HeroAmount`/`Money` مفيهمش أرقام حرفية أصلاً، و`tabLabelStyle` في `lib/`. */
const ALLOWLIST: Record<string, string> = {};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === '__tests__' ? [] : walk(p);
    return p.endsWith('.tsx') ? [relative(root, p).split('\\').join('/')] : [];
  });
}

const FILES = [...walk(join(root, 'app')), ...walk(join(root, 'components'))].filter((f) => !(f in ALLOWLIST));

const SPACING_LITERAL =
  /\b(?:padding|margin)(?:Horizontal|Vertical|Top|Bottom|Left|Right|Start|End)?:\s*-?\d+(?![\d.])|\b(?:gap|rowGap|columnGap):\s*-?\d+(?![\d.])/g;

/**
 * أرقام مسافات برّه المقاس، متسابة عن قصد لحد ما تتشاف على الموبايل (تقريبها 1–4 بكسل بيغيّر الشكل).
 * لوحة أرقام القفل (18/22/28) هندستها لوحدها؛ الباقي إزاحات سطر صغيرة أو زرار جوجل/الخانة الصغيرة.
 * القايمة دي بتصغر بس: رقم جديد برّه المقاس بيوقّع الاختبار.
 */
const OFF_SCALE: Record<string, string[]> = {
  'app/(auth)/index.tsx': ['marginBottom:18', 'paddingVertical:13', 'paddingVertical:40'],
  'app/(tabs)/index.tsx': ['paddingHorizontal:28'],
  'app/settings-screens/about.tsx': ['padding:18'],
  'app/settings-screens/delete-account.tsx': ['marginTop:18'],
  'app/settings-screens/notifications.tsx': ['marginTop:18', 'marginTop:3'],
  'app/settings-screens/wallets.tsx': ['marginBottom:3', 'paddingVertical:7'],
  'app/user-guide.tsx': ['marginTop:1'],
  'components/BudgetView.tsx': ['marginTop:-8'],
  'components/ContactPickerModal.tsx': ['marginTop:3'],
  'components/LockScreen.tsx': [
    'gap:18', 'gap:18', 'gap:22', 'marginBottom:18', 'marginBottom:18', 'marginBottom:18', 'marginBottom:28', 'paddingVertical:15',
  ],
};

it('المسح لاقى ملفات', () => {
  expect(FILES.length).toBeGreaterThan(50);
});

describe.each(FILES)('%s', (file) => {
  const src = readFileSync(join(root, file), 'utf8');
  it('مفيش fontSize حرفي', () => {
    expect(src.match(/fontSize:\s*[0-9]/g)).toBeNull();
  });
  it('مفيش borderRadius حرفي', () => {
    expect(src.match(/borderRadius:\s*[0-9]/g)).toBeNull();
  });
  it('مفيش lineHeight حرفي', () => {
    expect(src.match(/lineHeight:\s*[0-9]/g)).toBeNull();
  });
  // المسافات (9.5-6b): أي رقم في المقاس لازم يتكتب باسمه (`space.*`، `scrollEndPad`، `fabClearance`)، و0 مسموح.
  // الأرقام اللي برّه المقاس متسجّلة بالعدد في `OFF_SCALE` — تقريبها بيغيّر الشكل فبيستنى عين على الموبايل.
  it('مفيش مسافة حرفية غير المسجّلة', () => {
    const found = (src.match(SPACING_LITERAL) ?? [])
      .map((m) => m.replace(/:\s*/, ':'))
      .filter((m) => !m.endsWith(':0'));
    expect(found.sort()).toEqual([...(OFF_SCALE[file] ?? [])].sort());
  });
  // نفس القاعدة على الحساب: `insets.top + 16` ← `insets.top + space.xxl`
  it('مفيش رقم حرفي في حساب مسافة', () => {
    expect(src.match(/\b(?:padding|margin|gap)[A-Za-z]*:\s*[A-Za-z_.]+\s*[+-]\s*\d+(?![\d.])/g)).toBeNull();
  });
  // درجة السطر من نفس مقاس الخط اللي جنبها: `leading.caption` مع `typeScale.caption`، و`leading.body` مع
  // `typeScale.body` (أو `font.subtitle` = 14). الأوسع (`loose`) لجملة الترحيب بس.
  it('درجة السطر مطابقة لمقاس الخط', () => {
    const bad = src.split('\n').filter((l) =>
      (/lineHeight: leading\.caption/.test(l) && !/typeScale\.caption/.test(l)) ||
      (/lineHeight: leading\.body/.test(l) && !/typeScale\.body|font\.subtitle/.test(l)) ||
      (/lineHeight: leading\.loose/.test(l) && file !== 'components/OnboardingScreen.tsx'));
    expect(bad).toEqual([]);
  });
});
