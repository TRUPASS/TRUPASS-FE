import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PROMPTS } from '@/shared/sample/data';
import { EXAMPLES, examplePrompts } from '@/shared/sample/examples';
import { Services } from './Services';

// 이 파일에서 보여 줄 예시 벌을 미리 정해 둔다 (무작위에 흔들리지 않게). 아홉째 벌 = 다낭
const DANANG = EXAMPLES[8]!;
examplePrompts(() => 0.85, { getItem: () => null, setItem: () => {} });

it('고른 예시 한 벌을 세 입력칸과 칩에 보여 주고, 칩을 누르면 그 칸에 채운다', async () => {
  const { container } = render(<Services onSubmit={() => {}} />);

  for (const [i, kind] of (['flight', 'stay', 'exp'] as const).entries()) {
    const pane = within(container.querySelector<HTMLElement>(`.svc-pane[data-i="${i}"]`)!);
    const input = pane.getByRole('textbox', { name: PROMPTS[i]!.q });

    expect(input).toHaveAttribute('placeholder', DANANG[kind].ph);
    expect(pane.getAllByRole('button').map((b) => b.textContent)).toEqual(
      expect.arrayContaining(DANANG[kind].egs),
    );
    // 다른 벌(도쿄)의 칩은 없다
    expect(screen.queryByRole('button', { name: PROMPTS[i]!.egs[0] })).toBeNull();

    await userEvent.click(pane.getByRole('button', { name: DANANG[kind].egs[2] }));
    expect(input).toHaveValue(DANANG[kind].egs[2]);
  }
});
