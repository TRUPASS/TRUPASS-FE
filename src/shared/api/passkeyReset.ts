// 패스키를 모두 잃었을 때의 초기화 (백엔드 PasskeyResetService). 요청하고 기다린 뒤 끝내면 패스키와 카드가 지워지고 결제 권한이 폐기된다.
// 모두 화면을 연 사람(owner)의 토큰으로만 보낸다. 그사이 다른 계정으로 바뀌었으면 보내지 않고 AccountChangedError 다.
import { authFetchAs } from '@/shared/auth/authFetch';
import { ApiError, apiClient, unwrap, type Schemas } from './client';
import { isOneOf, isTime, Malformed, need, readResult, record, type Check } from './read';

export type PasskeyReset = { available: boolean } & (
  | { status: 'NONE' }
  /** WAITING 이면 availableAt 부터, READY 면 expiresAt 까지 끝낼 수 있다 */
  | { status: 'WAITING' | 'READY'; requestedAt: string; availableAt: string; expiresAt: string }
  /** FE 가 모르는 상태. 끝낼 수 있다고도 요청이 없다고도 적지 않는다 */
  | { status: 'UNKNOWN' }
);

const isFlag: Check<boolean> = (v): v is boolean => typeof v === 'boolean';
const isOpen = isOneOf('WAITING', 'READY');

function readReset(raw: unknown): PasskeyReset {
  const v = record(raw);
  const available = need(v.available, isFlag);
  if (typeof v.status !== 'string') throw new Malformed();
  if (v.status === 'NONE') return { available, status: v.status };
  if (!isOpen(v.status)) return { available, status: 'UNKNOWN' };
  return {
    available,
    status: v.status,
    requestedAt: need(v.requestedAt, isTime),
    availableAt: need(v.availableAt, isTime),
    expiresAt: need(v.expiresAt, isTime),
  };
}

type Answer = {
  data?: Schemas['ApiResponsePasskeyReset'];
  error?: unknown;
  response: Response;
};
const answer = (res: Answer) => readResult(res, readReset);

export const getPasskeyReset = async (owner: number) =>
  answer(await apiClient.GET('/passkeys/reset', { fetch: authFetchAs(owner) }));

/** 초기화를 요청한다. 이미 요청해 두었으면 그 요청이 온다 */
export const requestPasskeyReset = async (owner: number) =>
  answer(await apiClient.POST('/passkeys/reset', { fetch: authFetchAs(owner) }));

/** 요청을 취소한다. 요청이 없어도 성공이다 */
export const cancelPasskeyReset = async (owner: number) =>
  answer(await apiClient.DELETE('/passkeys/reset', { fetch: authFetchAs(owner) }));

/** 초기화를 끝낸다. READY 일 때만 된다. 되돌릴 수 없다 */
export async function completePasskeyReset(owner: number): Promise<void> {
  const res = await apiClient.POST('/passkeys/reset/complete', { fetch: authFetchAs(owner) });
  // 이 응답에는 result 가 없다. 성공 여부만 본다
  const data = unwrap(res);
  if (data.isSuccess === false) throw new ApiError(res.response.status, data);
}
