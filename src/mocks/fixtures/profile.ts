// Mock 회원 정보 · 약관 판. 백엔드(UserReqDTO.Profile · UserResDTO.Me · TermsType)와 같은 규칙 · 문구로 돌려준다.
import type { Schemas } from '@/shared/api/client';

type TermsType = Schemas['TermsType'];
type TravelInterest = Schemas['TravelInterest'];
type Gender = Schemas['Gender'];

/** 약관마다 필수 여부와 지금 판 (백엔드 TermsType) */
export const TERMS: readonly { type: TermsType; required: boolean; version: string }[] = [
  { type: 'TERMS_OF_SERVICE', required: true, version: 'v1' },
  { type: 'PRIVACY_COLLECTION', required: true, version: 'v1' },
  { type: 'MARKETING', required: false, version: 'v1' },
];

const INTERESTS: readonly TravelInterest[] = [
  'FOOD',
  'SIGHTSEEING',
  'SHOPPING',
  'RELAXATION',
  'CULTURE',
  'ARCHITECTURE',
  'NATURE',
  'THEME_PARK',
];

/** 약관 하나의 동의: 동의한 시각과 판 */
export interface MockAgreement {
  agreedAt: string;
  version: string;
}

/** 회원 정보. 회원 정보 입력 전이면 없다 */
export interface MockProfile {
  nickname: string;
  birthYear: number;
  gender: Gender | null;
  interests: TravelInterest[];
  agreements: Partial<Record<TermsType, MockAgreement>>;
  completedAt: string;
}

/** 요청 본문에서 읽은 회원 정보 (검사를 통과한 값) */
export interface ProfileInput {
  nickname: string;
  birthYear: number;
  gender: Gender | null;
  interests: TravelInterest[];
  agreed: TermsType[];
}

const REQUIRED_TERMS = '필수 약관에 동의해야 합니다.';
// Java String.strip() 처럼 앞뒤의 공백 문자(유니코드 공백 포함)를 지운다
const strip = (v: string) => v.replace(/^\s+|\s+$/gu, '');
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * PUT /users/me/profile 본문 검사. 통과하면 읽은 값, 아니면 {칸 경로: 메시지}(COMMON400_1 의 result).
 * year 는 올해(한국 날짜)다. 출생 연도가 올해보다 뒤면 칸 오류가 아니라 USER400_1 이라 따로 본다.
 */
export function readProfile(body: unknown): ProfileInput | Record<string, string> {
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const nickname = typeof b.nickname === 'string' ? strip(b.nickname) : '';
  if (!nickname) errors.nickname = '닉네임을 입력해 주세요.';
  else if (nickname.length < 2 || nickname.length > 12)
    errors.nickname = '닉네임은 2~12자로 입력해 주세요.';
  else if (CONTROL.test(nickname))
    errors.nickname = '닉네임에 줄바꿈 같은 제어 문자는 쓸 수 없습니다.';
  const birthYear = b.birthYear;
  if (typeof birthYear !== 'number' || !Number.isInteger(birthYear))
    errors.birthYear = '출생 연도를 골라 주세요.';
  else if (birthYear < 1900) errors.birthYear = '출생 연도가 올바르지 않습니다.';
  const gender = b.gender ?? null;
  if (gender !== null && gender !== 'FEMALE' && gender !== 'MALE')
    errors.gender = '성별이 올바르지 않습니다.';
  const interests = b.interests ?? [];
  if (!Array.isArray(interests) || !interests.every((i) => INTERESTS.includes(i))) {
    errors.interests = '여행 관심사가 올바르지 않습니다.';
  } else if (new Set(interests).size > 3) {
    errors.interests = '여행 관심사는 최대 3개까지 고를 수 있습니다.';
  }
  const a = (
    typeof b.agreements === 'object' && b.agreements !== null ? b.agreements : null
  ) as Record<string, unknown> | null;
  if (!a) errors.agreements = '약관 동의 여부를 보내 주세요.';
  else {
    if (a.termsOfService !== true) errors['agreements.termsOfService'] = REQUIRED_TERMS;
    if (a.privacyCollection !== true) errors['agreements.privacyCollection'] = REQUIRED_TERMS;
  }
  if (Object.keys(errors).length > 0) return errors;
  return {
    nickname,
    birthYear: birthYear as number,
    gender: gender as Gender | null,
    interests: [...new Set(interests as TravelInterest[])],
    agreed: (['TERMS_OF_SERVICE', 'PRIVACY_COLLECTION'] as TermsType[]).concat(
      a?.marketing === true ? ['MARKETING'] : [],
    ),
  };
}

/** 검사 결과가 칸 오류인가 */
export const isProfileErrors = (
  read: ProfileInput | Record<string, string>,
): read is Record<string, string> => !('agreed' in read);

/**
 * 동의 상태를 이번에 동의한 약관으로 맞춘다. 같은 판에 이미 동의한 약관은 동의 시각을 그대로 두고,
 * 이전 판에 동의했던 약관은 지금 판 · 지금 시각으로 다시 적는다(재동의). 빠진 약관은 동의를 거둔다 (백엔드 User.changeAgreements)
 */
export function nextAgreements(
  before: Partial<Record<TermsType, MockAgreement>>,
  agreed: TermsType[],
  now: string,
): Partial<Record<TermsType, MockAgreement>> {
  const next: Partial<Record<TermsType, MockAgreement>> = {};
  for (const { type, version } of TERMS) {
    if (!agreed.includes(type)) continue;
    const prev = before[type];
    next[type] = prev?.version === version ? prev : { agreedAt: now, version };
  }
  return next;
}

/** GET /users/me 의 agreements: 동의 여부 · 마케팅 동의 시각 · 지난 판 · 재동의 필요 */
export function agreementView(profile: MockProfile | undefined) {
  const agreements = profile?.agreements ?? {};
  const outdated = TERMS.filter(({ type, version }) => {
    const a = agreements[type];
    return a !== undefined && a.version !== version;
  }).map((t) => t.type);
  return {
    termsOfService: agreements.TERMS_OF_SERVICE !== undefined,
    privacyCollection: agreements.PRIVACY_COLLECTION !== undefined,
    marketing: agreements.MARKETING !== undefined,
    marketingAgreedAt: agreements.MARKETING?.agreedAt ?? null,
    outdated,
    reconsentRequired:
      profile !== undefined &&
      outdated.some((type) => TERMS.find((t) => t.type === type)?.required),
  };
}
