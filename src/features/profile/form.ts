// 회원 정보 폼(회원 정보 입력 · 설정의 회원 정보 수정)의 값 · 검사 · 보내는 모양. 규칙과 문구는 백엔드(UserReqDTO.Profile)와 같다.
import { ApiError } from '@/shared/api/client';
import { ReconsentNeededError } from '@/shared/api/queries/me';
import { AccountChangedError } from '@/shared/auth/accountChanged';
import {
  TRAVEL_INTERESTS,
  fieldErrorsOf,
  type Gender,
  type Me,
  type ProfileBody,
  type TermsType,
  type TravelInterest,
} from '@/shared/api/profile';
import { TermsChangedError, TermsTextOutdatedError } from './terms';

export const NICK_MIN = 2;
export const NICK_MAX = 12;
export const MAX_INTERESTS = 3;
export const BIRTH_MIN = 1900;

/** 관심사 타일의 문구 (백엔드 TravelInterest.label 과 같다) */
export const INTEREST_LABEL: Record<TravelInterest, string> = {
  FOOD: '미식 · 맛집',
  SIGHTSEEING: '관광 · 명소',
  SHOPPING: '쇼핑',
  RELAXATION: '휴양 · 온천',
  CULTURE: '문화 · 예술',
  ARCHITECTURE: '건축 · 도시 산책',
  NATURE: '자연 · 야외 활동',
  THEME_PARK: '테마파크 · 체험',
};
export const INTERESTS = TRAVEL_INTERESTS;

/** 성별 라디오. "선택 안 함"은 보내지 않는다(null) */
export const GENDERS: readonly { value: Gender | null; label: string }[] = [
  { value: 'FEMALE', label: '여성' },
  { value: 'MALE', label: '남성' },
  { value: null, label: '선택 안 함' },
];

/** 약관 문구. 필수 · 선택은 문구 앞에 적는다 */
export const TERMS_LABEL: Record<TermsType, string> = {
  TERMS_OF_SERVICE: '(필수) Trupass 이용약관',
  PRIVACY_COLLECTION: '(필수) 개인정보 수집 · 이용',
  MARKETING: '(선택) 여행 혜택 · 알림 수신',
};
/** 필수 · 선택을 뺀 약관 이름 */
export const termsName = (type: TermsType) => TERMS_LABEL[type].replace(/^\([^)]*\)\s*/, '');
export const TERMS_ORDER: readonly TermsType[] = [
  'TERMS_OF_SERVICE',
  'PRIVACY_COLLECTION',
  'MARKETING',
];
export const REQUIRED_TERMS: readonly TermsType[] = ['TERMS_OF_SERVICE', 'PRIVACY_COLLECTION'];

/** 폼의 값 */
export interface ProfileDraft {
  nickname: string;
  /** 고르기 전이면 null */
  birthYear: number | null;
  gender: Gender | null;
  interests: TravelInterest[];
  /** 약관마다 동의했는가 */
  terms: Record<TermsType, boolean>;
}

/** 칸 이름. 백엔드 COMMON400_1 의 result 키(칸 경로)와 같다 */
export type ProfileField =
  | 'nickname'
  | 'birthYear'
  | 'gender'
  | 'interests'
  | 'agreements'
  | 'agreements.termsOfService'
  | 'agreements.privacyCollection';
export type ProfileErrors = Partial<Record<ProfileField, string>>;

const FIELDS: readonly ProfileField[] = [
  'nickname',
  'birthYear',
  'gender',
  'interests',
  'agreements',
  'agreements.termsOfService',
  'agreements.privacyCollection',
];
/** 칸마다 입력 칸의 id (에러가 난 첫 칸으로 커서를 옮긴다) */
export const FIELD_ID: Record<ProfileField, string> = {
  nickname: 'su-nick',
  birthYear: 'su-birth',
  gender: 'su-gender-FEMALE',
  interests: 'su-int-FOOD',
  agreements: 'su-terms-TERMS_OF_SERVICE',
  'agreements.termsOfService': 'su-terms-TERMS_OF_SERVICE',
  'agreements.privacyCollection': 'su-terms-PRIVACY_COLLECTION',
};

/** 아무 약관에도 동의하지 않은 상태 */
export const NO_TERMS: Record<TermsType, boolean> = {
  TERMS_OF_SERVICE: false,
  PRIVACY_COLLECTION: false,
  MARKETING: false,
};

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/g;
// Java String.strip() 처럼 앞뒤의 공백 문자(유니코드 공백 포함)를 지운다
const strip = (v: string) => v.replace(/^\s+|\s+$/gu, '');

/**
 * 닉네임 칸에 처음 채워 둘 값: Google 계정의 이름에서 제어 문자를 지우고 12자(백엔드처럼 UTF-16 단위)까지 자른다.
 * 글자를 반으로 자르지 않는다. 두 글자가 안 되면 비운다.
 */
export function initialNickname(name: string | null | undefined): string {
  const clean = strip((name ?? '').replace(CONTROL, ''));
  let out = '';
  for (const ch of clean) {
    if (out.length + ch.length > NICK_MAX) break;
    out += ch;
  }
  out = strip(out);
  return out.length >= NICK_MIN ? out : '';
}

/** 출생 연도 목록: 올해부터 1900년까지 */
export function birthYears(thisYear: number): number[] {
  return Array.from({ length: thisYear - BIRTH_MIN + 1 }, (_, i) => thisYear - i);
}

