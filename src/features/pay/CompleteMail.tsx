import { allDocsName, usePdf, useResendMail } from '@/features/trips/docActions';
import { MailButton, PdfButton, Problem } from '@/features/trips/DocButtons';
import { DocsGate } from '@/features/trips/DocsGate';
import { mailView } from '@/features/trips/mailView';
import { useTripDocuments } from '@/shared/api/queries/tripDocuments';
import type { TripMail } from '@/shared/api/tripDocuments';
import type { TripSummary } from '@/shared/api/trips';
import { useSignedInUser } from '@/shared/auth/member';
import { Icon } from '@/shared/ui/Icon';
import { Status } from '@/shared/ui/Status';

function MailState({
  trip,
  mail,
  late,
}: {
  trip: TripSummary;
  mail: TripMail | null;
  late: boolean;
}) {
  const email = useSignedInUser()?.email ?? '';
  const pdf = usePdf(trip.tripId, null, allDocsName(trip.orderNo));
  const action = useResendMail(trip.tripId, mail, trip.status === 'CANCELLED');
  const view = mailView(mail, { late, email });
  return (
    <>
      <div className="pnl-b g4">
        <div className="g4" role="status">
          {view.badge && <Status tone={view.badge.tone}>{view.badge.text}</Status>}
          {view.lines.map((line, i) => (
            <p key={line} className={i === 0 ? 't-md' : 't-sm c3'}>
              {line}
            </p>
          ))}
        </div>
        <Problem text={action.problem} />
        <Problem text={pdf.problem} />
      </div>
      <div className="pnl-f">
        <span className="t-sm c3 dt-only">PDF는 내 여행 &gt; 문서함에서도 받을 수 있습니다.</span>
        <div className="acts">
          <MailButton view={view} mail={action} />
          <PdfButton pdf={pdf} name="모든 문서" text="모두 PDF로 받기" />
        </div>
      </div>
    </>
  );
}

/** 결제 완료의 메일 상태와 PDF. 읽지 못해도 결제 완료 안내는 그대로 두고 이 칸에서만 알린다 */
export function CompleteMail({ trip }: { trip: TripSummary }) {
  const { query, late } = useTripDocuments(trip.tripId, trip.status === 'CANCELLED');
  return (
    <section className="pnl">
      <div className="pnl-h">
        <div className="row g10">
          <Icon name="email" size={20} />
          <h2 className="t-h3">예약 확정 메일</h2>
        </div>
      </div>
      <DocsGate query={query} status={trip.status} what="메일 상태">
        {({ mail }) => <MailState trip={trip} mail={mail} late={late} />}
      </DocsGate>
    </section>
  );
}
