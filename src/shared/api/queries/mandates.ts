// 내 결제 권한. 등록 · 폐기한 뒤에는 받아 둔 값을 먼저 고치고 다시 불러온다.
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { getMandateCertificate, getMyMandate, type Mandate } from '../mandate';
import { queryKeys } from './keys';
import { retryOnce } from './searches';

/**
 * 캐시마다 지금까지 본 가장 큰 결제 권한 번호 (등록 응답 · 조회 결과 모두).
 * 다시 불러온 값이 없다(null)로 바뀌어도 순서를 잃지 않게 캐시와 따로 둔다
 */
const seenMandate = new WeakMap<QueryClient, number>();

/** 이 번호를 봤다고 적는다. 더 먼저 본 번호보다 작으면 false 다 (서버는 등록한 순서대로 번호를 붙인다) */
function noteMandate(queryClient: QueryClient, mandateId: number): boolean {
  if (mandateId < (seenMandate.get(queryClient) ?? 0)) return false;
  seenMandate.set(queryClient, mandateId);
  return true;
}

/** 지금 유효한 내 결제 권한. 없으면 data 가 null 이다. enabled 가 false 면 조회하지 않는다 */
export function useMyMandate({ enabled = true }: { enabled?: boolean } = {}) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: queryKeys.myMandate,
    queryFn: async () => {
      const mandate = await getMyMandate();
      // 조회로 받은 번호도 적어 두어, 그보다 먼저 등록한 권한의 응답이 늦게 와도 덮어쓰지 않게 한다
      if (mandate) noteMandate(queryClient, mandate.mandateId);
      return mandate;
    },
    enabled,
    // 다른 탭에서 등록 · 폐기했거나 유효기간이 지났을 수 있어 화면을 열 때마다 다시 묻는다
    staleTime: 0,
    retry: retryOnce,
  });
}

/**
 * 방금 등록한 결제 권한을 내 결제 권한으로 둔다. 다시 불러오지 못해도 등록한 권한이 보이게 한다.
 * 이미 받은 권한(등록 응답이나 조회 결과)보다 먼저 등록한 권한의 응답이 늦게 오면 고치지 않는다.
 */
export function useSetMyMandate() {
  const queryClient = useQueryClient();
  return (registered: Mandate) => {
    if (!noteMandate(queryClient, registered.mandateId)) return;
    queryClient.setQueryData<Mandate | null>(queryKeys.myMandate, registered);
  };
}

/**
 * 폐기한 결제 권한을 내 결제 권한에서 뺀다. 다시 불러오지 못해도 폐기한 권한이 남아 보이지 않게 한다.
 * 그사이 새로 등록한 권한은 그대로 둔다.
 */
export function useClearMyMandate() {
  const queryClient = useQueryClient();
  return (mandateId: number) => {
    // 폐기한 권한의 등록 응답이 늦게 와도 되살리지 않게, 이 번호까지는 지나간 것으로 적는다
    noteMandate(queryClient, mandateId + 1);
    queryClient.setQueryData<Mandate | null>(queryKeys.myMandate, (current) =>
      current?.mandateId === mandateId ? null : current,
    );
    // 받아 둔 증명서의 상태(유효)도 낡았다
    void queryClient.invalidateQueries({ queryKey: queryKeys.mandateCertificate(mandateId) });
  };
}

/** 결제 권한 한 건의 권한 증명서. mandateId 가 null 이거나 enabled 가 false 면 조회하지 않는다 */
export function useMandateCertificate(
  mandateId: number | null,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.mandateCertificate(mandateId ?? 0),
    queryFn: () => getMandateCertificate(mandateId!),
    enabled: enabled && mandateId !== null,
    retry: retryOnce,
  });
}

/** 등록 · 폐기 뒤에 내 결제 권한을 다시 불러오게 한다 */
export function useRefreshMyMandate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.myMandate });
}
