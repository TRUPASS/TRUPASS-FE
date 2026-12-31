import { routes } from '@/app/routes';
import { MANDATE_AGAIN } from '@/features/mandate/again';
import { payPaths } from '@/features/pay/checkoutRef';
import { searchPaths } from '@/features/search/searchRef';
import type { AutoPayment, AutoPaymentReason } from '@/shared/api/autoPayment';
import { formatMoney } from '@/shared/lib/format';

/** 기다리는 중이다. 아직 멈출 수 있다 */
export const autoPayWaiting = ({ status }: AutoPayment) =>
  status === 'PREPARING' || status === 'SCHEDULED';

/** 결제하지 않고(또는 못하고) 끝났다 */
export const autoPayUnpaid = ({ status }: AutoPayment) =>
  status === 'SKIPPED' || status === 'CANCELLED' || status === 'FAILED';

/** 확정 금액과 검색에서 본 금액. 통화는 금액과 함께 온다 */
export const autoPayMoney = ({ currency }: AutoPayment, amount: number) =>
  formatMoney(amount, currency ?? 'KRW');

// 결제하지 않은 까닭. 메일과 같은 문장이다 (백엔드 AutoPaymentResultMailer.sentence).
// OVER_PAYMENT_LIMIT 는 서명한 뒤 한도를 올렸어도 오므로(둘 중 작은 쪽을 본다) 서명한 금액도 함께 적는다.
// 사용자가 멈춘 경우에는 메일이 가지 않아 화면이 정한다
const SENTENCE: Record<AutoPaymentReason, string> = {
  SEARCH_FAILED: '검색을 끝내지 못했습니다.',
  TRAVELER_COUNT_MISMATCH: '검색한 인원과 고른 여행자 수가 다릅니다.',
  TRAVELER_CHANGED: '고른 여행자나 여권 정보가 지워졌습니다.',
  PASSPORT_EXPIRES: '여행이 끝나기 전에 만료되는 여권이 있습니다.',
  OVER_BUDGET: '확정 금액이 적어 주신 예산을 넘습니다.',
  OVER_TARGET: '확정 금액이 정해 두신 목표가를 넘습니다.',
  NIGHT_NOT_AGREED: '밤에 결제하는 데 동의하지 않으셨습니다.',
  TERMS_NOT_SIGNED: '서명하신 조건과 결제할 내용이 맞는지 확인하지 못했습니다.',
  OVER_PAYMENT_LIMIT: '확정 금액이 결제 권한의 1회 한도나 서명하신 최대 금액을 넘습니다.',
  OVER_MONTHLY_LIMIT: '확정 금액이 결제 권한의 남은 월 한도를 넘습니다.',
  MANDATE_UNAVAILABLE: '결제 권한이 폐기되거나 만료됐거나, 자동 결제를 허락하지 않습니다.',
  CARD_UNAVAILABLE: '결제할 카드를 쓸 수 없습니다.',
  DATE_CONFLICT: '같은 날짜에 이미 확정된 여행이 있습니다.',
  QUOTE_FAILED: '항공사나 숙소에서 확정 금액을 받지 못했습니다.',
  QUOTE_TOO_SHORT: '확정 금액의 유효시간이 너무 짧습니다.',
  QUOTE_EXPIRED: '확정 금액의 유효시간이 지났습니다.',
  NOTICE_NOT_SENT: '조합 안내 메일을 제때 보내지 못했습니다.',
  FEATURE_OFF: '지금은 자동 결제를 할 수 없습니다.',
  OTHER_PAYMENT_RUNNING: '다른 주문을 결제하는 중이었습니다.',
  CARD_DECLINED: '카드 결제가 승인되지 않았습니다.',
  BOOKING_FAILED: '항공이나 숙소를 예약하지 못했습니다.',
  UNDER_REVIEW: '결제나 예약을 자동으로 끝내지 못했습니다.',
  PAYMENT_FAILED: '결제를 끝내지 못했습니다.',
  USER: '화면에서 자동 결제를 멈췄습니다.',
  MAIL_LINK: '메일의 링크에서 자동 결제를 멈췄습니다.',
  SEARCH_CANCELED: '검색을 취소해 자동 결제도 멈췄습니다.',
  COMBINATION_CHANGED: '다른 조합을 골라 자동 결제를 멈췄습니다.',
  REVISION_REQUESTED: '수정 요청을 보내 자동 결제를 멈췄습니다.',
  DIRECT_PAYMENT: '직접 결제를 시작해 자동 결제를 멈췄습니다.',
  WITHDRAWN: '탈퇴해 자동 결제를 멈췄습니다.',
  UNKNOWN: '자동 결제하지 않았습니다.',
};

/** 결제하지 않은 까닭. 조건부 자동 결제가 끝난 까닭도 같은 문장으로 적는다 */
export const reasonText = (reason: AutoPaymentReason) => SENTENCE[reason];

