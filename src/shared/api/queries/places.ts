// 장소 추천 API: 고른 숙소 주변의 추천 장소. 검색 한 건의 한 버전마다 가장 최근 추천 하나를 둔다.
// GET 은 가장 최근 추천을 돌려주고, 아직 없으면 404(PLACE404_2)다. POST 는 새로 만들며 10~30초 걸린다.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { session } from '@/shared/auth/session';
import { ApiError, apiClient, type Schemas } from '../client';
import { queryKeys } from './keys';
import { resultOf, retryOnce, type Combination, type SearchKey } from './searches';

export type PlaceRecommendation = Schemas['PlaceRecommendation'];
export type PlaceGroup = Schemas['PlaceGroup'];
export type RecommendedPlace = Schemas['RecommendedPlace'];
export type PlaceReview = Schemas['PlaceReview'];
export type PlaceSource = Schemas['PlaceSource'];
export type PlaceSourceSummary = Schemas['PlaceSourceSummary'];
export type RecommendPlacesBody = Schemas['RecommendPlacesBody'];

/** 아직 만든 추천이 없다. 실패가 아니라 "없음"으로 본다 */
export const PLACE_NONE = 'PLACE404_2';
/** 같은 검색 버전의 추천을 이미 만드는 중이다 (POST 409) */
export const PLACE_MAKING = 'PLACE409_1';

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

/**
 * 추천을 새로 만든다(10~30초). 요청 문장이 있으면 그 조건을 더해 다시 찾는다.
 * 받은 추천의 숙소가 지금 받아 둔 조합의 숙소와 같을 때만 GET 값을 바꾸고, 다르거나 조합을 모르면 GET 을 다시 부른다.
 * 보낸 뒤 로그아웃했거나 다른 사람으로 바뀌었으면 받은 값을 넣지 않는다.
 * context.before 는 보낼 때 받아 둔 추천 번호다(없으면 null). 만드는 중(PLACE409_1)이면 화면이 이 값으로 새 추천이 생겼는지 본다.
 */
export function useRecommendPlaces({ searchId, versionNo }: SearchKey) {
  const client = useQueryClient();
  const key = queryKeys.places(searchId, versionNo);
  return useMutation({
    onMutate: () => ({
      userId: session.get()?.user.userId,
      before: client.getQueryData<PlaceRecommendation | null>(key)?.recommendationNo ?? null,
    }),
    mutationFn: async (body?: RecommendPlacesBody) =>
      resultOf(
        await apiClient.POST('/searches/{searchId}/versions/{versionNo}/places', {
          ...path({ searchId, versionNo }),
          body: body ?? {},
        }),
      ),
    onSuccess: async (recommendation, _body, sent) => {
      const sameUser = () => sent.userId === session.get()?.user.userId;
      if (!sameUser()) return;
      // 진행 중인 GET 이 늦게 돌아와(아직 없음 = null) 새 추천을 덮지 않게 먼저 멈춘다
      await client.cancelQueries({ queryKey: key });
      if (!sameUser()) return;
      const combination = client.getQueryData<Combination>(
        queryKeys.combination(searchId, versionNo),
      );
      if (!sameStay(recommendation, combination)) {
        // 요청을 보낸 뒤 숙소를 바꿨다(또는 지금 조합을 모른다): 예전 숙소 기준 추천은 넣지 않고 다시 묻는다
        void client.invalidateQueries({ queryKey: key });
        return;
      }
      client.setQueryData(key, recommendation);
    },
  });
}

/** 추천의 기준 숙소가 지금 받아 둔 조합의 숙소와 같은가. hotel.current 는 만들 때의 값이라 따로 확인한다 */
export function sameStay(
  recommendation: Pick<PlaceRecommendation, 'hotel'>,
  combination: Pick<Combination, 'stay'> | undefined,
): boolean {
  return !!combination && recommendation.hotel.stayOfferId === combination.stay.stayOfferId;
}
