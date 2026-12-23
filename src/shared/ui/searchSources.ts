import type { BrandKey } from './brands';

/** 요금을 조회하는 곳: 항공권은 Duffel, 숙소는 LiteAPI */
export const SEARCH_SOURCES: BrandKey[] = ['duffel', 'liteapi'];

/** 조회하는 요금이 실제 판매 요금과 다를 수 있다는 안내. 출처를 적는 곳에 함께 적는다 */
export const SEARCH_SOURCES_NOTE =
  '항공권은 Duffel, 숙소는 LiteAPI의 테스트 환경에서 조회합니다. 테스트 환경의 요금이라 실제 요금과 다를 수 있습니다.';
