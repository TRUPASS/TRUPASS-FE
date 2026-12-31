import { routes } from '@/app/routes';
import {
  readSearchKey,
  searchApiOn,
  searchStartPath,
  START_PARAM,
} from '@/features/search/searchRef';
import { prompts } from '@/shared/lib/prompts';

/** 로그인 화면 주소에 붙이는, 로그인한 뒤 돌아갈 경로 (세션이 끝나 로그인 화면으로 보낼 때 붙인다) */
export const RETURN_PARAM = 'returnTo';

// 주소를 풀어 볼 때만 쓰는 기준 주소. 풀고 나서도 이 출처여야 앱 안의 경로다
const APP_ORIGIN = 'https://trupass.invalid';
/** 돌아갈 곳으로 삼지 않는 화면: 로그인을 마치면 볼 일이 없다 */
const NO_RETURN: string[] = [routes.login, routes.signup];
/** 약관 · 개인정보 처리방침. 동의하기 전에 읽을 수 있어야 한다 */
const LEGAL_SCREENS: string[] = [
  routes.terms,
  routes.privacy,
  routes.paymentTerms,
  routes.marketingTerms,
];
const SHARED = routes.shared.replace(':token', '');
/** 링크로 여는 화면: 공유받은 일정(/shared/…)과 메일에서 자동 결제 멈추기. 로그인 여부 · 회원 정보 입력 · 약관과 상관없이 쓴다 */
const isOpenLink = (path: string) => path.startsWith(SHARED) || path === routes.stopAutoPay;
/** 회원 정보 입력을 마치지 않았어도 열어 두는 화면: 랜딩 · 로그인 · 회원 정보 입력 · 약관 · 디자인 기준 */
const BEFORE_PROFILE: string[] = [
  routes.landing,
  routes.login,
  routes.signup,
  routes.styleguide,
  ...LEGAL_SCREENS,
];
/** 재동의 창을 띄우지 않는 화면: 로그인 · 회원 정보 입력(입력 전이면 재동의할 것이 없다) · 약관 */
const BEFORE_CONSENT: string[] = [routes.login, routes.signup, ...LEGAL_SCREENS];
/** 로그인해야 내용이 나오는 화면. 주소에 검색 번호가 있을 때만 그렇다 (없으면 예시 화면이다) */
const SIGNED_IN_SCREENS: string[] = [routes.searching, routes.results, routes.places];
/** 늘 로그인해야 하고, 로그인한 뒤 보던 주소로 돌아와야 하는 화면. 진행 중인 결제를 이어서 봐야 한다 */
const PAY_SCREENS: string[] = [
  routes.checkout,
  routes.autoPay,
  routes.priceWatch,
  routes.paying,
  routes.complete,
  routes.trips,
  routes.payments,
  routes.notifications,
  routes.priceWatches,
];

const trimSlash = (pathname: string) => pathname.replace(/\/+$/, '') || '/';

/** 화면을 견줄 때 쓰는 경로. 라우터는 경로를 디코드해 대소문자 구분 없이 맞추고, 풀 수 없으면 그대로 견준다 */
function screenPath(pathname: string): string {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // 풀 수 없는 경로
  }
  return trimSlash(path).toLowerCase();
}

/**
 * 돌아갈 경로로 써도 되는 값이면 경로(pathname + search)를 돌려주고, 아니면 null.
 * 앱 안의 경로만 받는다: '/' 로 시작하고, 다른 사이트로 읽힐 수 있는 모양('//' · '/\' · 스킴 · 제어 문자)이 아니며,
 * 로그인 · 회원 정보 입력 화면이 아니어야 한다. 주소에 실려 오는 값이라 누구나 바꿔 넣을 수 있다.
 */
export function safeReturnTo(value: string | null | undefined): string | null {
  if (!value || value[0] !== '/' || value[1] === '/') return null;
  for (let i = 0; i < value.length; i += 1) {
    const c = value.charCodeAt(i);
    // 역슬래시는 브라우저가 '/' 로 읽고, 탭 · 줄바꿈은 지우고 읽는다: 걸러 두지 않으면 '//host' 가 될 수 있다
    if (c < 0x20 || c === 0x7f || value[i] === '\\') return null;
  }
  let url: URL;
  try {
    url = new URL(value, APP_ORIGIN);
  } catch {
    return null;
  }
  // '/.//host' 처럼 풀고 나면 '//host' 가 되는 경로도 막는다
  if (url.origin !== APP_ORIGIN || url.pathname.startsWith('//')) return null;
  let path: string;
  try {
    path = trimSlash(decodeURIComponent(url.pathname)).toLowerCase();
  } catch {
    return null;
  }
  if (NO_RETURN.includes(path)) return null;
  return url.pathname + url.search;
}

