// 약관 판: 화면에 보인 판에만 동의를 받는다 (회원 정보 입력 · 재동의가 함께 쓴다)
import { fetchTerms, type TermsInfo, type TermsType } from '@/shared/api/profile';

/** 화면에 보인 뒤 약관이 또 바뀌었다 (판이 다시 올라갔거나, 다른 필수 약관도 지난 판이 됐다) */
export class TermsChangedError extends Error {
  constructor() {
    super('약관이 다시 바뀌었습니다. 새로 불러온 약관을 확인하고 다시 동의해 주세요.');
    this.name = 'TermsChangedError';
  }
}

export const versionIn = (terms: TermsInfo[] | undefined, type: TermsType) =>
  terms?.find((t) => t.type === type)?.version;

/** 약관 판을 보여 줄 수 있는가. ready 일 때만 체크를 받는다 (판을 보여 주지 못한 채 동의한 것으로 적지 않는다) */
export type TermsState = 'loading' | 'ready' | 'error';

export function termsState(query: {
  isFetching: boolean;
  isSuccess: boolean;
  isError: boolean;
}): TermsState {
  if (query.isFetching) return 'loading';
  if (query.isSuccess) return 'ready';
  return query.isError ? 'error' : 'loading';
}

/**
 * 저장 직전에 지금 판을 다시 받아, 화면에 보인 판(shown)과 하나라도 다르면 TermsChangedError 를 던진다. 서버는 저장하는 때의 판으로 동의를 적는다.
 * 체크하지 않은 약관도 본다: 재동의는 지금 동의해 둔 약관도 true 로 다시 보내므로, 그 약관이 막 바뀌었으면 보지 않은 판에 동의한 것이 된다.
 * 요청에 판을 실을 수 없어 확인과 저장 사이의 짧은 틈은 남는다(백엔드에 판을 함께 받도록 요청해 두었다).
 */
export async function checkShownTerms(shown: TermsInfo[] | undefined): Promise<void> {
  const now = await fetchTerms();
  if (now.some((t) => t.version !== versionIn(shown, t.type))) throw new TermsChangedError();
}
