import React from 'react';
import fs from 'fs';
import path from 'path';
import { AccessibilityInfo, Text } from 'react-native';
import { render, act } from '@testing-library/react-native';
import { CardTransition } from '@/components/CardTransition';

const transitionProps = (el: any) => ({
  entering: el.props.entering,
  exiting: el.props.exiting,
  layout: el.props.layout,
});

describe('CardTransition', () => {
  afterEach(() => jest.restoreAllMocks());

  it('بالحركة: بيعرض الأولاد وبيمرّر entering/exiting/layout', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    const { getByTestId, getByText } = await render(
      <CardTransition testID="c"><Text>محتوى</Text></CardTransition>,
    );
    await act(async () => {});
    expect(getByText('محتوى')).toBeTruthy();
    const p = transitionProps(getByTestId('c'));
    expect(p.entering).toBeTruthy();
    expect(p.exiting).toBeTruthy();
    expect(p.layout).toBeTruthy();
  });

  it('تقليل الحركة: مفيش ولا واحدة منهم', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const { getByTestId } = await render(<CardTransition testID="c" />);
    await act(async () => {});
    const p = transitionProps(getByTestId('c'));
    expect(p.entering).toBeUndefined();
    expect(p.exiting).toBeUndefined();
    expect(p.layout).toBeUndefined();
  });

  // react-reviewer MEDIUM: `entering` بيتقري لحظة التركيب — لو اتعرض قبل رد النظام، اللي مفعّل «تقليل الحركة» كان هيشوفه
  it('النظام لسه ما ردّش: من غير حركة في أول رسمة', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockReturnValue(new Promise<boolean>(() => {}));
    const { getByTestId } = await render(<CardTransition testID="c" />);
    expect(transitionProps(getByTestId('c')).entering).toBeUndefined();
  });
});

describe('جرد: الكروت والبانرات بتتحرّك', () => {
  const root = path.resolve(__dirname, '../..');
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
  const cases: [string, string, string][] = [
    ['components/ChargeHomeCards.tsx', 'charge_card_${p.id}', 'charge_card_'],
    ['components/ChargeHomeCards.tsx', 'charge_notice_', 'charge_notice_'],
    ['components/IncomeHomeCards.tsx', 'income_card_${inc.id}', 'income_card_'],
    ['components/IncomeHomeCards.tsx', 'income_notice_', 'income_notice_'],
    ['app/(tabs)/index.tsx', 'home_banner_offline"', 'home_banner_offline'],
    ['app/(tabs)/index.tsx', 'home_banner_stale"', 'home_banner_stale'],
    // باقي بانرات الرئيسية (visual-identity-reviewer MEDIUM): من غيرها اللي تحت البانر المتحرك كان بيتنطط بعد الحركة
    ['app/(tabs)/index.tsx', 'home_banner_delete_pending"', 'home_banner_delete_pending'],
    ['app/(tabs)/index.tsx', 'home_banner_cold"', 'home_banner_cold'],
    ['app/(tabs)/index.tsx', 'home_outbox_line"', 'home_outbox_line'],
    ['app/(tabs)/index.tsx', 'home_banner_broken_tx"', 'home_banner_broken_tx'],
    ['app/(tabs)/index.tsx', 'home_banner_broken_wallet_${w.id}', 'home_banner_broken_wallet_'],
    ['components/PendingSheet.tsx', 'home_pending_row"', 'home_pending_row'],
  ];
  // اللي مالهوش testID على نفس سطر الغلاف: `<CardTransition>` لازم يبقى السطر اللي قبل العنصر على طول
  const wrapped: [string, RegExp, number][] = [
    ['app/(tabs)/index.tsx', /<CardTransition>\s*\n\s*<MonthSummaryCard/g, 1],
    ['components/AttentionSheet.tsx', /<CardTransition>\s*\n\s*(<View testID=\{LINE_TEST_ID\}|<PressableScale\s*\n\s*testID=\{LINE_TEST_ID\})/g, 2],
  ];
  it.each(wrapped)('%s — ملفوف (%s)', (file, re, count) => {
    expect(read(file).match(re)?.length ?? 0).toBe(count);
  });
  it.each(cases)('%s — %s', (file, needle, label) => {
    const lines = read(file).split('\n');
    const line = lines.find((l) => l.includes(`testID=`) && l.includes(needle) && /<(CardTransition|View)\b/.test(l));
    expect(line).toBeDefined();
    expect(`${label}: ${line}`).toMatch(/<CardTransition\b/);
  });
});

describe('LayoutShift — آخر العمليات بيطلع براحة (تداخل اتشاف على الشاومي، 1.0.0.039)', () => {
  afterEach(() => jest.restoreAllMocks());
  const { LayoutShift } = require('@/components/CardTransition');

  it('بالحركة: layout بس، من غير ظهور/اختفاء', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    const { getByTestId } = await render(<LayoutShift testID="s" />);
    await act(async () => {});
    const p = transitionProps(getByTestId('s'));
    expect(p.layout).toBeTruthy();
    expect(p.entering).toBeUndefined();
    expect(p.exiting).toBeUndefined();
  });

  it('تقليل الحركة: ولا حاجة', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const { getByTestId } = await render(<LayoutShift testID="s" />);
    await act(async () => {});
    expect(transitionProps(getByTestId('s')).layout).toBeUndefined();
  });

  it('جرد: عنوان «آخر العمليات» جوه LayoutShift', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../app/(tabs)/index.tsx'), 'utf8');
    expect(src).toMatch(/<LayoutShift>\s*\n\s*<Text testID="home_recent_title"/);
  });
});
