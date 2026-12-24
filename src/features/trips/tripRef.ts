import { routes } from '@/app/routes';
import { positive } from '@/features/search/searchRef';

/** 여행 한 건의 주소: /trips/7. 여행 번호는 주문 번호와 같다 */
export const tripPath = (tripId: number) => `${routes.trips}/${tripId}`;

/** 공유받은 일정의 주소. token 을 아는 사람은 누구나 볼 수 있어 저장소 · 로그 · 분석에 남기지 않는다 */
export const sharedTripUrl = (token: string) =>
  `${window.location.origin}${routes.shared.replace(':token', encodeURIComponent(token))}`;

/** 주소의 여행 번호. 양의 정수가 아니면 null */
export const readTripId = (value: string | undefined) => positive(value ?? null);