/** 처음 입력하는 폼의 값: 닉네임만 채우고 나머지는 비운다. 약관은 직접 동의하게 체크하지 않는다 */
export function emptyDraft(name: string | null | undefined): ProfileDraft {
  return {
    nickname: initialNickname(name),
    birthYear: null,
    gender: null,
    interests: [],
    terms: { ...NO_TERMS },
  };
}

/** 지금 내 정보로 채운 폼의 값 (설정의 회원 정보 수정 · 재동의) */
export function draftFromMe(me: Me): ProfileDraft {
  return {
    nickname: me.nickname ?? initialNickname(me.user.name),
    birthYear: me.birthYear,
    gender: me.gender,
    interests: [...me.interests],
    terms: {
      TERMS_OF_SERVICE: me.agreements.termsOfService,
      PRIVACY_COLLECTION: me.agreements.privacyCollection,
      MARKETING: me.agreements.marketing,
    },
  };
}

/** 보내기 전에 확인한다. 문구는 백엔드와 같다. checkTerms 가 false 면 약관은 보지 않는다(약관 칸이 없는 폼) */
export function checkDraft(
  draft: ProfileDraft,
  thisYear: number,
  { checkTerms = true }: { checkTerms?: boolean } = {},
): ProfileErrors {
  const errors: ProfileErrors = {};
  const nickname = strip(draft.nickname);
  if (!nickname) errors.nickname = '닉네임을 입력해 주세요.';
  else if (nickname.length < NICK_MIN || nickname.length > NICK_MAX)
    errors.nickname = `닉네임은 ${NICK_MIN}~${NICK_MAX}자로 입력해 주세요.`;
  else if (new RegExp(CONTROL.source).test(nickname))
    errors.nickname = '닉네임에 줄바꿈 같은 제어 문자는 쓸 수 없습니다.';
  if (draft.birthYear === null) errors.birthYear = '출생 연도를 골라 주세요.';
  else if (draft.birthYear < BIRTH_MIN || draft.birthYear > thisYear)
    errors.birthYear = '출생 연도가 올바르지 않습니다.';
  if (draft.interests.length > MAX_INTERESTS)
    errors.interests = `여행 관심사는 최대 ${MAX_INTERESTS}개까지 고를 수 있습니다.`;
  if (checkTerms) {
    if (!draft.terms.TERMS_OF_SERVICE) errors['agreements.termsOfService'] = REQUIRED_MESSAGE;
    if (!draft.terms.PRIVACY_COLLECTION) errors['agreements.privacyCollection'] = REQUIRED_MESSAGE;
  }
  return errors;
}

const REQUIRED_MESSAGE = '필수 약관에 동의해야 합니다.';

/** PUT /users/me/profile 의 본문. 닉네임의 앞뒤 공백은 지워 보낸다 */
export function toProfileBody(draft: ProfileDraft): ProfileBody {
  return {
    nickname: strip(draft.nickname),
    birthYear: draft.birthYear ?? 0,
    gender: draft.gender,
    interests: draft.interests,
    agreements: {
      termsOfService: draft.terms.TERMS_OF_SERVICE,
      privacyCollection: draft.terms.PRIVACY_COLLECTION,
      marketing: draft.terms.MARKETING,
    },
  };
}

/** 지금 내 정보를 그대로 다시 보내는 본문. 약관만 바꿀 때(재동의 · 마케팅 수신) 쓴다 */
export function bodyFromMe(me: Me, terms: Partial<Record<TermsType, boolean>>): ProfileBody {
  const draft = draftFromMe(me);
  return toProfileBody({ ...draft, terms: { ...draft.terms, ...terms } });
}

/**
 * 저장이 거절됐을 때 칸 아래에 보여 줄 말과 폼 위에 보여 줄 말.
 * 칸 오류(COMMON400_1)는 서버 문구를 그 칸 아래에 그대로, 출생 연도가 올해보다 뒤면(USER400_1) 출생 연도 칸 아래에 둔다.
 */
export function saveFailure(error: unknown): {
  fields: ProfileErrors;
  message: string | null;
  termsChanged?: boolean;
} {
  if (error instanceof TermsChangedError) {
    return { fields: { agreements: error.message }, message: null, termsChanged: true };
  }
  if (
    error instanceof AccountChangedError ||
    error instanceof ReconsentNeededError ||
    error instanceof TermsTextOutdatedError
  ) {
    return { fields: {}, message: error.message };
  }
  if (error instanceof ApiError && error.code === 'USER400_1') {
    return {
      fields: { birthYear: error.serverMessage ?? '출생 연도가 올바르지 않습니다.' },
      message: null,
    };
  }
  const server = fieldErrorsOf(error);
  const fields: ProfileErrors = {};
  const rest: string[] = [];
  for (const [key, text] of Object.entries(server)) {
    if ((FIELDS as readonly string[]).includes(key)) fields[key as ProfileField] = text;
    else if (key.startsWith('interests')) fields.interests = text;
    else rest.push(text);
  }
  if (Object.keys(server).length > 0) {
    return { fields, message: rest.length > 0 ? rest.join(' ') : null };
  }
  if (error instanceof ApiError) {
    return {
      fields,
      message:
        error.status < 400
          ? '저장했는지 확인하지 못했습니다. 화면을 새로 열어 확인해 주세요.'
          : (error.serverMessage ??
            `회원 정보를 저장하지 못했습니다 (오류 ${error.status}). 잠시 뒤 다시 시도해 주세요.`),
    };
  }
  return { fields, message: '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' };
}

/** 에러가 난 칸 가운데 화면 순서로 첫 칸 */
export function firstField(errors: ProfileErrors): ProfileField | undefined {
  return FIELDS.find((f) => errors[f]);
}