/** 로그인 화면 주소. 보던 경로(from)가 돌아갈 곳으로 쓸 수 있는 값이면 붙인다 */
export function loginPathFrom(from: string): string {
  const back = safeReturnTo(from);
  if (!back) return routes.login;
  return `${routes.login}?${new URLSearchParams({ [RETURN_PARAM]: back }).toString()}`;
}

/**
 * 로그인해야 내용이 나오는 화면인가. 세션이 끝났을 때 이런 화면에 있으면 로그인 화면으로 보낸다.
 * 그 밖의 화면(랜딩 · 예시 화면 등)은 로그인 없이도 볼 수 있으므로 그대로 둔다.
 */
export function needsLogin(pathname: string, search: string): boolean {
  if (!searchApiOn) return false;
  const path = screenPath(pathname);
  return (
    PAY_SCREENS.includes(path) ||
    path.startsWith(`${routes.trips}/`) ||
    (SIGNED_IN_SCREENS.includes(path) && readSearchKey(new URLSearchParams(search)) !== null)
  );
}

/**
 * 회원 정보 입력을 마치지 않은 사람을 이 화면에서 회원 정보 입력으로 보내야 하는가.
 * 검색 · 결제 · 내 여행 · 계정 화면은 보낸다. 랜딩 · 로그인 · 회원 정보 입력 · 약관 · 공유받은 일정 · 메일에서 멈추기 · 디자인 기준은 그대로 둔다.
 */
export function needsProfileFirst(pathname: string): boolean {
  const path = screenPath(pathname);
  return !isOpenLink(path) && !BEFORE_PROFILE.includes(path);
}

/** 필수 약관이 지난 판인 사람에게 이 화면에서 재동의 창을 띄워야 하는가 */
export function needsConsentFirst(pathname: string): boolean {
  const path = screenPath(pathname);
  return !isOpenLink(path) && !BEFORE_CONSENT.includes(path);
}

/** 질문 작성을 마치고 들어온 경로에만 검색을 이어 간다. 저장된 문장만으로 판단하지 않는다. */
export function isSearchLogin(search: string): boolean {
  return new URLSearchParams(search).get('from') === 'search' && prompts.any();
}

/** 회원 정보 입력이나 재로그인을 거쳐도 검색 진입 경로를 유지한다. */
export function authEntryQuery(search: string): string {
  return isSearchLogin(search) ? '?from=search' : '';
}

/**
 * 열자마자 적어 둔 문장으로 검색(POST /searches)을 시작하는 경로인가. 새 검색 화면이 주소를 읽는 방식 그대로 본다
 * (returnTo 로 실려 온 값은 다른 쿼리가 섞여 있을 수 있어 문자열 비교로는 놓친다).
 */
export function startsSearch(path: string): boolean {
  if (!searchApiOn) return false;
  let url: URL;
  let pathname: string;
  try {
    url = new URL(path, APP_ORIGIN);
    // 라우터는 경로를 디코드해 대소문자 구분 없이 맞춘다. /SEARCH 나 /%73earch 도 같은 화면이다
    pathname = decodeURIComponent(url.pathname).toLowerCase();
  } catch {
    return false;
  }
  return trimSlash(pathname) === routes.search && url.searchParams.get(START_PARAM) === '1';
}

/**
 * 로그인(또는 회원 정보 입력)을 마친 뒤 갈 곳. 세션이 끝나 로그인 화면으로 왔으면 보던 경로(returnTo)로 돌아간다.
 * 아니면 질문 작성을 마치고 들어왔을 때는 적어 둔 문장으로 검색을 시작하러 가고
 * (API 에 붙으면 새 검색 화면이 곧바로 POST /searches 를 보낸다), 그 밖에는 새 검색 화면이다.
 */
export function afterLogin(search: string): string {
  const back = safeReturnTo(new URLSearchParams(search).get(RETURN_PARAM));
  if (back) return back;
  return isSearchLogin(search) ? searchStartPath() : routes.search;
}
