// 장소 추천 API: 고른 숙소 주변의 추천 장소. 검색 한 건의 한 버전마다 가장 최근 추천 하나를 둔다.
// GET 은 가장 최근 추천을 돌려주고, 아직 없으면 404(PLACE404_2)다. POST 는 새로 만들며 10~30초 걸린다.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiClient, type Schemas } from '../client';
import { queryKeys } from './keys';
import { resultOf, retryOnce, type SearchKey } from './searches';

export type PlaceRecommendation = Schemas['PlaceRecommendation'];
export type PlaceGroup = Schemas['PlaceGroup'];
export type RecommendedPlace = Schemas['RecommendedPlace'];
export type PlaceReview = Schemas['PlaceReview'];
export type PlaceSource = Schemas['PlaceSource'];
export type PlaceSourceSummary = Schemas['PlaceSourceSummary'];
export type RecommendPlacesBody = Schemas['RecommendPlacesBody'];

/** 아직 만든 추천이 없다. 실패가 아니라 "없음"으로 본다 */
export const PLACE_NONE = 'PLACE404_2';

const path = ({ searchId, versionNo }: SearchKey) => ({
  params: { path: { searchId, versionNo } },
});

/** 가장 최근 추천. 아직 없으면 null */
export function usePlaces({ searchId, versionNo }: SearchKey) {
  return useQuery({
    queryKey: queryKeys.places(searchId, versionNo),
    queryFn: async (): Promise<PlaceRecommendation | null> => {
      try {
        return resultOf(
          await apiClient.GET(
            '/searches/{searchId}/versions/{versionNo}/places',
            path({ searchId, versionNo }),
          ),
        );
      } catch (error) {
        if (error instanceof ApiError && error.code === PLACE_NONE) return null;
        throw error;
      }
    },
    // 숙소를 바꾼 뒤 돌아오면 hotel.current 가 달라지므로 화면을 열 때마다 다시 묻는다
    staleTime: 0,
    retry: retryOnce,
  });
}

/** 추천을 새로 만든다(10~30초). 받은 추천으로 GET 값을 바꾼다. 요청 문장이 있으면 그 조건을 더해 다시 찾는다 */
export function useRecommendPlaces({ searchId, versionNo }: SearchKey) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body?: RecommendPlacesBody) =>
      resultOf(
        await apiClient.POST('/searches/{searchId}/versions/{versionNo}/places', {
          ...path({ searchId, versionNo }),
          body: body ?? {},
        }),
      ),
    onSuccess: (recommendation) =>
      client.setQueryData(queryKeys.places(searchId, versionNo), recommendation),
  });
}
