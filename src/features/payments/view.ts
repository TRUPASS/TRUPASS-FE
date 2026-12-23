// 결제 한 건의 상태를 화면의 글로 옮긴다. 금액은 서버가 준 값만 적는다.
import { stampText } from '@/features/search/progressText';
import type { PaymentRow } from '@/shared/api/payments';
import { formatMoney } from '@/shared/lib/format';

interface PaymentView {
  tone?: 'ok' | 'warn' | 'run';
  text: string;
  /** 돌려준 금액이나 지금 하는 일 */
  note: string | null;
}

const NO_REFUND = '취소 수수료가 결제 금액과 같아 환불 금액이 없습니다.';

/** "환불 818,100원, 2026.12.23 14:30" */
function refundNote({ refundedAmount, currency, refundedAt }: PaymentRow): string {
  return [`환불 ${formatMoney(refundedAmount, currency)}`, stampText(refundedAt)]
    .filter(Boolean)
    .join(', ');
}

export function paymentView(row: PaymentRow): PaymentView {
  switch (row.status) {
    case 'PROCESSING':
      return { tone: 'run', text: '예약하는 중', note: null };
    case 'PAID':
      return { tone: 'ok', text: '결제 완료', note: null };
    case 'REFUNDING':
      return { tone: 'run', text: '환불하는 중', note: null };
    case 'REFUNDED':
      return { text: '전액 환불', note: refundNote(row) };
    case 'PARTIALLY_REFUNDED':
      return row.refundedAmount > 0
        ? { text: '수수료를 뺀 환불', note: refundNote(row) }
        : { text: '환불 없음', note: NO_REFUND };
    case 'UNDER_REVIEW':
      return {
        tone: 'warn',
        text: '확인 중',
        note:
          row.paidAt === null
            ? '결제됐는지 운영자가 확인하고 있습니다.'
            : '운영자가 확인하고 있습니다.',
      };
    default:
      return { tone: 'warn', text: '상태 확인 필요', note: null };
  }
}

/** 영수증을 받을 수 있는가. 확인 중이거나 돌려주는 중이면 서버가 주지 않는다 */
export const hasReceipt = ({ tripId, status }: PaymentRow) =>
  tripId !== null && status !== 'UNDER_REVIEW' && status !== 'REFUNDING';

/** 서버가 붙이는 이름과 같다 */
export const receiptName = (orderNo: string) => `trupass-${orderNo}-receipt.pdf`;
