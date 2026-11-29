import { db } from '@/firebaseConfig';
import { clearFirestore, signInTestUser } from '@/test-utils/emulator';
import { getMockUid, setMockUid } from '@/test-utils/mockAuth';
import { renderDataProvider } from '@/test-utils/renderDataProvider';
import { todayStr } from '@/lib/finance';
import { NO_CONNECTION_DELETE_BLOCK_SUBSCRIPTION, UNCERTAIN_DELETE_BLOCK_SUBSCRIPTION } from '@/lib/archiving';
import { doc, getDocFromServer, runTransaction } from 'firebase/firestore';

/**
 * قرار مؤمن 2026-11-28 («موافق على ترشيحك»): النت يقطع والتطبيق لسه فاكر إنه متصل ← الذرة بتفشل وهي **بتقرا**،
 * وسؤال «وصلت؟» بيفشل هو كمان. قبل كده ده كان «مش متأكدين» (اتشاف على الشاومي، بناء 42) — بس الـcommit مبيتبعتش
 * غير بعد آخر دالة الذرة (`TransactionRunner` في SDK v12)، فالفشل في القراية = أكيد مفيش حاجة اتكتبت ← «مفيش نت».
 * و`uncertain` بيفضل لو الفشل بعد ما الكتابة اتبعتت (آخر اختبارين).
 */
jest.mock('firebase/firestore', () => {
  const actual = jest.requireActual('firebase/firestore');
  return {
    ...actual,
    runTransaction: jest.fn((...args: unknown[]) => (actual.runTransaction as (...a: unknown[]) => unknown)(...args)),
    getDocFromServer: jest.fn((...args: unknown[]) => (actual.getDocFromServer as (...a: unknown[]) => unknown)(...args)),
  };
});

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { uid: require('@/test-utils/mockAuth').getMockUid() } }),
}));

type TxFn = (t: unknown) => Promise<unknown>;
const actualFs = jest.requireActual('firebase/firestore');
const runMock = runTransaction as unknown as jest.Mock;
const serverGetMock = getDocFromServer as unknown as jest.Mock;
const unavailable = () => Object.assign(new Error('unavailable'), { code: 'unavailable' });

/** النت قطع وإحنا بنقرا: كل `t.get` بيفشل، فالدالة مبتوصلش للكتابة أبدًا */
const readsFail = () => runMock.mockImplementationOnce(async (_db: unknown, fn: TxFn) => {
  await fn({ get: async () => { throw unavailable(); } });
});
/** الكتابة اتبعتت فعلاً (الدالة الحقيقية خلصت) وبعدين الرد ضاع */
const landThenFail = () => runMock.mockImplementationOnce(async (_db: unknown, fn: TxFn) => {
  await actualFs.runTransaction(db, fn);
  throw unavailable();
});
/** سؤال «وصلت؟» على السجل نفسه (مش مستند الحساب اللي بيتسأل من مكان تاني) */
const landedChecks = (col: string) => serverGetMock.mock.calls.filter(([ref]) => String((ref as { path?: string }).path ?? '').includes(`/${col}/`)).length;
const serverCheckFails = () => serverGetMock.mockImplementation(async () => { throw unavailable(); });

let harness: Awaited<ReturnType<typeof renderDataProvider>>;
beforeEach(async () => {
  runMock.mockClear();
  serverGetMock.mockReset();
  serverGetMock.mockImplementation((...args: unknown[]) => (actualFs.getDocFromServer as (...a: unknown[]) => unknown)(...args));
  await clearFirestore();
  setMockUid(await signInTestUser());
  harness = await renderDataProvider();
  await harness.waitForReady();
});
afterEach(async () => { await harness.unmount(); });

const userDoc = (...path: string[]) => doc(db, 'users', getMockUid(), ...path);
const onServer = async (...path: string[]) => (await actualFs.getDocFromServer(userDoc(...path))).data() as Record<string, unknown> | undefined;

async function makeSub() {
  const w = harness.api().wallets[0];
  await harness.api().addSubscription({
    name: 'نتفليكس', amount: 200, walletId: w.id, frequency: 'monthly',
    nextDueDate: todayStr(), reminderDaysBefore: 3,
  });
  await harness.waitForData(api => api.subscriptions.length === 1 && api.pendingWrites === 0);
  return harness.api().subscriptions[0].id;
}

it('مسح محفظة والقراية فشلت ← no-connection من غير سؤال السيرفر، والمحفظة لسه موجودة', async () => {
  const w = harness.api().wallets[1];
  readsFail(); serverCheckFails();
  expect(await harness.api().deleteWallet(w.id)).toEqual({ outcome: 'no-connection' });
  expect(landedChecks('wallets')).toBe(0);
  expect(await onServer('wallets', w.id)).toBeTruthy();
});

it('أرشفة محفظة والقراية فشلت ← no-connection، ومش مؤرشفة', async () => {
  const w = harness.api().wallets[1];
  readsFail(); serverCheckFails();
  expect(await harness.api().archiveWallet(w.id, {})).toEqual({ outcome: 'no-connection' });
  expect(landedChecks('wallets')).toBe(0);
  expect((await onServer('wallets', w.id))?.archived).toBeFalsy();
});

it('مسح اشتراك والقراية فشلت ← رسالة «مفيش نت» مش «مش متأكدين»، والاشتراك لسه موجود', async () => {
  const id = await makeSub();
  readsFail(); serverCheckFails();
  expect(await harness.api().deleteSubscription(id)).toEqual({ outcome: 'blocked', ...NO_CONNECTION_DELETE_BLOCK_SUBSCRIPTION });
  expect(landedChecks('subscriptions')).toBe(0);
  expect(await onServer('subscriptions', id)).toBeTruthy();
});

it('مسح محفظة: الكتابة اتبعتت والرد ضاع وسؤال السيرفر فشل ← لسه uncertain', async () => {
  const w = harness.api().wallets[1];
  landThenFail(); serverCheckFails();
  expect(await harness.api().deleteWallet(w.id)).toEqual({ outcome: 'uncertain' });
});

it('مسح اشتراك: الكتابة اتبعتت والرد ضاع وسؤال السيرفر فشل ← لسه «مش متأكدين»', async () => {
  const id = await makeSub();
  landThenFail(); serverCheckFails();
  expect(await harness.api().deleteSubscription(id)).toEqual({ outcome: 'blocked', ...UNCERTAIN_DELETE_BLOCK_SUBSCRIPTION });
});
