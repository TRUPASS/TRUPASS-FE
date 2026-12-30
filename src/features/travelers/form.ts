// 여행자(탑승객 · 투숙객) 폼의 값 · 검사 · 보내는 모양. 규칙과 문구는 백엔드(TravelerReqDTO · TravelerErrorCode)와 같다.
// 기본 정보와 여권은 따로 저장한다: 여권번호 전체는 다시 내려오지 않으므로, 수정할 때는 사용자가 여권을 바꿨을 때만 여권을 보낸다.
import { ApiError } from '@/shared/api/client';
import { fieldErrorsOf } from '@/shared/api/profile';
import type {
  CreateTravelerBody,
  PassportBody,
  Traveler,
  TravelerGender,
  UpdateTravelerBody,
} from '@/shared/api/travelers';
import { AccountChangedError } from '@/shared/auth/accountChanged';
import { isCalendarDate } from '@/shared/lib/seoulDate';
import { DEFAULT_COUNTRY, countryName, isCountryCode } from './countries';

export const NAME_MAX = 40;
export const NAME_KO_MAX = 20;
export const BIRTH_MIN = '1900-01-01';

/** 기본 정보 칸의 값 */
export interface TravelerDraft {
  self: boolean;
  nameKo: string;
  familyName: string;
  givenName: string;
  /** YYYY-MM-DD. 입력 전이면 빈 문자열 */
  birthDate: string;
  gender: TravelerGender | null;
  nationality: string;
}

/** 여권 칸의 값. 번호는 사용자가 적은 것만 있다(등록한 번호는 다시 내려오지 않는다) */
export interface PassportDraft {
  number: string;
  expiresOn: string;
  issuingCountry: string;
}

/** 칸 이름. 백엔드 COMMON400_1 의 result 키(칸 경로)와 같다 */
export type TravelerField =
  | 'self'
  | 'nameKo'
  | 'familyName'
  | 'givenName'
  | 'birthDate'
  | 'gender'
  | 'nationality'
  | 'passport.number'
  | 'passport.expiresOn'
  | 'passport.issuingCountry';
export type TravelerErrors = Partial<Record<TravelerField, string>>;

export const TRAVELER_FIELDS: readonly TravelerField[] = [
  'self',
  'nameKo',
  'familyName',
  'givenName',
  'birthDate',
  'gender',
  'nationality',
  'passport.number',
  'passport.expiresOn',
  'passport.issuingCountry',
];

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const ENGLISH_NAME = /^[A-Z]+([ -][A-Z]+)*$/;
const PASSPORT_NUMBER = /^[A-Z0-9]{6,20}$/;
// Java String.strip() 처럼 앞뒤의 공백 문자를 지운다
const strip = (v: string) => v.replace(/^\s+|\s+$/gu, '');

/** 영문 이름을 백엔드처럼 고친다: 앞뒤 공백을 지우고, 안의 연속 공백을 하나로 줄이고, 대문자로 바꾼다 */
export const normalizeEnglishName = (v: string) => strip(v).replace(/\s+/g, ' ').toUpperCase();
/** 여권번호 · 국가 코드를 백엔드처럼 고친다: 앞뒤 공백을 지우고 대문자로 바꾼다 */
export const normalizeCode = (v: string) => strip(v).toUpperCase();

export const emptyTraveler = (self = false): TravelerDraft => ({
  self,
  nameKo: '',
  familyName: '',
  givenName: '',
  birthDate: '',
  gender: null,
  nationality: DEFAULT_COUNTRY,
});

export const emptyPassport = (): PassportDraft => ({
  number: '',
  expiresOn: '',
  issuingCountry: DEFAULT_COUNTRY,
});

/** 등록한 여행자의 기본 정보로 채운 값 (수정) */
export const draftOf = (t: Traveler): TravelerDraft => ({
  self: t.self,
  nameKo: t.nameKo ?? '',
  familyName: t.familyName,
  givenName: t.givenName,
  birthDate: t.birthDate,
  gender: t.gender,
  nationality: t.nationality,
});

/**
 * 여권 칸을 하나라도 바꿨는가. 번호 · 만료일을 적었거나 발급 국가를 처음 값(initialCountry)에서 바꿨으면 그렇다.
 * 바꿨으면 여권 전체(번호 · 만료일 · 발급 국가)를 확인하고 보낸다. 아무것도 바꾸지 않았으면 보내지 않는다(등록할 때 여권은 선택이다)
 */
