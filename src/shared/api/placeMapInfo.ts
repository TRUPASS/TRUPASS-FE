// 추천 장소의 평점과 실제 도보 시간 (Google Maps). 유료 호출이고 저장할 수 없는 값이다.
// 못 찾은 값은 없고, 그때는 추천 응답의 어림값을 쓴다. 한 곳의 값이 이상하면 그곳만 버린다.
import { authFetchAs } from '@/shared/auth/authFetch';
import { apiClient } from './client';
import {
  all,
  isCount,
  isId,
  isNumber,
  isText,
  Malformed,
  need,
  orNull,
  readResult,
  record,
  type Check,
} from './read';

export interface PlaceRating {
  value: number;
  count: number | null;
  /** Google Maps 의 그 장소 주소 */
  url: string | null;
}

/** 실제 길로 걸어가는 시간("도보 8분")과 거리("652m") */
export interface PlaceWalk {
  text: string;
  distance: string | null;
}

export interface PlaceMapInfo {
  /** 어느 추천의 장소인지. 보고 있는 추천과 다르면 쓰지 않는다 */
  recommendationNo: number;
  /** 값 옆에 그대로 적는 출처 ("Google Maps") */
  attribution: string;
  /** 도보 시간을 하나라도 보여 주면 함께 적는 안내 */
  walkNotice: string | null;
  /** 추천 응답의 장소 번호(no)로 찾는다 */
  places: Map<number, { rating: PlaceRating | null; walk: PlaceWalk | null }>;
}

/** 적어야 하는 글. 빈칸만 있으면 없는 것과 같다 */
const isPhrase: Check<string> = (v): v is string => isText(v) && v.trim() !== '';

const isRating: Check<number> = (v): v is number => isNumber(v) && v >= 1 && v <= 5;

function readPlace(raw: unknown) {
  const v = record(raw);
  const value = orNull(v.rating, isRating);
  const text = orNull(v.walk, isText);
  const rating: PlaceRating | null =
    value === null
      ? null
      : { value, count: orNull(v.ratingCount, isCount), url: orNull(v.ratingUrl, isText) };
  const walk: PlaceWalk | null =
    text === null ? null : { text, distance: orNull(v.distance, isText) };
  return { no: need(v.no, isId), rating, walk };
}

function readMapInfo(raw: unknown): PlaceMapInfo {
  const v = record(raw);
  // 출처를 적을 수 없으면 값도 보여 줄 수 없다
  const attribution = need(v.attribution, isPhrase);
  const walkNotice = isPhrase(v.walkNotice) ? v.walkNotice : null;
  const places: PlaceMapInfo['places'] = new Map();
  for (const place of all(v.places, placeOrNull)) {
    if (!place) continue;
    // 함께 적어야 하는 안내가 없으면 도보 시간은 쓰지 않는다
    places.set(place.no, { rating: place.rating, walk: walkNotice ? place.walk : null });
  }
  return { recommendationNo: need(v.recommendationNo, isId), attribution, walkNotice, places };
}

/** 값이 약속과 다른 장소는 null. 어림값이 남아 있으므로 나머지까지 버리지 않는다 */
function placeOrNull(raw: unknown) {
  try {
    return readPlace(raw);
  } catch (error) {
    if (error instanceof Malformed) return null;
    throw error;
  }
}

/** 가장 최근 추천의 값. 화면을 연 사람(owner)의 토큰으로만 보낸다 */
export const getPlaceMapInfo = async (owner: number, searchId: number, versionNo: number) =>
  readResult(
    await apiClient.GET('/searches/{searchId}/versions/{versionNo}/places/map-info', {
      params: { path: { searchId, versionNo } },
      fetch: authFetchAs(owner),
    }),
    readMapInfo,
  );
