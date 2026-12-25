// 여행자(탑승객 · 투숙객) 관리 (백엔드 TravelerController). 로그인이 필요하고 패스키 재확인은 없다.
// 여행자 · 여권 정보는 화면에 그리는 데만 쓴다: 저장소(localStorage · sessionStorage) · console · 분석 · 에러 리포트에 넣지 않는다.
import { authFetchAs } from '@/shared/auth/authFetch';
import { ApiError, apiClient, unwrap, unwrapResult, type Schemas } from './client';

export type TravelerGender = Schemas['Gender'];
/** POST /travelers 본문 */
export type CreateTravelerBody = Schemas['CreateTraveler'];
/** PUT /travelers/{travelerId} 본문 (여권은 바뀌지 않는다) */
export type UpdateTravelerBody = Schemas['UpdateTraveler'];
/** PUT /travelers/{travelerId}/passport 본문 */
export type PassportBody = Schemas['TravelerPassport'];

/** 등록한 여권. 번호 전체는 다시 내려오지 않는다 */
export interface Passport {
  /** 끝 4자리만 남기고 가린 번호 (예: *****5678) */
  numberMasked: string;
  /** YYYY-MM-DD */
  expiresOn: string;
  /** 두 글자 국가 코드 */
  issuingCountry: string;
}

export interface Traveler {
  travelerId: number;
  /** 회원 본인. 한 명만 본인일 수 있다 */
  self: boolean;
  /** 한글 이름. 없으면 null */
  nameKo: string | null;
  /** 영문 성 (대문자) */
  familyName: string;
  /** 영문 이름 (대문자) */
  givenName: string;
  /** YYYY-MM-DD */
  birthDate: string;
  gender: TravelerGender;
  /** 국적 (두 글자 국가 코드) */
  nationality: string;
  /** 여권 정보. 등록하지 않았으면 null */
  passport: Passport | null;
  /** 기본 정보나 여권 정보를 마지막으로 고친 시각. 읽지 못했으면 null */
  updatedAt: string | null;
}

export interface TravelerList {
  /** 등록할 수 있는 최대 인원 */
  maxCount: number;
  /** 본인이 맨 앞이고 나머지는 등록 순 */
  travelers: Traveler[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

function parsePassport(v: unknown): Passport | null | undefined {
  if (v === null || v === undefined) return null;
  if (!isRecord(v)) return undefined;
  const { numberMasked, expiresOn, issuingCountry } = v;
  if (!isText(numberMasked) || !isDay(expiresOn) || !isText(issuingCountry)) return undefined;
  return { numberMasked, expiresOn, issuingCountry };
}

/** 응답의 여행자 한 명을 읽는다. 쓰기 전에 꼭 있어야 할 값이 빠졌으면 null */
export function parseTraveler(v: unknown): Traveler | null {
  if (!isRecord(v)) return null;
  const { travelerId, self, nameKo, familyName, givenName, birthDate, gender, nationality } = v;
  if (typeof travelerId !== 'number' || !Number.isInteger(travelerId)) return null;
  if (typeof self !== 'boolean' || !isText(familyName) || !isText(givenName)) return null;
  if (!isDay(birthDate) || (gender !== 'FEMALE' && gender !== 'MALE') || !isText(nationality)) {
    return null;
  }
  const passport = parsePassport(v.passport);
  if (passport === undefined) return null;
  return {
    travelerId,
    self,
    nameKo: isText(nameKo) ? nameKo : null,
    familyName,
    givenName,
    birthDate,
    gender,
    nationality,
    passport,
    updatedAt: isText(v.updatedAt) && !Number.isNaN(Date.parse(v.updatedAt)) ? v.updatedAt : null,
  };
}

/** 응답이 약속한 형식이 아닐 때. 여행자 정보가 담긴 본문은 에러에 싣지 않는다 */
const malformed = (response: Response) => new ApiError(response.status, null);

function travelerOf<T extends { result?: unknown }>(res: {
  data?: T;
  error?: unknown;
  response: Response;
}): Traveler {
  const traveler = parseTraveler(unwrapResult(res));
  if (!traveler) throw malformed(res.response);
  return traveler;
}

/** 내 여행자 목록 */
export async function listTravelers(): Promise<TravelerList> {
  const res = await apiClient.GET('/travelers');
  const result: unknown = unwrapResult(res);
  if (
    !isRecord(result) ||
    typeof result.maxCount !== 'number' ||
    !Array.isArray(result.travelers)
  ) {
    throw malformed(res.response);
  }
  const travelers = result.travelers.map(parseTraveler);
  if (travelers.some((t) => t === null)) throw malformed(res.response);
  return { maxCount: result.maxCount, travelers: travelers as Traveler[] };
}

// 등록 · 수정 · 삭제는 화면에서 저장을 누른 사람(owner)의 토큰으로만 보낸다. 그사이 다른 계정으로 바뀌었으면 AccountChangedError 다:
// 앞 사람이 입력한 여행자(여권) 정보가 다음 사람의 계정에 저장되지 않게 한다

/** 여행자 등록 (여권은 함께 보내도 되고 나중에 넣어도 된다) */
export async function createTraveler(body: CreateTravelerBody, owner: number): Promise<Traveler> {
  return travelerOf(await apiClient.POST('/travelers', { body, fetch: authFetchAs(owner) }));
}

/** 기본 정보 전체 수정. 여권은 바뀌지 않는다 */
export async function updateTraveler(
  travelerId: number,
  body: UpdateTravelerBody,
  owner: number,
): Promise<Traveler> {
  return travelerOf(
    await apiClient.PUT('/travelers/{travelerId}', {
      params: { path: { travelerId } },
      body,
      fetch: authFetchAs(owner),
    }),
  );
}

/** 여권 넣기 · 바꾸기 */
export async function updatePassport(
  travelerId: number,
  body: PassportBody,
  owner: number,
): Promise<Traveler> {
  return travelerOf(
    await apiClient.PUT('/travelers/{travelerId}/passport', {
      params: { path: { travelerId } },
      body,
      fetch: authFetchAs(owner),
    }),
  );
}

/** 여권 지우기 (이미 없어도 성공) */
export async function deletePassport(travelerId: number, owner: number): Promise<Traveler> {
  return travelerOf(
    await apiClient.DELETE('/travelers/{travelerId}/passport', {
      params: { path: { travelerId } },
      fetch: authFetchAs(owner),
    }),
  );
}

/** 여행자 삭제 (result 없음) */
export async function deleteTraveler(travelerId: number, owner: number): Promise<void> {
  const res = await apiClient.DELETE('/travelers/{travelerId}', {
    params: { path: { travelerId } },
    fetch: authFetchAs(owner),
  });
  const data = unwrap(res);
  if (data.isSuccess === false) throw new ApiError(res.response.status, data);
}
