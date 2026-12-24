import { useRef, useState } from 'react';
import { ApiError } from '@/shared/api/client';
import { useReloadTrips } from '@/shared/api/queries/tripDocuments';
import { useEditTripShare, useTripShare } from '@/shared/api/queries/tripShare';
import { createTripShare, revokeTripShare, type TripShareLink } from '@/shared/api/tripShare';
import type { TripSummary } from '@/shared/api/trips';
import { useSignedInUser } from '@/shared/auth/member';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Field';
import { Modal } from '@/shared/ui/Modal';
import { Note, Spinner } from '@/shared/ui/Status';
import { codeOf, reasonOf } from './docActions';
import { Problem } from './DocButtons';
import { LoadFailed, Loading } from './LoadNotice';
import { sharedTripUrl } from './tripRef';
import { yearDate } from './tripView';

/** 화면이 아는 여행이 낡았다: 없는 여행(404_1) · 확정된 여행이 아니거나 끝난 지 7일이 지났다(409_2) */
const TRIP_CHANGED: readonly (string | undefined)[] = ['TRIP404_1', 'TRIP409_2'];

/** 만든 링크의 주소: 복사하거나, 기기의 공유 창이 있으면 그 창으로 보낸다 */
function ShareAddress({
  link,
  title,
  focus,
}: {
  link: TripShareLink;
  title: string;
  /** 방금 만들었다. 만들기 버튼이 사라졌으므로 다음에 누를 버튼으로 초점을 옮긴다 */
  focus: boolean;
}) {
  const url = sharedTripUrl(link.token);
  const input = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState<string | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setSaid('주소를 복사했습니다.');
    } catch {
      // 브라우저가 복사를 막았다
      input.current?.select();
      setSaid('복사하지 못해 주소를 선택해 두었습니다. 직접 복사해 주세요.');
    }
  };
  const send = async () => {
    setSaid(null);
    try {
      await navigator.share({ title, url });
    } catch (error) {
      // 보내지 않고 닫은 것은 실패가 아니다
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setSaid('공유 창을 열지 못했습니다. 주소를 복사해 보내 주세요.');
    }
  };

  return (
    <div className="g8">
      <Input
        ref={input}
        icon="link"
        readOnly
        value={url}
        aria-label="공유 주소"
        onFocus={(e) => e.target.select()}
      />
      <div className="row g8 wrap">
        <Button kind="pri" icon="copy" autoFocus={focus} onClick={() => void copy()}>
          주소 복사
        </Button>
        {typeof navigator.share === 'function' && (
          <Button icon="share" onClick={() => void send()}>
            다른 앱으로 보내기
          </Button>
        )}
      </div>
      <p className="t-sm c2" role="status">
        {said}
      </p>
    </div>
  );
}

/**
 * 일정 공유 창. 누가 무엇을 언제까지 보는지 먼저 알리고, 확인한 뒤에만 링크를 만든다. 창을 여는 것으로는 만들지 않는다.
 * 끊기도 한 번 더 묻는다: 이미 보낸 링크가 닫히고 다시 만들면 주소가 바뀌어 되돌릴 수 없다.
 */
