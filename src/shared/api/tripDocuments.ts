// 여행 문서함 (백엔드 DocumentController): 영수증 · 확정서 목록과 PDF, 예약 확정 메일. 로그인이 필요하다.
// PDF 에는 여행자 이름이 있다. 받은 파일은 돌려주기만 하고 캐시 · 저장소 · 로그에 남기지 않는다.
import { authFetchAs } from '@/shared/auth/authFetch';
import { ApiError, apiClient, unwrap, type Schemas } from './client';
import { all, isOneOf, isRecord, isText, isTime, need, readResult, record } from './read';

export type DocumentType = Schemas['DocumentType'];
export type TripDocument = Schemas['TripDocument'];
/** UNKNOWN: 응답에서 상태를 읽지 못했다 (나중에 생긴 상태 등). 보냈다고도 못 보냈다고도 하지 않는다 */
export type MailStatus = Schemas['MailStatus'] | 'UNKNOWN';

export interface TripMail {
  status: MailStatus;
  /** 보내 달라고 한 시각. 상태를 읽지 못했으면 null */
  requestedAt: string | null;
  /** 발송 서비스가 받은 시각. SENT 일 때만 있다 */
  sentAt: string | null;
}

export interface TripDocuments {
  /** 받을 수 있는 문서 가운데 아는 것 */
  documents: TripDocument[];
  /** 확인 중인 예약이라 서버가 문서를 주지 않는다(빈 목록). 모르는 문서만 온 것과 다르다 */
  held: boolean;
  /** 가장 최근에 요청한 메일. 보낸 적이 없으면 null */
  mail: TripMail | null;
}

const isDocumentType = isOneOf<DocumentType>('RECEIPT', 'FLIGHT', 'STAY');
const isMailStatus = isOneOf<Schemas['MailStatus']>('PENDING', 'SENT', 'SIMULATED', 'FAILED');

const UNKNOWN_MAIL: TripMail = { status: 'UNKNOWN', requestedAt: null, sentAt: null };

/** 메일 상태를 읽지 못해도 문서는 받을 수 있어야 하므로 실패로 만들지 않는다 */
function readMail(raw: unknown): TripMail {
  if (!isRecord(raw) || !isMailStatus(raw.status) || !isTime(raw.requestedAt)) return UNKNOWN_MAIL;
  return {
    status: raw.status,
    requestedAt: raw.requestedAt,
    sentAt: isTime(raw.sentAt) ? raw.sentAt : null,
  };
}

/** 문서 목록과 마지막 메일 상태. 없거나 남의 여행이거나 예약이 끝나지 않았으면 TRIP404_1 */
export async function getTripDocuments(tripId: number): Promise<TripDocuments> {
  const res = await apiClient.GET('/trips/{tripId}/documents', { params: { path: { tripId } } });
  return readResult(res, (raw) => {
    const v = record(raw);
    const documents = all(v.documents, record);
    return {
      held: documents.length === 0,
      documents: documents
        // 나중에 생긴 문서는 무엇인지 모르므로 뺀다. 문서함 전체를 못 보게 하지 않는다
        .filter((doc) => isDocumentType(doc.type))
        .map(({ type, title, fileName }) => ({
          type: need(type, isDocumentType),
          title: need(title, isText),
          fileName: need(fileName, isText),
        })),
      mail: v.mail == null ? null : readMail(v.mail),
    };
  });
}

// PDF 와 다시 보내기는 버튼을 누른 사람(owner)의 토큰으로만 보낸다. 그사이 다른 계정으로 바뀌었으면 AccountChangedError 다

/** PDF 한 건. type 이 null 이면 모든 문서를 담은 한 파일. 확인 중인 예약이면 DOCUMENT409_1 */
export async function getTripPdf(
  tripId: number,
  type: DocumentType | null,
  owner: number,
): Promise<Blob> {
  const res = await apiClient.GET('/trips/{tripId}/documents/pdf', {
    params: { path: { tripId }, query: type ? { type } : {} },
    parseAs: 'blob',
    fetch: authFetchAs(owner),
  });
  const file: Blob | undefined = unwrap(res);
  // 성공 응답인데 PDF 가 아니다(빈 응답 · 안내 페이지 등). 열리지 않는 파일을 저장하지 않는다
  if (!file?.size || !file.type.startsWith('application/pdf')) {
    throw new ApiError(res.response.status, undefined);
  }
  return file;
}

/** 확정 메일을 가입 이메일로 다시 보낸다. 이미 보내는 중이면 그 메일의 상태가 온다. 24시간에 5번을 넘으면 DOCUMENT429_1 */
export async function resendTripMail(tripId: number, owner: number): Promise<TripMail> {
  const res = await apiClient.POST('/trips/{tripId}/documents/mail', {
    params: { path: { tripId } },
    fetch: authFetchAs(owner),
  });
  return readResult(res, readMail);
}
