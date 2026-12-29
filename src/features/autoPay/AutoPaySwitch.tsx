import { useId, useState } from 'react';
import { Link } from 'react-router';
import { travelerName } from '@/features/travelers/form';
import { TravelerManager } from '@/features/travelers/TravelerManager';
import { cx } from '@/shared/lib/cx';
import { formatKrw } from '@/shared/lib/format';
import { Button } from '@/shared/ui/Button';
import { Checkbox } from '@/shared/ui/Check';
import { Modal } from '@/shared/ui/Modal';
import { Note, Spinner, Status } from '@/shared/ui/Status';
import type { BlockGuide } from './blocked';
import { TestPaymentNote } from './TestPaymentNote';
import { TRAVELERS_MAX, type AutoPayChoice } from './useAutoPayChoice';
import { WaitField } from './WaitField';

/** 스위치 칸. 켠 채로 시작할 수 없으면 여기로 초점을 옮긴다 */
export const AUTO_PAY_ID = 'auto-pay';

const PICK_GUIDE = '문장에 적은 인원만큼 골라 주세요. 다르면 자동 결제하지 않습니다.';

function Blocked({ text, link }: BlockGuide) {
  return (
    <Note tone="y" icon="warning--alt">
      <div className="g4">
        <span>{text}</span>
        {link && (
          <Link className="lnk w5" to={link.to} state={link.state}>
            {link.label}
          </Link>
        )}
      </div>
    </Note>
  );
}

/** 고른 여행자. [고르기 · 수정]은 결제 확인과 같은 창이다 */
function Travelers({ auto, busy }: { auto: AutoPayChoice; busy: boolean }) {
  const { travelers, picked, ids } = auto;
  const [open, setOpen] = useState(false);
  return (
    <div className="g8">
      <div className="row jb g12">
        <h3 className="t-md w6">여행자</h3>
        <Button kind="txt" size="sm" disabled={busy} onClick={() => setOpen(true)}>
          고르기 · 수정
        </Button>
      </div>
      <p className="t-sm c2">{PICK_GUIDE}</p>
      {travelers.isLoading && (
        <div className="row g8" role="status">
          <Spinner />
          <span className="t-sm c2">여행자를 불러오는 중입니다</span>
        </div>
      )}
      {travelers.isError && !travelers.data && (
        <div className="row g12 wrap" role="alert">
          <span className="t-sm">여행자 목록을 불러오지 못했습니다.</span>
          <Button size="sm" icon="renew" onClick={() => void travelers.refetch()}>
            다시 시도
          </Button>
        </div>
      )}
      {travelers.data && picked.length === 0 && (
        <p className="t-sm c3">아직 고른 여행자가 없습니다.</p>
      )}
      {picked.length > 0 && (
        <ul className="g4" aria-label="자동 결제로 예약할 여행자">
          {picked.map((t) => (
            <li key={t.travelerId} className="row jb g12">
              <span className="t-md">{travelerName(t)}</span>
              <Status tone={t.passport ? 'ok' : 'warn'}>
                {t.passport ? '여권 정보 입력됨' : '여권 정보 없음'}
              </Status>
            </li>
          ))}
        </ul>
      )}
      {auto.expired && (
        <div role="status">
          <Note tone="y" icon="warning--alt">
            여권 유효기간이 지난 여행자가 있습니다. 해외 여행이면 자동 결제하지 않습니다.
          </Note>
        </div>
      )}
      {open && (
        <Modal
          title="자동 결제로 예약할 여행자 고르기"
          sub={`${PICK_GUIDE} 여기서 등록 · 수정한 여행자는 설정의 여행자 목록에도 저장됩니다.`}
          onClose={() => setOpen(false)}
          foot={
            <>
              <span className="t-sm c2 num grow">{`${ids.length}명 고름 (${TRAVELERS_MAX}명까지)`}</span>
              <Button kind="pri" onClick={() => setOpen(false)}>
                완료
              </Button>
            </>
          }
        >
          <TravelerManager pick={{ need: TRAVELERS_MAX, chosen: ids, onChange: auto.choose }} />
        </Modal>
      )}
    </div>
  );
}

/** 결제할 카드와 한도. 지금 결제 권한에 적힌 값 그대로다 */
function CardAndLimits({ mandate }: Pick<AutoPayChoice, 'mandate'>) {
  const mine = mandate.isError ? undefined : mandate.data;
  return (
    <div className="g8">
      <h3 className="t-md w6">결제할 카드와 한도</h3>
      {mine ? (
        <div className="g4 num">
          <span className="t-md">
            {`${mine.paymentMethod.cardCompany} ···· ${mine.paymentMethod.cardLast4}`}
          </span>
          <span className="t-sm c2">
            {`1회 ${formatKrw(mine.perPaymentLimit)} · 월 ${formatKrw(mine.monthlyLimit)} (이번 달 ${formatKrw(mine.monthlyUsedAmount)} 사용)`}
          </span>
          <span className="t-sm c2">확정 금액이 1회 한도를 넘으면 결제하지 않습니다.</span>
        </div>
      ) : mandate.isFetching ? (
        <p className="t-sm c2" role="status">
          결제 권한을 확인하는 중입니다.
        </p>
      ) : (
        <div className="row g12 wrap" role="alert">
          <span className="t-sm">결제할 카드와 한도를 확인하지 못했습니다.</span>
          <Button size="sm" icon="renew" onClick={() => void mandate.refetch()}>
            다시 시도
          </Button>
        </div>
      )}
    </div>
  );
}

/** 새 검색의 자동 결제 칸. 늘 꺼진 채로 시작하고, 켜면 여행자 · 동의 · 카드와 한도를 보여 준다 */
export function AutoPaySwitch({ auto, busy }: { auto: AutoPayChoice; busy: boolean }) {
  const { on, blocked } = auto;
  const noteId = useId();
  if (!auto.shown) return null;
  return (
    <section
      id={AUTO_PAY_ID}
      className={cx('pnl', 'home-ap', on && 'on')}
      aria-label="AI 자동 결제"
      tabIndex={-1}
    >
      <div className="pnl-b g12">
        <Checkbox
          role="switch"
          className="toggle"
          textClassName="w6"
          checked={on}
          // 켤 수 없을 때도 이미 켠 것은 끌 수 있다
          disabled={busy || (!on && blocked !== null)}
          aria-describedby={noteId}
          onChange={(e) => auto.turn(e.target.checked)}
        >
          AI 자동 결제
        </Checkbox>
        <div>
          <p id={noteId} className="t-sm c2">
            켜고 검색하면 결제 버튼을 누르지 않아도 1순위 조합을 결제합니다. 검색을 시작할 때
            패스키로 한 번 서명하고, 결제 전에는 화면이나 메일에서 멈출 수 있습니다. 이번 검색에만
            적용됩니다.
          </p>
          <div className="home-ap-b g8" role="status">
            {on && <TestPaymentNote />}
            {blocked && <Blocked {...blocked} />}
          </div>
        </div>
        {on && (
          <>
            <Travelers auto={auto} busy={busy} />
            <WaitField
              id="auto-pay-wait"
              value={auto.waitMinutes}
              disabled={busy}
              onChange={auto.wait}
            />
            <Checkbox
              className="top"
              checked={auto.agreed}
              disabled={busy}
              onChange={(e) => auto.agree(e.target.checked)}
            >
              예약에 필요한 여행자 정보를 항공사와 숙소에 제공하는 데 동의합니다.
            </Checkbox>
            <CardAndLimits mandate={auto.mandate} />
          </>
        )}
      </div>
    </section>
  );
}
