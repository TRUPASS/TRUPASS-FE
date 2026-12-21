import { render } from '@testing-library/react';
import { Modal } from './Modal';

describe('Modal', () => {
  it('창이 여럿이면 바탕 스크롤 잠금은 마지막 창이 닫힐 때만 푼다', () => {
    const root = document.documentElement;
    const first = render(<Modal title="첫 창">내용</Modal>);
    const second = render(<Modal title="둘째 창">내용</Modal>);
    expect(root).toHaveClass('mdl-open');

    second.unmount();
    expect(root).toHaveClass('mdl-open');

    first.unmount();
    expect(root).not.toHaveClass('mdl-open');
  });
});
