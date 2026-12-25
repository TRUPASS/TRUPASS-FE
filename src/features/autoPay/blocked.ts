import { routes } from '@/app/routes';
import { MANDATE_AGAIN } from '@/features/mandate/again';
import type { MyAutoPayment } from '@/shared/api/autoPayment';
import { autoPayLink, type AutoPayStep } from './result';

type Block = NonNullable<MyAutoPayment['blocked']>;

export interface BlockGuide {
  text: string;
  link?: AutoPayStep;
}

const AGAIN = { label: '결제 권한 다시 등록', to: routes.mandate, state: MANDATE_AGAIN };

/** 자동 결제를 켤 수 없는 까닭과 갈 곳. 모르는 코드면 서버가 준 문장만 보여 준다. pending: 기다리는 자동 결제 */
export function blockGuide(
  { code, message }: Block,
  pending: MyAutoPayment['pending'],
): BlockGuide {
  switch (code) {
    case 'MANDATE404_2':
      return { text: message, link: { label: '결제 권한 등록', to: routes.mandate } };
    // 서버의 문장은 폐기하라고 하지만, 새로 등록하면 새 권한이 이전 권한을 대신한다
    case 'MANDATE409_2':
      return {
        text: '지금 결제 권한은 자동 결제를 허락하지 않습니다. 결제 승인 방식을 자동 결제로 골라 다시 등록해 주세요.',
        link: AGAIN,
      };
    case 'MANDATE422_1':
      return {
        text: '자동 결제를 하려면 결제 권한에서 항공권과 숙소를 모두 허용해야 합니다. 다시 등록해 주세요.',
        link: AGAIN,
      };
    case 'PAYMENT404_2':
      return { text: message, link: { label: '결제수단 관리', to: routes.paymentMethods } };
    case 'AUTOPAY409_1':
      return pending ? { text: message, link: autoPayLink(pending) } : { text: message };
    default:
      return { text: message };
  }
}