export const passportTouched = (p: PassportDraft, initialCountry: string = DEFAULT_COUNTRY) =>
  strip(p.number) !== '' ||
  p.expiresOn !== '' ||
  normalizeCode(p.issuingCountry) !== initialCountry;

function englishNameError(value: string, label: '성' | '이름'): string | undefined {
  const name = normalizeEnglishName(value);
  if (!name) return `영문 ${label}을 입력해 주세요.`;
  if (name.length > NAME_MAX) return `영문 ${label}은 ${NAME_MAX}자 이하로 입력해 주세요.`;
  if (!ENGLISH_NAME.test(name)) {
    return `영문 ${label}은 여권에 적힌 대로 영문 · 공백 · 하이픈으로 입력해 주세요.`;
  }
  return undefined;
}

/** 기본 정보를 보내기 전에 확인한다. today 는 한국 날짜(YYYY-MM-DD)다 */
export function checkTraveler(d: TravelerDraft, today: string): TravelerErrors {
  const errors: TravelerErrors = {};
  const nameKo = strip(d.nameKo);
  if (nameKo.length > NAME_KO_MAX)
    errors.nameKo = `한글 이름은 ${NAME_KO_MAX}자 이하로 입력해 주세요.`;
  else if (CONTROL.test(nameKo))
    errors.nameKo = '한글 이름에 줄바꿈 같은 제어 문자는 쓸 수 없습니다.';
  const family = englishNameError(d.familyName, '성');
  if (family) errors.familyName = family;
  const given = englishNameError(d.givenName, '이름');
  if (given) errors.givenName = given;
  if (!d.birthDate) errors.birthDate = '생년월일을 입력해 주세요.';
  else if (!isCalendarDate(d.birthDate) || d.birthDate < BIRTH_MIN || d.birthDate > today) {
    errors.birthDate = '생년월일이 올바르지 않습니다.';
  }
  if (!d.gender) errors.gender = '성별을 골라 주세요.';
  if (!strip(d.nationality)) errors.nationality = '국적을 골라 주세요.';
  else if (!isCountryCode(d.nationality)) {
    errors.nationality = '국가는 두 글자 국가 코드로 보내 주세요(예: KR).';
  }
  return errors;
}

/** 여권을 보내기 전에 확인한다. 만료일 당일까지 유효하다 */
export function checkPassport(p: PassportDraft, today: string): TravelerErrors {
  const errors: TravelerErrors = {};
  const number = normalizeCode(p.number);
  if (!number) errors['passport.number'] = '여권번호를 입력해 주세요.';
  else if (!PASSPORT_NUMBER.test(number)) {
    errors['passport.number'] = '여권번호는 영문 · 숫자 6~20자로 입력해 주세요.';
  }
  if (!p.expiresOn) errors['passport.expiresOn'] = '여권 만료일을 입력해 주세요.';
  else if (!isCalendarDate(p.expiresOn)) {
    errors['passport.expiresOn'] = '여권 만료일이 올바르지 않습니다.';
  } else if (p.expiresOn < today) errors['passport.expiresOn'] = '유효기간이 지난 여권입니다.';
  if (!strip(p.issuingCountry)) errors['passport.issuingCountry'] = '여권 발급 국가를 골라 주세요.';
  else if (!isCountryCode(p.issuingCountry)) {
    errors['passport.issuingCountry'] = '국가는 두 글자 국가 코드로 보내 주세요(예: KR).';
  }
  return errors;
}

/** PUT /travelers/{id} 본문 */
export function updateBody(d: TravelerDraft): UpdateTravelerBody {
  const nameKo = strip(d.nameKo);
  return {
    self: d.self,
    nameKo: nameKo || null,
    familyName: normalizeEnglishName(d.familyName),
    givenName: normalizeEnglishName(d.givenName),
    birthDate: d.birthDate,
    gender: d.gender ?? 'FEMALE',
    nationality: normalizeCode(d.nationality),
  };
}

/** PUT /travelers/{id}/passport 본문 (등록할 때는 POST 본문의 passport) */
export function passportBody(p: PassportDraft): PassportBody {
  return {
    number: normalizeCode(p.number),
    expiresOn: p.expiresOn,
    issuingCountry: normalizeCode(p.issuingCountry),
  };
}

/** POST /travelers 본문. 여권은 적었을 때만 함께 보낸다 */
export function createBody(d: TravelerDraft, passport: PassportDraft | null): CreateTravelerBody {
  return { ...updateBody(d), ...(passport ? { passport: passportBody(passport) } : {}) };
}

