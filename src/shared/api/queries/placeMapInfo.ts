import { useQuery } from '@tanstack/react-query';
import { getPlaceMapInfo } from '../placeMapInfo';
import { queryKeys } from './keys';
import type { SearchKey } from './searches';

/**
 * 추천 장소의 평점과 실제 도보 시간 (Google Maps). 추천(recommendationNo) 하나에 한 번만 부른다.
 * 유료 호출이라 실패해도, 창에 다시 초점이 오거나 다시 연결돼도 저절로 다시 부르지 않는다.
 * Google 약관에 따라 저장하지 않는다: 화면을 벗어나면 캐시에서도 바로 버린다(gcTime 0).
 * 보고 있는 추천의 값이 아니면(그사이 다른 추천이 생겼으면) undefined 다.
 */
export function usePlaceMapInfo(
  { searchId, versionNo }: SearchKey,
  owner: number | undefined,
  recommendationNo: number | undefined,
  { enabled }: { enabled: boolean },
) {
  const query = useQuery({
    queryKey: queryKeys.placeMapInfo(owner ?? 0, searchId, versionNo, recommendationNo ?? 0),
    queryFn: () => getPlaceMapInfo(owner!, searchId, versionNo),
    enabled: enabled && owner !== undefined && recommendationNo !== undefined,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return query.data?.recommendationNo === recommendationNo ? query.data : undefined;
}
