import { useNotice } from '@/components/NoticeProvider';
import { useAuth } from '@/context/AuthContext';
import { useTheme, type ThemeColors } from '@/context/ThemeContext';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import { GOOGLE_ANDROID_CLIENT_ID, GOOGLE_REVERSED_SCHEME, GOOGLE_WEB_CLIENT_ID } from '@/lib/googleAuthConfig';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/components/AppText';
import { glyphSize, radius, space, typeScale } from '@/lib/tokens';
import { reportAtomicFailure } from '@/lib/atomicFailure';
import { PressableScale } from '@/components/PressableScale';

WebBrowser.maybeCompleteAuthSession();

export const RESET_LABEL = 'نسيت الباسورد؟';
export const RESET_NEEDS_EMAIL = 'اكتب إيميلك الأول، وبعدين دوس "نسيت الباسورد؟"';
export const RESET_TITLE = 'راجع إيميلك';
/** مبتأكدش إن الحساب موجود (arabic-copy-reviewer، الميزة 11) — «بعتنا» كانت بتأكّد حاجة إحنا مخبّينها عن قصد */
export function resetSentBody(email: string) {
  return `لو فيه حساب على ${email}، هيوصله رابط تغيّر منه الباسورد. لو ملقتهوش في الوارد، بصّ في الـSpam.`;
}
/** كل فشل جوجل بجملة واحدة (arabic-copy-reviewer)؛ النت بجملته من `mapError` */
export const GOOGLE_FAILED = 'مقدرناش ندخلك بجوجل. جرّب تاني';
/**
 * جوجل مبتقولش "الإيميل ده مش موجود" عن قصد (عشان محدش يعرف مين مسجّل
 * ومين لأ)، وفايربيز بقت بتعمل نفس الحاجة. فالرسالة دي مبتأكدش إن الحساب
 * موجود — بتقول إننا بعتنا لو كان موجود، وخلاص.
 */
export const RESET_GOOGLE_HINT =
  'ولو انت سجّلت بجوجل من الأول، مش هيوصلك حاجة — ادخل بزرار جوجل فوق على طول.';


