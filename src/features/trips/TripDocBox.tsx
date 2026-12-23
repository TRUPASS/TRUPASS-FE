import type { ReactNode } from 'react';
import { useTripDocuments } from '@/shared/api/queries/tripDocuments';
import type { DocumentType, TripDocument, TripMail } from '@/shared/api/tripDocuments';
import type { TripDetail, TripSummary } from '@/shared/api/trips';
import { useSignedInUser } from '@/shared/auth/member';
import { cx } from '@/shared/lib/cx';
import { Icon } from '@/shared/ui/Icon';
import { Status } from '@/shared/ui/Status';
import { allDocsName, usePdf, useResendMail } from './docActions';
import { MailButton, PdfButton, Problem } from './DocButtons';
import { DocsGate, DocsHeld } from './DocsGate';
import { mailView } from './mailView';

/** 문서를 찾는 번호. 상세를 받지 못했거나 판매자가 번호를 주지 않았으면 뺀다 */
function numberOf(type: DocumentType, trip: TripSummary, detail: TripDetail | undefined) {
  if (type === 'RECEIPT') return `주문번호 ${trip.orderNo}`;
  const booked = type === 'FLIGHT' ? detail?.flight : detail?.stay;
  if (!booked?.bookingNo) return null;
  const name = 'airlineName' in booked ? booked.airlineName : booked.hotelName;
  return `${name} 예약번호 ${booked.bookingNo}`;
}

function Frame({ count, children }: { count?: number; children: ReactNode }) {
  return (
    <section className="pnl" id="docs">
      <div className="pnl-h jb">
        <div className="row g10">
          <Icon name="document" size={20} />
          <h2 className="t-h3">문서함</h2>
        </div>
        {count ? <span className="t-sm c3">{`${count}건`}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** 문서 한 줄: 이름과 찾는 번호, PDF 받기 */
function Row({
  tripId,
  doc,
  sub,
  first,
}: {
  tripId: number;
  doc: TripDocument;
  sub: string | null;
  first: boolean;
}) {
  const pdf = usePdf(tripId, doc.type, doc.fileName);
  return (
    <div className={cx('doc', first && 'first')}>
      <Icon name={doc.type === 'RECEIPT' ? 'document--pdf' : 'document'} size={20} className="c2" />
      <div className="g2 grow">
        <span className="t-md w5">{doc.title}</span>
        {sub && <span className="t-xs c3">{sub}</span>}
        <Problem text={pdf.problem} />
      </div>
      <PdfButton pdf={pdf} name={doc.title} size="sm" />
    </div>
  );
}

/** 모든 문서를 한 파일로 받는다 */
function AllDocs({ trip }: { trip: TripSummary }) {
  const pdf = usePdf(trip.tripId, null, allDocsName(trip.orderNo));
  return (
    <div className="pnl-f stack">
      {pdf.problem ? (
        <Problem text={pdf.problem} />
      ) : (
        <span className="t-sm c3 dt-only">모든 문서를 한 파일로 받습니다.</span>
      )}
      <PdfButton pdf={pdf} name="모든 문서" text="모두 PDF로 받기" />
    </div>
  );
}

/** 예약 확정 메일(취소한 여행이면 취소 메일)의 상태와 다시 보내기 */
function Mail({ trip, mail, late }: { trip: TripSummary; mail: TripMail | null; late: boolean }) {
  const email = useSignedInUser()?.email ?? '';
  const cancelled = trip.status === 'CANCELLED';
  const action = useResendMail(trip.tripId, mail, cancelled);
  const view = mailView(mail, { late, email, cancelled });
  return (
    <div className="pnl-f stack">
      <div className="g4 grow">
        <div className="row g8 wrap">
          <span className="t-md w5">{cancelled ? '예약 취소 메일' : '예약 확정 메일'}</span>
          {view.badge && <Status tone={view.badge.tone}>{view.badge.text}</Status>}
        </div>
        <div className="g2" role="status">
          {view.lines.map((line) => (
            <p key={line} className="t-sm c2">
              {line}
            </p>
          ))}
        </div>
        <Problem text={action.problem} />
      </div>
      <MailButton view={view} mail={action} />
    </div>
  );
}

function Docs({ trip, detail }: { trip: TripSummary; detail: TripDetail | undefined }) {
  const cancelled = trip.status === 'CANCELLED';
  const { query, late } = useTripDocuments(trip.tripId, cancelled);
  return (
    <Frame count={query.data?.documents.length}>
      <DocsGate query={query} status={trip.status} what="문서함">
        {({ documents, mail }) => (
          <>
            {documents.map((doc, i) => (
              <Row
                key={doc.type}
                tripId={trip.tripId}
                doc={doc}
                sub={numberOf(doc.type, trip, detail)}
                first={i === 0 && !query.isError}
              />
            ))}
            {/* 취소한 여행은 영수증 하나뿐이라 모두 받기를 따로 두지 않는다 */}
            {cancelled ? (
              <div className="pnl-f">
                <span className="t-sm c3">
                  취소한 여행은 환불 내역이 적힌 결제 영수증만 받을 수 있습니다.
                </span>
              </div>
            ) : (
              <AllDocs trip={trip} />
            )}
            <Mail trip={trip} mail={mail} late={late} />
          </>
        )}
      </DocsGate>
    </Frame>
  );
}

/**
 * 로그인한 사람의 문서함: 영수증 · 예약 확정서 PDF 와 확정 메일. 일정과 따로 읽어, 읽지 못해도 이 칸에서만 알린다.
 * 확인 중이거나 취소하는 중인 예약이면 문서를 묻지 않고 받을 수 없다고 알린다.
 */
export function TripDocBox({
  trip,
  detail,
}: {
  trip: TripSummary;
  detail: TripDetail | undefined;
}) {
  const { status } = trip;
  if (status === 'UNDER_REVIEW' || status === 'CANCELLING') {
    return (
      <Frame>
        <DocsHeld status={status} />
      </Frame>
    );
  }
  return <Docs trip={trip} detail={detail} />;
}