/** 이 저장이 거절된 결과: 칸 아래에 보여 줄 말, 폼 위에 보여 줄 말, 목록을 다시 불러와야 하는가 */
export interface TravelerFailure {
  fields: TravelerErrors;
  message: string | null;
  /** 그사이 지워졌거나(TRAVELER404_1) 인원이 찼다(TRAVELER409_2): 목록을 다시 불러온다 */
  refresh: boolean;
  /** 이 여행자가 없어졌다(TRAVELER404_1): 편집을 닫는다 */
  gone: boolean;
}

/** 본인이 이미 있을 때의 안내 */
export const SELF_TAKEN =
  '본인 정보는 하나만 등록할 수 있습니다. 본인을 바꾸려면 기존 본인을 먼저 "본인 아님"으로 고쳐 주세요.';

/**
 * 여행자 API 가 거절했을 때. 칸 오류(COMMON400_1)는 서버 문구를 그 칸 아래에 그대로 둔다(키는 passport.number 처럼 칸 경로다).
 * prefix 는 여권만 따로 보낼 때(PUT …/passport) 서버의 키(number 등)에 붙일 앞부분이다.
 */
export function travelerFailure(error: unknown, prefix = ''): TravelerFailure {
  const result: TravelerFailure = { fields: {}, message: null, refresh: false, gone: false };
  const code = error instanceof ApiError ? error.code : undefined;
  const server = error instanceof ApiError ? error.serverMessage : undefined;
  switch (code) {
    case 'TRAVELER400_1':
      result.fields.birthDate = server ?? '생년월일이 올바르지 않습니다.';
      return result;
    case 'TRAVELER400_2':
      result.fields['passport.expiresOn'] = server ?? '유효기간이 지난 여권입니다.';
      return result;
    case 'TRAVELER409_1':
      result.fields.self = SELF_TAKEN;
      return result;
    case 'TRAVELER409_2':
      result.message = server ?? '여행자는 최대 10명까지 등록할 수 있습니다.';
      result.refresh = true;
      return result;
    case 'TRAVELER404_1':
      result.message = '여행자를 찾을 수 없습니다. 목록을 다시 불러왔습니다.';
      result.refresh = true;
      result.gone = true;
      return result;
  }
  if (error instanceof AccountChangedError) {
    result.message = error.message;
    return result;
  }
  const fields = fieldErrorsOf(error);
  const rest: string[] = [];
  for (const [key, text] of Object.entries(fields)) {
    const path = `${prefix}${key}` as TravelerField;
    if (TRAVELER_FIELDS.includes(path)) result.fields[path] = text;
    else rest.push(text);
  }
  if (Object.keys(fields).length > 0) {
    result.message = rest.length > 0 ? rest.join(' ') : null;
    return result;
  }
  if (error instanceof ApiError) {
    result.message =
      error.status < 400
        ? '저장했는지 확인하지 못했습니다. 목록을 다시 불러왔습니다.'
        : (server ?? `저장하지 못했습니다 (오류 ${error.status}). 잠시 뒤 다시 시도해 주세요.`);
    result.refresh = error.status < 400;
    return result;
  }
  result.message = '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
  return result;
}

/** 목록 한 줄의 이름: 영문 이름(여권 표기)과 한글 이름 */
export const travelerName = (t: Traveler) =>
  t.nameKo ? `${t.nameKo} (${t.familyName} ${t.givenName})` : `${t.familyName} ${t.givenName}`;

/** 이 번호의 여행자들 이름. 목록에 없는 사람은 없다고 적는다 (서명할 조건에서 조용히 빠뜨리지 않는다) */
export const travelerNames = (ids: readonly number[], travelers: readonly Traveler[]) =>
  ids
    .map((id) => travelers.find((t) => t.travelerId === id))
    .map((t) => (t ? travelerName(t) : '이름을 확인하지 못한 여행자'))
    .join(', ');

/** 목록 한 줄의 설명: 본인 여부 · 생년월일 · 성별 */
export const travelerFacts = (t: Traveler) =>
  `${t.self ? '본인' : '동반'}, ${t.birthDate.replaceAll('-', '.')}, ${t.gender === 'FEMALE' ? '여' : '남'}`;

/** 이 여권의 한 줄 설명: 가린 번호 · 만료일 · 발급 국가 */
export const passportLine = (p: NonNullable<Traveler['passport']>) =>
  `${p.numberMasked} · ${p.expiresOn.replaceAll('-', '.')} 만료 · ${countryName(p.issuingCountry)} 발급`;