export default function AuthScreen() {
  const { colors } = useTheme();
  const notice = useNotice();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { signIn, signUp, signInWithGoogleCredential, resetPassword } = useAuth();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  // جوجل بتطلب شرطة واحدة بعد النقطتين في الصيغة دي (scheme:/path مش scheme://path)
  const redirectUri = useMemo(
    () => `${GOOGLE_REVERSED_SCHEME}:/oauth2redirect`,
    []
  );

  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    androidClientId: GOOGLE_ANDROID_CLIENT_ID,
    redirectUri,
  });

  useEffect(() => {
    (async () => {
      if (response?.type === 'success') {
        const idToken = response.params?.id_token;
        // نجاح من غير توكن = فشل (الميزة 11، بند 10) — كان بيتبلع والزرار ميعملش حاجة
        if (!idToken) { reportAtomicFailure('فتح جوجل', { code: 'missing-id-token' }); setError(GOOGLE_FAILED); return; }
        setGoogleBusy(true);
        try {
          await signInWithGoogleCredential(idToken);
        } catch (e: any) {
          // كود فايربيز بيعدّي على mapError (النت، الحساب متوقف…)، وSentry بالكود بس
          reportAtomicFailure('دخول جوجل', e);
          const msg = mapError(e?.code);
          setError(msg === GENERIC_ERROR ? GOOGLE_FAILED : msg);
        } finally {
          setGoogleBusy(false);
        }
      } else if (response?.type === 'error') {
        reportAtomicFailure('فتح جوجل', { code: typeof response.error?.code === 'string' ? response.error.code : 'unknown' });
        setError(GOOGLE_FAILED);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- يتشغّل لما response يتغيّر بس؛ signInWithGoogleCredential بتتعمل من جديد كل render وإضافتها كانت هتكرر تسجيل الدخول
  }, [response]);

  /** فتح صفحة جوجل — رميتها كانت unhandled، والزرار شغال قبل ما الطلب يجهز (بند 10) */
  async function openGoogle() {
    if (!request || googleBusy) return;
    setError('');
    try { await promptAsync(); }
    catch (e) { reportAtomicFailure('فتح جوجل', e); setError(GOOGLE_FAILED); }
  }

  async function handleSubmit() {
    setError('');
    if (!email.trim() || !password.trim() || (mode === 'signup' && !name.trim())) {
      setError('لازم تكتب كل الحقول');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        await signIn(email.trim(), password);
      } else {
        await signUp(email.trim(), password, name.trim());
      }
    } catch (e: any) {
      setError(mapError(e.code));
    } finally {
      setBusy(false);
    }
  }

  /**
   * الرابط ده هو الطرف التاني لمخرج "نسيت الكود؟" في شاشة القفل: هناك
   * بنخرّج المستخدم من حسابه وبنفترض إنه يقدر يدخل تاني. من غير ده، اللي
   * نسي كود القفل **و**باسورد حسابه مكانش ليه أي طريق يرجع لفلوسه.
   */
  async function handleReset() {
    setError('');
    const target = email.trim();
    if (!target) { setError(RESET_NEEDS_EMAIL); return; }
    setResetBusy(true);
    try {
      await resetPassword(target);
      notice(RESET_TITLE, `${resetSentBody(target)} ${RESET_GOOGLE_HINT}`);
    } catch (e: any) {
      // `auth/user-not-found` بيتعامل **زي النجاح** عن قصد: لو فرّقنا بين
      // "الإيميل ده عنده حساب" و"لأ"، أي حد يقدر يعرف مين مسجّل عندنا بإنه
      // يجرب إيميلات ويقرا الفرق. فايربيز نفسها بقت بتخفي الفرق ده لما
      // حماية التعداد تكون مفعّلة، بس مش بنعتمد على إعداد في الكونسول
      // لوحده — الكود بيقفلها كمان.
      if (e?.code === 'auth/user-not-found') {
        notice(RESET_TITLE, `${resetSentBody(target)} ${RESET_GOOGLE_HINT}`);
      } else {
        setError(mapError(e?.code));
      }
    } finally {
      setResetBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
      <Text style={styles.title}>نقطة</Text>
      <Text style={styles.tagline}>نقطة على السطر</Text>
      <Text style={styles.subtitle}>{mode === 'login' ? 'سجّل دخولك' : 'اعمل حسابك'}</Text>

      <PressableScale testID="auth_google_button" accessibilityRole="button" style={[styles.googleBtn, !request && { opacity: 0.6 }]}
        onPress={openGoogle} disabled={googleBusy || !request} accessibilityState={{ disabled: googleBusy || !request, busy: googleBusy }}>
        {googleBusy ? <ActivityIndicator color={colors.text} /> : (
          <Text style={{ color: colors.text, fontWeight: '600', fontSize: typeScale.body }}>تسجيل الدخول بحساب جوجل</Text>
        )}
      </PressableScale>

      <View style={styles.dividerRow}>
        <View style={styles.dividerLine} />
        <Text style={styles.dividerText}>أو</Text>
        <View style={styles.dividerLine} />
      </View>

      {mode === 'signup' && (
        <TextInput testID="auth_name_input" style={styles.input} placeholder="الاسم" placeholderTextColor={colors.textSecondary}
          value={name} onChangeText={setName} textAlign="right" />
      )}
      <TextInput testID="auth_email_input" style={styles.input} placeholder="الإيميل" placeholderTextColor={colors.textSecondary}
        value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" textAlign="right" />
      <TextInput testID="auth_password_input" style={styles.input} placeholder="الباسورد" placeholderTextColor={colors.textSecondary}
        value={password} onChangeText={setPassword} secureTextEntry textAlign="right" />

      {!!error && <Text style={styles.error}>{error}</Text>}

      <PressableScale accessibilityRole="button" testID="auth_submit_button" style={styles.button} onPress={handleSubmit} disabled={busy}>
        {busy ? <ActivityIndicator color={colors.onAccent} /> : (
          <Text style={styles.buttonText}>{mode === 'login' ? 'دخول' : 'إنشاء حساب'}</Text>
        )}
      </PressableScale>

      {mode === 'login' && (
        <PressableScale hitSlop={{ top: 12, bottom: 6 }} accessibilityRole="button" testID="auth_reset_button" onPress={handleReset} disabled={resetBusy}>
          <Text style={[styles.resetText, resetBusy && { opacity: 0.6 }]}>
            {resetBusy ? 'بنبعت…' : RESET_LABEL}
          </Text>
        </PressableScale>
      )}

      <PressableScale testID="auth_switch_mode" hitSlop={{ top: 12, bottom: 12 }} accessibilityRole="button" onPress={() => { setError(''); setMode(mode === 'login' ? 'signup' : 'login'); }}>
        <Text style={styles.switchText}>
          {mode === 'login' ? 'لسه معندكش حساب؟ سجّل واحد' : 'عندك حساب؟ سجّل دخول'}
        </Text>
      </PressableScale>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const GENERIC_ERROR = 'حصل خطأ، جرّب تاني';

/** كود فايربيز ← جملة (الميزة 11، بند 10: الأكواد اللي كانت بتطلع «حصل خطأ» من غير سبب) */
export function mapError(code: string) {
  switch (code) {
    case 'auth/invalid-email': return 'الإيميل مش صحيح';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-login-credentials':
    case 'auth/invalid-credential': return 'الإيميل أو الباسورد غلط';
    case 'auth/email-already-in-use': return 'الإيميل ده مستخدم قبل كده. لو سجّلت بجوجل، ادخل بزرار جوجل.';
    case 'auth/user-disabled': return 'الحساب ده متوقف، ومينفعش تدخل بيه.';
    case 'auth/account-exists-with-different-credential': return 'فيه حساب بالإيميل ده متسجّل بطريقة تانية. ادخل بالطريقة اللي سجّلت بيها أول مرة.';
    case 'auth/operation-not-allowed': return 'الطريقة دي مش متاحة دلوقتي. جرّب تاني بعد شوية أو بطريقة تانية.';
    case 'auth/weak-password': return 'الباسورد لازم يكون 6 حروف/أرقام على الأقل';
    case 'auth/missing-email': return 'اكتب إيميلك الأول';
    case 'auth/too-many-requests': return 'جرّبت كتير أوي. استنى شوية وجرّب تاني';
    case 'auth/network-request-failed': return 'مفيش نت. وصّل النت وجرّب تاني';
    default: return GENERIC_ERROR;
  }
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    flex: { flex: 1, backgroundColor: c.bg },
    container: { flexGrow: 1, backgroundColor: c.bg, justifyContent: 'center', paddingHorizontal: space.huge, paddingVertical: 40, gap: space.lg },
    title: { color: c.accentText, fontSize: glyphSize.logo, fontWeight: '700', textAlign: 'center', marginBottom: space.hair },
    tagline: { color: c.textSecondary, fontSize: typeScale.body, textAlign: 'center', marginBottom: 18 },
    subtitle: { color: c.textSecondary, fontSize: typeScale.body, textAlign: 'center', marginBottom: space.xxs },
    googleBtn: { backgroundColor: c.surface2, borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, paddingVertical: 13, alignItems: 'center', marginTop: space.md },
    dividerRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginVertical: space.xxs },
    dividerLine: { flex: 1, height: 1, backgroundColor: c.border },
    dividerText: { color: c.textMuted, fontSize: typeScale.caption },
    input: { backgroundColor: c.surface2, borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, color: c.text, paddingHorizontal: space.xl, paddingVertical: space.lg, fontSize: typeScale.body },
    error: { color: c.dangerText, fontSize: typeScale.body, textAlign: 'center' },
    button: { backgroundColor: c.accent, borderRadius: radius.md, paddingVertical: space.xl, alignItems: 'center', marginTop: space.sm },
    buttonText: { color: c.onAccent, fontSize: typeScale.body, fontWeight: '700' },
    resetText: { color: c.textSecondary, fontSize: typeScale.body, textAlign: 'center', marginTop: space.lg, textDecorationLine: 'underline' },
    switchText: { color: c.textSecondary, fontSize: typeScale.body, textAlign: 'center', marginTop: space.xl },
  });
}
