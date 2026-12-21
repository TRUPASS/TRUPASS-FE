// Mock 여행자(탑승객 · 투숙객). 백엔드(TravelerReqDTO · TravelerResDTO · TravelerErrorCode)와 같은 규칙 · 문구로 돌려준다.
// 여행자 · 여권 정보는 메모리에만 둔다(저장소에 남기지 않는다). 새로고침하면 비워진다.
import { COUNTRY_CODES } from '@/features/travelers/countries';
import { isCalendarDate, seoulDate } from '@/shared/lib/seoulDate';

/** 한 사람이 등록할 수 있는 여행자 수 (백엔드 maxCount) */
export const TRAVELER_LIMIT = 10;

export interface MockTraveler {
  travelerId: number;
  userId: number;
  self: boolean;
  nameKo: string | null;
  familyName: string;
  givenName: string;
  birthDate: string;
  gender: 'FEMALE' | 'MALE';
  nationality: string;
  passport: { number: string; expiresOn: string; issuingCountry: string } | null;
  createdAt: string;
  updatedAt: string;
}

export const TRAVELER_ERRORS = {
  TRAVELER400_1: { status: 400, message: '생년월일이 올바르지 않습니다.' },
  TRAVELER400_2: { status: 400, message: '유효기간이 지난 여권입니다.' },
  TRAVELER404_1: { status: 404, message: '여행자를 찾을 수 없습니다.' },
  TRAVELER409_1: { status: 409, message: '본인 정보는 하나만 등록할 수 있습니다.' },
  TRAVELER409_2: { status: 409, message: '여행자는 최대 10명까지 등록할 수 있습니다.' },
} as const;
export type TravelerErrorCode = keyof typeof TRAVELER_ERRORS;

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const ENGLISH_NAME = /^[A-Z]+([ -][A-Z]+)*$/;
const strip = (v: string) => v.replace(/^\s+|\s+$/gu, '');
const COUNTRY = '국가는 두 글자 국가 코드로 보내 주세요(예: KR).';

type Read<T> = { ok: T } | { errors: Record<string, string> };

/** 기본 정보(self · nameKo · 영문 이름 · 생년월일 · 성별 · 국적)를 읽는다. 백엔드처럼 고친 뒤 검사한다 */
export function readProfile(
  body: unknown,
): Read<Omit<MockTraveler, 'travelerId' | 'userId' | 'passport' | 'createdAt' | 'updatedAt'>> {
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const nameKo = typeof b.nameKo === 'string' ? strip(b.nameKo) : '';
  if (nameKo.length > 20) errors.nameKo = '한글 이름은 20자 이하로 입력해 주세요.';
  else if (CONTROL.test(nameKo))
    errors.nameKo = '한글 이름에 줄바꿈 같은 제어 문자는 쓸 수 없습니다.';
  const name = (v: unknown) =>
    typeof v === 'string' ? strip(v).replace(/\s+/g, ' ').toUpperCase() : '';
  const familyName = name(b.familyName);
  const givenName = name(b.givenName);
  for (const [key, value, label] of [
    ['familyName', familyName, '성'],
    ['givenName', givenName, '이름'],
  ] as const) {
    if (!value) errors[key] = `영문 ${label}을 입력해 주세요.`;
    else if (value.length > 40) errors[key] = `영문 ${label}은 40자 이하로 입력해 주세요.`;
    else if (!ENGLISH_NAME.test(value)) {
      errors[key] = `영문 ${label}은 여권에 적힌 대로 영문 · 공백 · 하이픈으로 입력해 주세요.`;
    }
  }
  if (!isCalendarDate(b.birthDate)) errors.birthDate = '생년월일을 입력해 주세요.';
  if (b.gender !== 'FEMALE' && b.gender !== 'MALE') errors.gender = '성별을 골라 주세요.';
  const nationality = typeof b.nationality === 'string' ? strip(b.nationality).toUpperCase() : '';
  if (!nationality) errors.nationality = '국적을 골라 주세요.';
  else if (!COUNTRY_CODES.includes(nationality)) errors.nationality = COUNTRY;
  if (Object.keys(errors).length > 0) return { errors };
  return {
    ok: {
      self: b.self === true,
      nameKo: nameKo || null,
      familyName,
      givenName,
      birthDate: b.birthDate as string,
      gender: b.gender as 'FEMALE' | 'MALE',
      nationality,
    },
  };
}

/** 여권을 읽는다. prefix 는 등록 본문 안의 여권이면 'passport.' 다 */
export function readPassport(
  body: unknown,
  prefix = '',
): Read<NonNullable<MockTraveler['passport']>> {
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const number = typeof b.number === 'string' ? strip(b.number).toUpperCase() : '';
  if (!number) errors[`${prefix}number`] = '여권번호를 입력해 주세요.';
  else if (!/^[A-Z0-9]{6,20}$/.test(number)) {
    errors[`${prefix}number`] = '여권번호는 영문 · 숫자 6~20자로 입력해 주세요.';
  }
  if (!isCalendarDate(b.expiresOn)) errors[`${prefix}expiresOn`] = '여권 만료일을 입력해 주세요.';
  const country = typeof b.issuingCountry === 'string' ? strip(b.issuingCountry).toUpperCase() : '';
  if (!country) errors[`${prefix}issuingCountry`] = '여권 발급 국가를 골라 주세요.';
  else if (!COUNTRY_CODES.includes(country)) errors[`${prefix}issuingCountry`] = COUNTRY;
  if (Object.keys(errors).length > 0) return { errors };
  return { ok: { number, expiresOn: b.expiresOn as string, issuingCountry: country } };
}

/** 범위 검사(칸 검사 다음): 생년월일 1900-01-01 ~ 오늘, 여권 만료일은 오늘부터 (한국 날짜) */
export function rangeError(
  birthDate: string | null,
  expiresOn: string | null,
): TravelerErrorCode | null {
  const today = seoulDate(Date.now());
  if (birthDate !== null && (birthDate < '1900-01-01' || birthDate > today)) return 'TRAVELER400_1';
  if (expiresOn !== null && expiresOn < today) return 'TRAVELER400_2';
  return null;
}

/** 응답의 여행자 (여권번호는 끝 4자리만) */
export function travelerView(t: MockTraveler) {
  return {
    travelerId: t.travelerId,
    self: t.self,
    nameKo: t.nameKo,
    familyName: t.familyName,
    givenName: t.givenName,
    birthDate: t.birthDate,
    gender: t.gender,
    nationality: t.nationality,
    passport: t.passport
      ? {
          numberMasked:
            '*'.repeat(Math.max(0, t.passport.number.length - 4)) + t.passport.number.slice(-4),
          expiresOn: t.passport.expiresOn,
          issuingCountry: t.passport.issuingCountry,
        }
      : null,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}