export interface AutoPayStep {
  label: string;
  to: string;
  state?: unknown;
}

export interface AutoPayResult {
  title: string;
  reason: string;
  /** 돈이 빠졌는지. charge 를 보고만 적는다 */
  money: string;
  /** 이어서 할 일. 첫 번째가 큰 버튼이다 */
  steps: AutoPayStep[];
}

/** 까닭마다 먼저 할 일. 없으면 직접 결제가 먼저다 */
function firstStep({ reason, searchId, versionNo }: AutoPayment): AutoPayStep | null {
  switch (reason) {
    case 'SEARCH_FAILED':
    case 'SEARCH_CANCELED':
      return { label: '새 검색', to: routes.search };
    case 'TRAVELER_CHANGED':
    case 'PASSPORT_EXPIRES':
      return { label: '여행자 관리', to: routes.travelers };
    case 'OVER_PAYMENT_LIMIT':
    case 'OVER_MONTHLY_LIMIT':
    case 'MANDATE_UNAVAILABLE':
      return {
        label: '결제 권한 다시 등록',
        to: searchPaths.mandate({ searchId, versionNo }),
        state: MANDATE_AGAIN,
      };
    case 'CARD_UNAVAILABLE':
    case 'CARD_DECLINED':
      return { label: '결제수단 관리', to: routes.paymentMethods };
    case 'DATE_CONFLICT':
      return { label: '내 여행 보기', to: routes.trips };
    case 'OTHER_PAYMENT_RUNNING':
      return { label: '결제 내역 보기', to: routes.payments };
    default:
      return null;
  }
}

/** 결제하지 않고 끝난 자동 결제의 결과. 화면마다 같은 말을 쓴다 */
export function autoPayResult(auto: AutoPayment): AutoPayResult {
  const { status, reason, charge, checkoutId } = auto;
  const why = SENTENCE[reason ?? 'UNKNOWN'];
  if (charge === 'UNDER_REVIEW' || reason === 'UNDER_REVIEW') {
    return {
      title: '자동 결제를 확인하고 있습니다',
      reason: SENTENCE.UNDER_REVIEW,
      money:
        '결제와 예약, 환불을 운영자가 확인하고 있습니다. 확인이 끝날 때까지 같은 여행을 다시 결제하지 마세요.',
      steps: [
        checkoutId === null
          ? { label: '결제 내역 보기', to: routes.payments }
          : { label: '진행 상태 보기', to: payPaths.paying(checkoutId, auto) },
      ],
    };
  }
  const title =
    status === 'CANCELLED'
      ? '자동 결제를 멈췄습니다'
      : status === 'FAILED'
        ? '자동 결제를 하지 못했습니다'
        : '자동 결제하지 않았습니다';
  if (charge !== 'NONE' && charge !== 'REFUNDED') {
    // 돈이 빠졌는지 알 수 없으면 다시 결제하게 하지 않는다
    return {
      title,
      reason: why,
      money: '돈이 빠졌는지 여기에서 알 수 없습니다. 다시 결제하기 전에 결제 내역을 확인해 주세요.',
      steps: [{ label: '결제 내역 보기', to: routes.payments }],
    };
  }
  const first = firstStep(auto);
  // 1회 한도와 서명한 최대 금액 중 무엇을 넘었는지 모른다. 이미 한도를 올렸으면 다시 등록해도 소용없으므로 직접 결제를 먼저 권한다.
  // 결제 확인 화면이 지금의 한도를 보고, 넘으면 다시 등록하게 한다
  const directFirst = reason === 'OVER_PAYMENT_LIMIT';
  // 자동 결제가 만든 초안은 이어받지 않는다. 동의와 여행자를 직접 확인하고 새 주문으로 시작한다
  const direct: AutoPayStep[] =
    reason === 'SEARCH_FAILED' || reason === 'SEARCH_CANCELED'
      ? []
      : [
          { label: '직접 결제', to: searchPaths.checkout(auto) },
          { label: '조합 다시 보기', to: searchPaths.results(auto) },
        ];
  return {
    title,
    reason: why,
    money:
      charge === 'REFUNDED'
        ? '결제한 금액은 모두 환불했습니다. 카드사에 따라 며칠 걸릴 수 있습니다.'
        : '카드에서 돈이 빠지지 않았습니다.',
    steps:
      directFirst && first
        ? [direct[0]!, first, ...direct.slice(1)]
        : [...(first ? [first] : []), ...direct],
  };
}

/** 끝나지 않은 자동 결제를 볼 화면. 결제가 시작됐으면 결제 진행, 아니면 남은 시간 */
export const autoPayLink = (auto: AutoPayment): AutoPayStep =>
  auto.status === 'PAYING' && auto.checkoutId !== null
    ? { label: '결제 진행 보기', to: payPaths.paying(auto.checkoutId, auto) }
    : { label: '남은 시간 보기', to: searchPaths.autoPay(auto) };
