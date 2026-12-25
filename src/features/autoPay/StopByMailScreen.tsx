import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { OpenLinkShell } from '@/app/layout/OpenLinkShell';
import { routes } from '@/app/routes';
import { cancelAutoPaymentByToken } from '@/shared/api/autoPayment';
import { ApiError } from '@/shared/api/client';
import { useMyAutoPayment } from '@/shared/api/queries/autoPayments';
import { useSignedInUser } from '@/shared/auth/member';
import { Button } from '@/shared/ui/Button';
import { Spinner } from '@/shared/ui/Status';
import { autoPayLink } from './result';

/** 주소의 # 뒤에 실려 온 토큰. 없으면 null */
const tokenIn = (hash: string) => new URLSearchParams(hash.replace(/^#/, '')).get('token') || null;

type Outcome = 'CANCELLED' | 'SKIPPED' | 'STARTED' | 'UNUSABLE' | 'UNSURE';

/** 멈추기를 보낸 결과. 서버가 멈췄다고 답했을 때만 멈춘 것이다. 답을 받지 못했거나 모르는 답이면 단정하지 않는다 */
function outcomeOf(status: string | undefined, error: Error | null): Outcome | null {
  if (status === 'CANCELLED' || status === 'SKIPPED') return status;
  if (error instanceof ApiError) {
    if (error.code === 'AUTOPAY409_2') return 'STARTED';
    // 토큰의 모양이 맞지 않는 것(COMMON400_1)도 쓸 수 없는 링크다
    if (error.code === 'AUTOPAY404_2' || error.code === 'COMMON400_1') return 'UNUSABLE';
  }
  return status !== undefined || error ? 'UNSURE' : null;
}

const RESULT: Record<Outcome, { title: string; text: string }> = {
  CANCELLED: {
    title: '자동 결제를 멈췄습니다',
    text: '결제하지 않았습니다. 이 화면은 닫아도 됩니다.',
  },
  SKIPPED: {
    title: '이미 결제하지 않고 끝났습니다',
    text: '이 자동 결제는 결제하지 않고 끝나 더 멈출 것이 없습니다.',
  },
  STARTED: {
    title: '이미 결제가 시작돼 멈출 수 없습니다',
    text: '내 여행에서 예약을 확인해 주세요. 예약이 끝났으면 거기에서 취소할 수 있습니다.',
  },
  UNUSABLE: {
    title: '쓸 수 없는 링크입니다',
    text: '이 링크로는 자동 결제를 멈출 수 없습니다. 조합을 알린 메일의 링크를 다시 열어 주세요.',
  },
  UNSURE: {
    title: '멈췄는지 확인하지 못했습니다',
    text: '자동 결제가 아직 멈추지 않았을 수 있습니다. 다시 눌러 주세요. 여러 번 눌러도 됩니다.',
  },
};

const Box = ({ children }: { children: ReactNode }) => (
  <section className="pnl">
    <div className="pnl-b g16">{children}</div>
  </section>
);

/** 로그인해 있고 기다리는 자동 결제가 있으면 그 화면으로 잇는다. 메일을 받은 사람과 다른 계정일 수 있어 누구의 것인지 적는다 */
function MyPending() {
  const { data } = useMyAutoPayment(useSignedInUser()?.userId);
  if (!data?.pending) return null;
  const { label, to } = autoPayLink(data.pending);
  return (
    <div className="g8">
      <p className="t-sm c2">지금 로그인한 계정에 끝나지 않은 자동 결제가 있습니다.</p>
      <div className="row">
        <Button to={to} reloadDocument>
          {label}
        </Button>
      </div>
    </div>
  );
}

/** 토큰으로 멈춘다. 화면을 여는 것만으로는 보내지 않는다: 메일 서비스가 링크를 미리 열어 볼 수 있다 */
function StopWith({ token }: { token: string }) {
  const stop = useMutation({
    mutationFn: () => cancelAutoPaymentByToken(token),
    // 연결이 끊겼으면 나중에 보내려고 미뤄 두지 않고 바로 알린다
    networkMode: 'always',
  });
  const outcome = stop.isPending ? null : outcomeOf(stop.data, stop.error);
  const box = useRef<HTMLDivElement>(null);
  // 누른 버튼이 사라지면 초점을 결과로 옮긴다
  const done = outcome !== null && outcome !== 'UNSURE';
  useEffect(() => {
    if (done) box.current?.focus();
  }, [done]);

  return (
    <Box>
      <div ref={box} className="g8" role="status" tabIndex={-1}>
        {outcome ? (
          <>
            <h2 className="t-h3">{RESULT[outcome].title}</h2>
            <p className="t-md c2">{RESULT[outcome].text}</p>
          </>
        ) : (
          <>
            <p className="t-md">
              버튼을 누르면 메일로 알린 조합을 결제하지 않습니다. 이 화면을 여는 것만으로는 멈추지
              않습니다.
            </p>
            <p className="t-sm c2">조합과 금액은 메일에서 확인해 주세요.</p>
          </>
        )}
      </div>
      {!done && (
        <Button
          kind="pri"
          size="lg"
          className="fill"
          disabled={stop.isPending}
          onClick={() => stop.mutate()}
        >
          {stop.isPending && <Spinner />}
          {stop.isPending ? '멈추는 중' : '자동 결제 멈추기'}
        </Button>
      )}
      {outcome === 'STARTED' && (
        <Button size="lg" className="fill" to={routes.trips} reloadDocument>
          내 여행 보기
        </Button>
      )}
      {outcome === 'UNUSABLE' && <MyPending />}
    </Box>
  );
}

/**
 * 메일에서 자동 결제 멈추기 (/auto-payment/stop#token=…). 로그인 없이 열리고, 로그인해 있어도 로그인 정보를 보내지 않는다.
 * 토큰은 주소에서 꺼내 화면의 상태로만 두고 바로 주소에서 지운다. 새로고침하면 사라지므로 메일의 링크를 다시 열어야 한다.
 * 조합과 금액은 서버가 주지 않아 적지 않는다.
 */
export function StopByMailScreen() {
  const { hash, pathname, search } = useLocation();
  const navigate = useNavigate();
  const [token, setToken] = useState(() => tokenIn(hash));
  // 같은 탭에서 다른 메일의 링크를 열면 문서는 그대로고 # 뒤만 바뀐다. 새 링크에 토큰이 없으면 앞의 토큰도 버린다.
  // 아래에서 주소를 지워 # 뒤가 빈 것은 새 링크가 아니다
  const given = tokenIn(hash);
  if (hash && given !== token) setToken(given);
  useEffect(() => {
    if (hash) void navigate(pathname + search, { replace: true });
  }, [hash, pathname, search, navigate]);

  return (
    <OpenLinkShell title="자동 결제 멈추기">
      {token === null ? (
        <Box>
          <p className="t-md">
            멈출 자동 결제를 알 수 없습니다. 조합을 알린 메일의 [자동 결제 멈추기] 링크를 다시 열어
            주세요.
          </p>
          <MyPending />
        </Box>
      ) : (
        <StopWith key={token} token={token} />
      )}
    </OpenLinkShell>
  );
}
