/**
 * 유효한 결제 권한이 있어도 건너뛰지 않고 다시 등록하게 하는 이동 상태(history state).
 * 결제 확인에서 한도 · 허용 항목 때문에 막혔을 때 붙인다. 주소에는 남기지 않는다.
 */
export const MANDATE_AGAIN = { mandateAgain: true } as const;

export const wantsMandateAgain = (state: unknown) =>
  typeof state === 'object' && state !== null && 'mandateAgain' in state;
