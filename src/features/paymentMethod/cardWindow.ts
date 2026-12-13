// PG 카드 등록창(빌링 인증)을 열고, 등록창이 붙여 돌려보낸 주소를 읽는다.
// 주소에 실려 온 인증 키 · 고객 키는 저장하지 않고, 읽은 뒤 주소에서 바로 지운다 (withoutCardKeys).
import { routes } from '@/app/routes';
import type { CardRegistration } from '@/shared/api/paymentMethod';
import { env } from '@/shared/lib/env';
import { openCardWindow } from '@/shared/lib/toss';

/** 등록창에서 돌아온 주소라는 표시. success(카드 확인을 마쳤다) · fail(마치지 못했다) */
const RETURN_PARAM = 'card';
const KEY_PARAMS = ['authKey', 'customerKey'];
/** 등록창이 주소에 붙이는 값 (우리가 붙인 표시 포함) */
const WINDOW_PARAMS = [RETURN_PARAM, ...KEY_PARAMS, 'code', 'message'];

/** 등록창에서 사용자가 그만뒀을 때의 코드 (PC 창을 닫음 · 실패 주소로 돌아옴) */
const CANCEL_CODES = ['USER_CANCEL', 'PAY_PROCESS_CANCELED'];

export type CardWindowReturn =
  { status: 'success'; registration: CardRegistration } | { status: 'fail'; code: string | null };

/** 등록창을 열지 못했거나 닫았을 때 던져진 에러의 코드 */
export function cardWindowErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  return typeof error.code === 'string' ? error.code : null;
}

export const isCardWindowCancel = (code: string | null) =>
  code !== null && CANCEL_CODES.includes(code);

/** 등록창을 마치지 못한 이유. 주소의 message 는 누구나 바꿔 넣을 수 있어서 쓰지 않고 코드로만 정한다 */
export function cardWindowMessage(code: string | null): string {
  if (isCardWindowCancel(code)) return '카드 등록을 취소했습니다.';
  if (code === 'REJECT_CARD_COMPANY') {
    return '카드사에서 카드 등록을 거절했습니다. 카드 정보를 확인하거나 다른 카드를 이용해 주세요.';
  }
  return '카드 등록을 마치지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
}

/** 카드 등록창을 연다. 마치면 결제수단 관리 화면으로 돌아온다. signal 을 중단하면 창을 닫는다 */
export async function requestCard(customerKey: string, signal: AbortSignal): Promise<void> {
  const back = `${window.location.origin}${routes.paymentMethods}?${RETURN_PARAM}=`;
  // Mock 모드에서 토스 키가 없으면 등록창을 마친 것처럼 바로 돌아온다
  if (env.useMock && !env.tossClientKey) {
    const keys = new URLSearchParams({ authKey: `mock_${crypto.randomUUID()}`, customerKey });
    window.location.assign(`${back}success&${keys.toString()}`);
    return;
  }
  await openCardWindow(
    { customerKey, successUrl: `${back}success`, failUrl: `${back}fail` },
    signal,
  );
}

/** 등록창에서 돌아온 주소면 그 결과를, 아니면 null */
export function readCardWindowReturn(search: string): CardWindowReturn | null {
  const params = new URLSearchParams(search);
  const status = params.get(RETURN_PARAM);
  if (status === 'fail') return { status, code: params.get('code') };
  if (status !== 'success') return null;
  const authKey = params.get('authKey');
  const customerKey = params.get('customerKey');
  if (!authKey || !customerKey) return { status: 'fail', code: null };
  return { status, registration: { authKey, customerKey } };
}

/** 등록창이 붙인 값을 뺀 쿼리 ("" 또는 "?a=1") */
export function withoutWindowParams(search: string): string {
  const params = new URLSearchParams(search);
  for (const name of WINDOW_PARAMS) params.delete(name);
  const rest = params.toString();
  return rest && `?${rest}`;
}

/** 주소에 인증 키 · 고객 키가 있으면 뺀다 */
export function withoutCardKeys(href: string): string {
  if (!KEY_PARAMS.some((name) => href.includes(`${name}=`))) return href;
  const [path = '', query = ''] = href.split('?', 2);
  const params = new URLSearchParams(query);
  for (const name of KEY_PARAMS) params.delete(name);
  const rest = params.toString();
  return rest ? `${path}?${rest}` : path;
}
