// Mock 문서함 · 예약 확정 메일. 백엔드(DocumentService · DocumentMailSender · DocumentErrorCode)와 같은 규칙 · 문구로 돌려준다.
// 메일 상태는 요청한 뒤 흐른 시간으로 정한다.
import type { Schemas } from '@/shared/api/client';
import { checkoutProgressOf, type MockCheckout } from './checkout';

type DocumentType = Schemas['DocumentType'];
type Mail = Schemas['TripMail'];

/**
 * 확정 메일 목 시나리오 (?mockScenario= 로 고른다. 내 여행 · 결제 완료 화면의 주소에 붙인다). 없으면 보낸 것(SENT)이 된다
 * - mailSimulated: 메일 연동이 꺼져 있어 실제로 보내지 않는다 (SIMULATED. 로컬 · 개발 백엔드의 기본값)
 * - mailFailed: 보내지 못하고 포기한다 (FAILED)
 */
const OUTCOMES: Partial<Record<string, Mail['status']>> = {
  mailsimulated: 'SIMULATED',
  mailfailed: 'FAILED',
};

/** 메일을 보내는 데 걸리는 시간. 화면에서 보내는 중이 보일 만큼, 테스트에서는 짧게 */
export const MAIL_MS = import.meta.env.MODE === 'test' ? 100 : 7_000;
const RESEND_LIMIT = 5;
const DAY_MS = 86_400_000;

export const DOCUMENT_ERRORS = {
  DOCUMENT409_1: [409, '확인 중인 예약이라 문서를 받을 수 없습니다.'],
  DOCUMENT409_2: [409, '취소하는 중이라 지금은 문서를 받을 수 없습니다.'],
  DOCUMENT409_3: [409, '취소한 여행은 결제 영수증만 받을 수 있습니다.'],
  DOCUMENT429_1: [429, '메일은 하루에 5번까지 다시 보낼 수 있습니다.'],
} as const;

const DOCUMENTS: Record<DocumentType, { title: string; suffix: string }> = {
  RECEIPT: { title: '결제 영수증', suffix: 'receipt' },
  FLIGHT: { title: '항공 예약 확정서', suffix: 'flight' },
  STAY: { title: '숙소 예약 확정서', suffix: 'stay' },
};
export const isDocumentType = (value: string): value is DocumentType =>
  Object.hasOwn(DOCUMENTS, value);

/** 마지막으로 요청한 메일. 예약이 끝나거나 취소가 끝나면 한 통을 요청하고, 다시 보내면 새 메일이 마지막이 된다 */
export function mailOf(order: MockCheckout, now: number, scenario: string | null): Mail | null {
  const { finishedAt, cancellation } = checkoutProgressOf(order, now);
  const times = [finishedAt, cancellation?.cancelledAt].map((at) => (at ? Date.parse(at) : 0));
  const requestedAt = Math.max(...times, order.mailResentAt?.at(-1) ?? 0);
  if (requestedAt === 0) return null;
  const outcome = OUTCOMES[scenario?.toLowerCase() ?? ''] ?? 'SENT';
  const status = now - requestedAt < MAIL_MS ? 'PENDING' : outcome;
  return {
    status,
    requestedAt: new Date(requestedAt).toISOString(),
    sentAt: status === 'SENT' ? new Date(requestedAt + MAIL_MS).toISOString() : null,
  };
}

/** 이 상태의 예약에서 받을 수 있는 문서. 받을 수 없는 상태면 그 까닭 (백엔드 DocumentService) */
export function documentsIn(
  status: Schemas['TripStatus'],
): DocumentType[] | 'DOCUMENT409_1' | 'DOCUMENT409_2' {
  if (status === 'UNDER_REVIEW') return 'DOCUMENT409_1';
  if (status === 'CANCELLING') return 'DOCUMENT409_2';
  return status === 'CANCELLED' ? ['RECEIPT'] : (Object.keys(DOCUMENTS) as DocumentType[]);
}

/** 문서함. 확인 중이거나 취소하는 중인 예약이면 문서는 비우고 메일 상태만 준다 */
export function documentsOf(
  trip: Schemas['TripSummary'],
  mail: Mail | null,
): Schemas['TripDocuments'] {
  const types = documentsIn(trip.status);
  return {
    documents: (typeof types === 'string' ? [] : types).map((type) => ({
      type,
      title: DOCUMENTS[type].title,
      fileName: fileNameOf(trip.orderNo, type),
    })),
    mail,
  };
}

export const fileNameOf = (orderNo: string, type: DocumentType | null) =>
  `trupass-${orderNo}${type ? `-${DOCUMENTS[type].suffix}` : ''}.pdf`;

/** 지금 메일을 다시 보낼 수 있는가: 여행마다 24시간에 5번까지 */
export const canResend = (order: MockCheckout, now: number) =>
  (order.mailResentAt ?? []).filter((at) => at > now - DAY_MS).length < RESEND_LIMIT;

/** 열어 볼 수 있는 한 쪽짜리 PDF. 글꼴을 싣지 않아 영문만 쓴다 */
export function pdfOf(text: string): string {
  const content = `BT /F1 18 Tf 60 760 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let file = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = file.length;
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = file.length;
  const rows = offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('');
  return `${file}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}
