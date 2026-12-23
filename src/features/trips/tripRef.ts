import { routes } from '@/app/routes';
import { positive } from '@/features/search/searchRef';

/** 여행 한 건의 주소: /trips/7. 여행 번호는 주문 번호와 같다 */
export const tripPath = (tripId: number) => `${routes.trips}/${tripId}`;

/** 주소의 여행 번호. 양의 정수가 아니면 null */
export const readTripId = (value: string | undefined) => positive(value ?? null);
