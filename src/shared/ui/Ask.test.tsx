import { act, screen, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { clearOnSignOut } from '@/app/clearOnSignOut';
import { session } from '@/shared/auth/session';
import { prompts } from '@/shared/lib/prompts';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { Ask, type AskPrompt } from './Ask';

const OTHER = { sub: 'other', email: 'other@example.com', name: '다음 사람' };
const ask = (k: AskPrompt['k'], l: string): AskPrompt => ({
  k,
  l,
  icon: 'plane',
  ph: '예시',
  v: '시안의 문장',
  egs: [],
});

function open(filled = false) {
  render(
    <>
      <Ask prompt={ask('flight', '항공')} filled={filled} onSubmit={() => {}} />
      <Ask prompt={ask('stay', '숙소')} filled={filled} onSubmit={() => {}} />
    </>,
  );
}
const box = (name: string) => screen.getByRole('textbox', { name });

beforeEach(() => {
  const stop = clearOnSignOut(new QueryClient());
  onTestFinished(() => {
    stop();
    for (const k of ['flight', 'stay', 'exp'] as const) prompts.put(k, '');
  });
});

describe('문장 검색 상자', () => {
  it('떠 있는 동안 로그아웃하면 적던 칸을 비운다. 비운 뒤에는 새로 적을 수 있다', async () => {
    signInMock();
    open();
    await userEvent.type(box('항공'), '부산에서 오사카 ');
    expect(box('항공')).toHaveValue('부산에서 오사카 ');

    act(() => session.end('signed-out'));
    expect(box('항공')).toHaveValue('');

    await userEvent.type(box('항공'), '김포에서 제주');
    expect(box('항공')).toHaveValue('김포에서 제주');
    expect(prompts.get().flight).toBe('김포에서 제주');
  });

  it('로그인이 만료되면 그대로 두고, 다른 사람이 로그인하면 앞 사람의 칸만 비운다', async () => {
    signInMock();
    open();
    await userEvent.type(box('항공'), '부산에서 오사카');
    await userEvent.type(box('숙소'), '난바역 근처');
    act(() => session.end('expired'));
    expect(box('항공')).toHaveValue('부산에서 오사카');

    // 만료된 뒤 로그인하지 않고 숙소 문장만 새로 적었다
    await userEvent.clear(box('숙소'));
    await userEvent.type(box('숙소'), '우에노역 근처');
    act(() => {
      signInMockElsewhere(OTHER);
    });

    expect(box('항공')).toHaveValue('');
    expect(box('숙소')).toHaveValue('우에노역 근처');
  });

  it('손님이 직접 지운 칸은 비어 있고, 로그인 없이 볼 때 채워 둔 시안의 문장은 그대로 둔다', async () => {
    open(true);
    expect(box('숙소')).toHaveValue('시안의 문장');
    await userEvent.clear(box('항공'));

    expect(box('항공')).toHaveValue('');
    expect(box('숙소')).toHaveValue('시안의 문장');
  });
});
