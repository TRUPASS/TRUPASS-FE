// 알림 한 건을 화면의 글과 갈 곳으로 옮긴다. 서버는 종류와 무엇에 대한 알림인지만 준다.
import { routes } from '@/app/routes';
import { payPaths } from '@/features/pay/checkoutRef';
import { searchPaths } from '@/features/search/searchRef';
import { tripPath } from '@/features/trips/tripRef';
import type { NotificationItem, NotificationType } from '@/shared/api/notifications';
import { seoulDate } from '@/shared/lib/seoulDate';
import type { IconName } from '@/shared/ui/icons';

interface Look {
  icon: IconName;
  title: string;
  text?: string;
  /** 누르면 갈 곳: 여행 상세 · 주문 진행 · 검색 결과 · 패스키 관리 · 조건부 자동 결제 */
  to?: 'trip' | 'order' | 'results' | 'passkeys' | 'watches';
  /** 바로 확인해야 하는 알림 */
  urgent?: boolean;
  /** 받은 날(한국 날짜)부터 days 일 동안만 title 이 맞다. 그 뒤에는 시점을 말하지 않는 제목으로 바꾼다 */
  until?: { days: number; title: string };
}

const LOOK: Record<NotificationType, Look> = {
  BOOKING_CONFIRMED: {
    icon: 'checkmark--outline',
    title: '예약이 확정됐습니다',
    text: '일정과 예약 확정서를 여행 화면에서 볼 수 있습니다.',
    to: 'trip',
  },
  BOOKING_FAILED: {
    icon: 'error',
    title: '예약하지 못했습니다',
    text: '결제한 금액이 있으면 모두 돌려드렸습니다. 카드사에 따라 며칠 걸릴 수 있습니다.',
    to: 'order',
  },
  BOOKING_UNDER_REVIEW: {
    icon: 'warning--alt',
    title: '운영자가 확인하고 있습니다',
    text: '예약이나 취소를 자동으로 끝내지 못했습니다. 확인이 끝날 때까지 결과가 정해지지 않습니다.',
    to: 'order',
  },
  BOOKING_CANCELLED: {
    icon: 'checkmark--outline',
    title: '예약을 취소했습니다',
    text: '환불 금액은 여행 화면에서 볼 수 있습니다.',
    to: 'trip',
  },
  CANCELLATION_REJECTED: {
    icon: 'warning--alt',
    title: '예약을 취소하지 못했습니다',
    text: '판매자가 취소를 받지 않았습니다. 예약은 그대로입니다.',
    to: 'trip',
  },
  DEPARTURE_SOON: {
    icon: 'calendar',
    title: '여행이 일주일 안으로 다가왔습니다',
    text: '일정과 예약 확정서를 여행 화면에서 볼 수 있습니다.',
    to: 'trip',
    // 서버는 늦어도 출발 닷새 전에 알린다. 닷새가 지났으면 이미 떠났을 수 있다
    until: { days: 5, title: '출발 전 안내' },
  },
  DEPARTURE_TOMORROW: {
    icon: 'plane',
    title: '여행이 내일 시작됩니다',
    text: '일정과 예약 확정서를 여행 화면에서 볼 수 있습니다.',
    to: 'trip',
    until: { days: 1, title: '출발 하루 전 안내' },
  },
  PASSKEY_RESET_REQUESTED: {
    icon: 'warning--alt',
    title: '패스키 초기화 요청을 받았습니다',
    text: '본인이 요청하지 않았다면 패스키 관리에서 바로 요청을 취소해 주세요.',
    to: 'passkeys',
    urgent: true,
  },
  PASSKEY_RESET_COMPLETED: {
    icon: 'fingerprint-recognition',
    title: '패스키를 초기화했습니다',
    text: '등록한 패스키와 카드를 지우고 결제 권한을 폐기했습니다. 새 패스키를 등록해 주세요.',
    to: 'passkeys',
  },
  AUTO_PAYMENT_NOT_PAID: {
    icon: 'warning--alt',
    title: '결제하지 않았습니다',
    text: '검색할 때 켠 자동 결제가 결제하지 않고 끝났습니다. 이유는 결과 화면에서 볼 수 있습니다.',
    to: 'results',
  },
  PRICE_WATCH_ENDED: {
    icon: 'warning--alt',
    title: '조건부 자동 결제가 끝났습니다',
    text: '목표가에 닿지 않았거나 결제할 수 없게 돼 결제하지 않고 끝났습니다. 이유는 관리 화면에서 볼 수 있습니다.',
    to: 'watches',
  },
  UNKNOWN: { icon: 'notification', title: '새 알림이 있습니다' },
};

/** 자동 결제는 첫 검색에만 켤 수 있어, 버전 번호가 오지 않아도 1이다 */
const AUTO_PAY_VERSION = 1;

function pathOf(
  to: Look['to'],
  { checkoutId, searchId }: Pick<NotificationItem, 'checkoutId' | 'searchId'>,
): string | null {
  if (to === 'passkeys') return routes.passkeys;
  if (to === 'watches') return routes.priceWatches;
  if (to === 'results') {
    return searchId === null
      ? null
      : searchPaths.results({ searchId, versionNo: AUTO_PAY_VERSION });
  }
  if (to === undefined || checkoutId === null) return null;
  return to === 'trip' ? tripPath(checkoutId) : payPaths.paying(checkoutId);
}

const DAY_MS = 86_400_000;

/** today(한국 날짜)가 at 의 한국 날짜부터 days 일 안인가 */
const within = (at: string, days: number, today: string) =>
  today < seoulDate(Date.parse(at) + days * DAY_MS);

export function noticeView(
  item: Pick<NotificationItem, 'type' | 'checkoutId' | 'searchId' | 'createdAt'>,
  /** 오늘의 한국 날짜 */
  today: string,
) {
  const { to, until, title, ...look } = LOOK[item.type];
  return {
    ...look,
    title: until && !within(item.createdAt, until.days, today) ? until.title : title,
    path: pathOf(to, item),
  };
}
