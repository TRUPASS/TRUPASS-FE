import type { BrandKey } from './brands';

/** 요금을 조회하는 곳: 항공권은 Duffel, 숙소는 LiteAPI */
export const SEARCH_SOURCES: BrandKey[] = ['duffel', 'liteapi'];

/** 조회하는 요금이 실제 판매 요금과 다를 수 있다는 안내. 출처를 적는 곳에 함께 적는다 */
export const SEARCH_SOURCES_NOTE =
  '항공권은 Duffel, 숙소는 LiteAPI의 테스트 환경에서 조회합니다. 테스트 환경의 요금이라 실제 요금과 다를 수 있습니다.';

/** 조회하지 않고 예시 데이터를 보여 주는 화면의 안내 */
export const SAMPLE_NOTE = '화면의 항공권, 숙소, 요금과 회사 이름은 시안용 예시입니다.';
