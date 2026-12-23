// 회원 정보 · 약관 판 · 회원 탈퇴 (백엔드 UserController · TermsController)
import { authFetchAs } from '@/shared/auth/authFetch';
import { parseSessionUser, type SessionUser } from '@/shared/auth/session';
import { ApiError, apiClient, unwrap, unwrapResult, type Schemas } from './client';
import { STEP_UP_HEADER } from './passkey';

export type Gender = Schemas['Gender'];
export type TravelInterest = Schemas['TravelInterest'];
export type TermsType = Schemas['TermsType'];
/** PUT /users/me/profile 의 본문 */
export type ProfileBody = Schemas['Profile'];

/** 백엔드가 주는 값 그대로의 순서 (화면의 타일 순서와 같다) */
export const TRAVEL_INTERESTS: readonly TravelInterest[] = [
  'FOOD',
  'SIGHTSEEING',
  'SHOPPING',
  'RELAXATION',
  'CULTURE',
  'ARCHITECTURE',
  'NATURE',
  'THEME_PARK',
];
const TERMS_TYPES: readonly TermsType[] = ['TERMS_OF_SERVICE', 'PRIVACY_COLLECTION', 'MARKETING'];

/** 약관 동의 여부. 지금 판이 아닌 판에 동의한 약관(outdated)과 재동의가 필요한지도 담는다 */
export interface AgreementState {
  termsOfService: boolean;
  privacyCollection: boolean;
  marketing: boolean;
  /** 지금 유지 중인 마케팅 수신 동의를 한 시각(ISO 8601). 동의하지 않았으면 null */
  marketingAgreedAt: string | null;
  /** 동의는 했지만 지금 판이 아닌 판에 동의한 약관 */
  outdated: TermsType[];
  /** 회원 정보 입력을 마친 회원의 필수 약관 중 하나라도 outdated 면 true */
  reconsentRequired: boolean;
}

/** 내 정보 (GET /users/me, 로그인 응답의 user, 회원 정보 저장 응답) */
export interface Me {
  /** 로그인 상태에 두는 부분 */
  user: SessionUser & { profileCompleted: boolean };
  nickname: string | null;
  birthYear: number | null;
  gender: Gender | null;
  interests: TravelInterest[];
  agreements: AgreementState;
  profileCompleted: boolean;
}

