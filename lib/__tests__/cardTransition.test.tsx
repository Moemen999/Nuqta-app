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
  ];
  it.each(cases)('%s — %s', (file, needle, label) => {
    const lines = read(file).split('\n');
    const line = lines.find((l) => l.includes(`testID=`) && l.includes(needle) && /<(CardTransition|View)\b/.test(l));
    expect(line).toBeDefined();
    expect(`${label}: ${line}`).toMatch(/<CardTransition\b/);
  });
});