function ShareDialog({
  trip,
  owner,
  onClose,
}: {
  trip: TripSummary;
  owner: number;
  onClose: () => void;
}) {
  const query = useTripShare(trip.tripId, owner);
  const { put, reload } = useEditTripShare(trip.tripId, owner);
  const reloadTrips = useReloadTrips();
  const running = useRef(false);
  const [work, setWork] = useState<'create' | 'revoke' | null>(null);
  /** [공유 끊기]를 눌러 한 번 더 묻는 중 */
  const [asking, setAsking] = useState(false);
  /** 누른 버튼이 사라지므로 이어서 초점을 둘 버튼 */
  const [focus, setFocus] = useState<'copy' | 'ask' | 'create' | null>(null);
  const [revoked, setRevoked] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // 다시 확인하지 못했으면 앞서 받은 링크가 이미 닫혔을 수 있어 보여 주지 않는다
  const failed = query.isError;
  const link = failed ? undefined : query.data;
  const ask = (next: boolean) => {
    setFocus(next ? null : 'ask');
    setAsking(next);
    setProblem(null);
  };

  const run = async (kind: 'create' | 'revoke') => {
    if (running.current) return;
    running.current = true;
    setWork(kind);
    setFocus(kind === 'create' ? 'copy' : 'create');
    setRevoked(false);
    setProblem(null);
    try {
      if (kind === 'create') {
        await put(await createTripShare(trip.tripId, owner));
      } else {
        await revokeTripShare(trip.tripId, owner);
        await put(null);
        setRevoked(true);
      }
    } catch (error) {
      setProblem(
        reasonOf(
          error,
          kind === 'create'
            ? '공유 링크를 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.'
            : '공유를 끊었는지 확인하지 못했습니다. 지금 링크를 다시 확인합니다.',
        ),
      );
      if (TRIP_CHANGED.includes(codeOf(error))) void reloadTrips();
      // 답을 받지 못했을 뿐 서버에서는 만들어졌거나 끊겼을 수 있다. 지금 링크를 다시 읽는다
      else if (!(error instanceof ApiError && error.status < 500)) void reload();
    } finally {
      running.current = false;
      setWork(null);
      setAsking(false);
    }
  };

  const working = work !== null;
  return (
    <Modal
      title="일정 공유"
      onClose={working ? undefined : onClose}
      foot={
        link && asking ? (
          <>
            <Button key="keep" autoFocus disabled={working} onClick={() => ask(false)}>
              그대로 두기
            </Button>
            <Button
              key="revoke"
              kind="pri"
              disabled={working}
              aria-busy={working}
              onClick={() => void run('revoke')}
            >
              {working && <Spinner />}
              {working ? '끊는 중' : '끊고 링크 닫기'}
            </Button>
          </>
        ) : (
          <>
            {link && (
              <Button key="ask" autoFocus={focus === 'ask'} onClick={() => ask(true)}>
                공유 끊기
              </Button>
            )}
            <Button key="close" disabled={working} onClick={onClose}>
              닫기
            </Button>
            {link === null && (
              <Button
                key="create"
                kind="pri"
                icon={working ? undefined : 'link'}
                autoFocus={focus === 'create'}
                disabled={working}
                aria-busy={working}
                onClick={() => void run('create')}
              >
                {working && <Spinner />}
                {working ? '링크 만드는 중' : '링크 만들기'}
              </Button>
            )}
          </>
        )
      }
    >
      <div className="pnl-b g12">
        <ul className="g4 t-md">
          <li>링크를 아는 사람은 누구나 로그인하지 않고 항공편 · 숙소 · 날짜를 볼 수 있습니다.</li>
          <li>여행자 이름 · 예약번호 · 결제 금액은 보이지 않습니다.</li>
          <li>
            {link
              ? `${yearDate(link.openUntil)}까지 열립니다. 그 전에도 끊을 수 있습니다.`
              : '여행이 끝나고 7일 뒤까지 열립니다. 그 전에도 끊을 수 있습니다.'}
          </li>
        </ul>
        {failed ? (
          <LoadFailed
            text="지금 공유하고 있는지 확인하지 못했습니다."
            retry={() => void query.refetch()}
            busy={query.isFetching}
          />
        ) : (
          link === undefined && <Loading text="지금 공유하고 있는지 확인하는 중입니다" />
        )}
        {link && (
          <ShareAddress key={link.token} link={link} title={trip.title} focus={focus === 'copy'} />
        )}
        {link && asking && (
          <Note tone="y" icon="warning--alt">
            공유를 끊으면 이미 보낸 링크가 바로 닫힙니다. 다시 만들면 주소가 바뀝니다.
          </Note>
        )}
        <p className="t-sm c2" role="status">
          {revoked && link === null && '공유를 끊었습니다. 앞서 보낸 링크는 더 열리지 않습니다.'}
        </p>
        <Problem text={problem} />
      </div>
    </Modal>
  );
}

/** 확정된 여행의 일정을 링크로 공유한다 */
export function ShareTrip({ trip }: { trip: TripSummary }) {
  const owner = useSignedInUser()?.userId;
  /** 창을 연 사람. 다른 계정으로 바뀌면 앞 사람의 창은 닫힌다 */
  const [opener, setOpener] = useState<number | null>(null);
  return (
    <div className="pnl-f stack">
      <p className="t-sm c2 grow">함께 볼 사람에게 항공편과 숙소 일정을 링크로 보냅니다.</p>
      <Button icon="share" onClick={() => setOpener(owner ?? null)}>
        일정 공유
      </Button>
      {owner !== undefined && opener === owner && (
        <ShareDialog trip={trip} owner={owner} onClose={() => setOpener(null)} />
      )}
    </div>
  );
}