/** 약관 하나의 지금 판 (GET /terms) */
export interface TermsInfo {
  type: TermsType;
  required: boolean;
  /** 예: v1 */
  version: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isTermsType = (v: unknown): v is TermsType => TERMS_TYPES.includes(v as TermsType);
const isInterest = (v: unknown): v is TravelInterest =>
  TRAVEL_INTERESTS.includes(v as TravelInterest);

function parseAgreements(v: unknown): AgreementState | null {
  if (!isRecord(v)) return null;
  const { termsOfService, privacyCollection, marketing, marketingAgreedAt } = v;
  if (typeof termsOfService !== 'boolean' || typeof privacyCollection !== 'boolean') return null;
  if (typeof marketing !== 'boolean') return null;
  // 예전 백엔드에는 판 확인 칸이 없다. 없으면 재동의할 것이 없는 것으로 본다
  const outdated = Array.isArray(v.outdated) ? v.outdated.filter(isTermsType) : [];
  return {
    termsOfService,
    privacyCollection,
    marketing,
    marketingAgreedAt: isText(marketingAgreedAt) ? marketingAgreedAt : null,
    outdated,
    reconsentRequired: v.reconsentRequired === true,
  };
}

/** 응답의 Me 를 읽는다. 쓰기 전에 꼭 있어야 할 값(사용자 · 회원 정보 입력 여부 · 약관)이 빠졌으면 null */
export function parseMe(v: unknown): Me | null {
  if (!isRecord(v)) return null;
  const base = parseSessionUser(v);
  const agreements = parseAgreements(v.agreements);
  if (!base || !agreements || typeof v.profileCompleted !== 'boolean') return null;
  const nickname = isText(v.nickname) ? v.nickname : null;
  const gender = v.gender === 'FEMALE' || v.gender === 'MALE' ? v.gender : null;
  return {
    user: { ...base, nickname, profileCompleted: v.profileCompleted },
    nickname,
    birthYear:
      typeof v.birthYear === 'number' && Number.isInteger(v.birthYear) ? v.birthYear : null,
    gender,
    interests: Array.isArray(v.interests) ? v.interests.filter(isInterest) : [],
    agreements,
    profileCompleted: v.profileCompleted,
  };
}

/** 응답이 약속한 형식이 아닐 때 (필수 값이 빠졌을 때) */
const malformed = (response: Response, body: unknown) => new ApiError(response.status, body);

/** 로그인한 사람의 정보 (Authorization 은 API 클라이언트가 붙인다) */
export async function fetchMe(): Promise<Me> {
  const res = await apiClient.GET('/users/me');
  const me = parseMe(unwrapResult(res));
  if (!me) throw malformed(res.response, res.data);
  return me;
}

/**
 * 회원 정보 입력 · 수정. 전체를 다시 보낸다. 처음 저장하면 profileCompleted 가 true 가 된다.
 * 약관을 true 로 보내면 지금 판으로 기록된다(재동의). 칸이 틀리면 COMMON400_1(result 에 칸별 메시지), 출생 연도가 올해보다 뒤면 USER400_1.
 * owner(저장을 누른 사람)의 토큰으로만 보낸다. 그사이 다른 계정으로 바뀌었으면 보내지 않고 AccountChangedError 다.
 */
export async function saveProfile(body: ProfileBody, owner: number): Promise<Me> {
  const res = await apiClient.PUT('/users/me/profile', { body, fetch: authFetchAs(owner) });
  const me = parseMe(unwrapResult(res));
  if (!me) throw malformed(res.response, res.data);
  return me;
}

/** 약관마다 지금 판 */
export async function fetchTerms(): Promise<TermsInfo[]> {
  const res = await apiClient.GET('/terms');
  const result: unknown = unwrapResult(res);
  if (!Array.isArray(result)) throw malformed(res.response, res.data);
  const terms = result.filter(
    (t): t is TermsInfo =>
      isRecord(t) && isTermsType(t.type) && typeof t.required === 'boolean' && isText(t.version),
  );
  return terms;
}

/**
 * 회원 탈퇴. 패스키가 있는 회원은 재확인 토큰(action USER_WITHDRAW, targetId 없음)을 싣는다.
 * 패스키가 없는 회원은 토큰 없이 보내고, Google 로그인한 지 10분 안이어야 한다(아니면 PASSKEY403_6).
 * owner(탈퇴를 시작한 사람)의 토큰으로만 보낸다. 그사이 다른 계정으로 바뀌었으면 보내지 않고 AccountChangedError 다.
 */
export async function withdrawAccount(owner: number, stepUpToken?: string): Promise<void> {
  const res = await apiClient.DELETE('/users/me', {
    ...(stepUpToken === undefined ? {} : { params: { header: { [STEP_UP_HEADER]: stepUpToken } } }),
    fetch: authFetchAs(owner),
  });
  // 이 응답에는 result 가 없다. 성공 여부만 본다
  const data = unwrap(res);
  if (data.isSuccess === false) throw new ApiError(res.response.status, data);
}

/**
 * 입력값 오류(COMMON400_1)의 칸별 메시지. 키는 칸 경로다(예: nickname, agreements.termsOfService, passport.number).
 * 칸별 메시지가 없는 에러면 빈 객체다.
 */
export function fieldErrorsOf(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || error.code !== 'COMMON400_1' || !isRecord(error.body)) {
    return {};
  }
  const { result } = error.body;
  if (!isRecord(result)) return {};
  return Object.fromEntries(
    Object.entries(result).filter((entry): entry is [string, string] => isText(entry[1])),
  );
}
