import { routes } from '@/app/routes';
import { positive } from '@/features/search/searchRef';
import type { SearchKey } from '@/shared/api/queries/searches';

/** 주소의 checkoutId. 없거나 양의 정수가 아니면 null */
export const readCheckoutId = (params: URLSearchParams) => positive(params.get('checkoutId'));

/** 주소의 다른 값은 그대로 두고 checkoutId 만 적는다. null 이면 지운다 */
export function withCheckoutId(params: URLSearchParams, checkoutId: number | null) {
  const next = new URLSearchParams(params);
  if (checkoutId === null) next.delete('checkoutId');
  else next.set('checkoutId', String(checkoutId));
  return next;
}

const query = (checkoutId: number, key?: SearchKey | null) => {
  const params = new URLSearchParams({ checkoutId: String(checkoutId) });
  if (key) {
    params.set('searchId', String(key.searchId));
    params.set('versionNo', String(key.versionNo));
  }
  return params.toString();
};

// 결제 화면의 주소. 주문 번호와 검색 번호만 싣는다 (여행자 · 토큰은 주소에 두지 않는다)
export const payPaths = {
  /** 주문을 적어 둔 결제 확인: 그 주문이 승인됐는지부터 보고, 승인 전이면 초안을 이어받는다 */
  approving: (checkoutId: number, key: SearchKey) => `${routes.checkout}?${query(checkoutId, key)}`,
  /** 결제 진행: /pay/processing?checkoutId=7&searchId=12&versionNo=1 */
  paying: (checkoutId: number, key?: SearchKey | null) =>
    `${routes.paying}?${query(checkoutId, key)}`,
  /** 결제 완료: /pay/complete?checkoutId=7 */
  complete: (checkoutId: number) => `${routes.complete}?${query(checkoutId)}`,
};
