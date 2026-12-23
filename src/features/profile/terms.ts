// 약관 판: 화면에 보인 판에만 동의를 받는다 (회원 정보 입력 · 재동의가 함께 쓴다)
import { DOCUMENT_OF, LEGAL_DOCUMENTS } from '@/features/terms/documents';
import { fetchTerms, type TermsInfo, type TermsType } from '@/shared/api/profile';

/** 화면에 보인 뒤 약관이 또 바뀌었다 (판이 다시 올라갔거나, 다른 필수 약관도 지난 판이 됐다) */
export class TermsChangedError extends Error {
  constructor() {
    super('약관이 다시 바뀌었습니다. 새로 불러온 약관을 확인하고 다시 동의해 주세요.');
    this.name = 'TermsChangedError';
  }
}

/** 이 앱에 들어 있는 약관 글이 서버의 지금 판이 아니다. 보여 주지 못한 글에 동의한 것으로 적지 않도록 보내지 않는다 */
export class TermsTextOutdatedError extends Error {
  constructor() {
    super('약관의 글이 지금 판과 달라 동의를 받을 수 없습니다. 새로고침해 새 글을 확인해 주세요.');
    this.name = 'TermsTextOutdatedError';
  }
}

export const versionIn = (terms: TermsInfo[] | undefined, type: TermsType) =>
  terms?.find((t) => t.type === type)?.version;

/** 화면에 있는 약관 글의 판이 서버의 지금 판과 같은가. 다르면(서버가 그 약관을 주지 않았어도) 동의를 받지 않는다 */
export const textMatches = (terms: TermsInfo[] | undefined, type: TermsType): boolean =>
  versionIn(terms, type) === LEGAL_DOCUMENTS[DOCUMENT_OF[type]].version;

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
 * 새로 동의하는 약관(agreed)은 이 앱에 들어 있는 글의 판과도 같아야 한다(TermsTextOutdatedError).
 * 요청에 판을 실을 수 없어 확인과 저장 사이의 짧은 틈은 남는다(백엔드에 판을 함께 받도록 요청해 두었다).
 */
export async function checkShownTerms(
  shown: TermsInfo[] | undefined,
  agreed: readonly TermsType[],
): Promise<void> {
  const now = await fetchTerms();
  if (now.some((t) => t.version !== versionIn(shown, t.type))) throw new TermsChangedError();
  if (agreed.some((type) => !textMatches(now, type))) throw new TermsTextOutdatedError();
}

/** 마케팅 수신을 켜기 직전의 확인: 서버의 지금 판이 이 앱에 들어 있는 글의 판과 같아야 한다 */
export async function checkTermsText(type: TermsType): Promise<void> {
  if (!textMatches(await fetchTerms(), type)) throw new TermsTextOutdatedError();
}
