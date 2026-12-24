import { useState } from 'react';
import { searchPaths } from '@/features/search/searchRef';
import { passportLine, travelerFacts, travelerName } from '@/features/travelers/form';
import { TravelerManager } from '@/features/travelers/TravelerManager';
import type { CheckoutDraft } from '@/shared/api/checkout';
import { cx } from '@/shared/lib/cx';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';
import { Note, Spinner, Status } from '@/shared/ui/Status';
import type { TravelerSelection } from './usePickTravelers';

// 여권 영문 이름 자리. 회원은 OO, 동반자도 특정 인물로 보이지 않게 기호로 둔다. [이름, 관계, 생년월일과 성별]
const PAX = [
  ['OOO / OO', '본인', '1994.03.22, 여'],
  ['△△△ / △△', '동반 1', '1993.07.09, 남'],
] as const;

/** 로그인 없이 화면만 볼 때: 디자인 그대로의 예시 */
export function SampleTravelers() {
  return (
    <section className="pnl">
      <div className="pnl-h jb">
        <div className="row g10">
          <h2 className="t-h3">탑승객 · 투숙객</h2>
          <span className="t-sm c3">성인 2명</span>
        </div>
        <Button kind="txt" size="sm">
          수정
        </Button>
      </div>
      {PAX.map(([name, role, birth], i) => (
        <div key={name} className={cx('pax', i === 0 && 'first')}>
          <span className="nm t-md w5">{name}</span>
          <span className="t-sm c2 grow">{`${role}, ${birth}`}</span>
          <Status tone="ok">여권 정보 입력됨</Status>
        </div>
      ))}
    </section>
  );
}

/** 탑승객 · 투숙객 칸의 제목. 고를 것이 남았으면 결제 금액 칸이 여기로 초점을 옮긴다 */
export const PAY_TRAVELERS_ID = 'pay-pax-h';

/**
 * 고른 탑승객 · 투숙객. [고르기 · 수정]은 설정의 여행자 화면과 같은 목록 · 편집을 창으로 띄운다.
 * 고른 것은 화면이 usePickTravelers 로 들고 있고, 결제 금액 칸이 그 여행자로 주문 초안을 만든다.
 */
export function PayTravelers({
  selection,
  locked = false,
  draft = null,
  onRetry = () => void selection.query.refetch(),
}: {
  selection: TravelerSelection;
  /** 금액을 확인하거나 승인하는 중이라 고칠 수 없다 */
  locked?: boolean;
  /** 지금 승인을 기다리는 초안. 여권 만료일이 가까운지는 서버가 입국일로 정해 초안에 적어 준다 */
  draft?: CheckoutDraft | null;
  /** 여행자를 불러오지 못했을 때의 [다시 시도]. 없으면 여행자만 다시 읽는다 */
  onRetry?: () => void;
}) {
  const { searchKey, version, query, need, needUnknown, ids, picked, missing, noPassport } =
    selection;
  const [open, setOpen] = useState(false);
  const expiresSoon = (travelerId: number) =>
    draft?.travelers.some((t) => t.travelerId === travelerId && t.passportExpiresSoon) ?? false;

  return (
    <section className="pnl" aria-labelledby={PAY_TRAVELERS_ID}>
      <div className="pnl-h jb">
        <div className="row g10">
          <h2 id={PAY_TRAVELERS_ID} className="t-h3" tabIndex={-1}>
            탑승객 · 투숙객
          </h2>
          <span className="t-sm c3 num">
            {need !== null
              ? `성인 ${need}명 · ${ids.length}명 고름`
              : needUnknown
                ? '인원 확인 못 함'
                : '인원 확인 중'}
          </span>
        </div>
        <Button
          kind="txt"
          size="sm"
          disabled={need === null || locked}
          onClick={() => setOpen(true)}
        >
          고르기 · 수정
        </Button>
      </div>
      {needUnknown && (
        <div className="pnl-b g8" role="alert">
          <p className="t-md">
            {version.isError
              ? '검색 인원을 불러오지 못했습니다.'
              : '이 검색의 인원을 알 수 없습니다. 검색 결과를 다시 확인해 주세요.'}
          </p>
          <div className="row g8">
            {version.isError && (
              <Button icon="renew" onClick={() => void version.refetch()}>
                다시 시도
              </Button>
            )}
            <Button kind="txt" to={searchPaths.results(searchKey)}>
              검색 결과로
            </Button>
          </div>
        </div>
      )}
      {query.isLoading && (
        <div className="pnl-b">
          <div className="row g8" role="status">
            <Spinner />
            <span className="t-md c2">여행자를 불러오는 중입니다</span>
          </div>
        </div>
      )}
      {query.isError && !query.data && (
        <div className="pnl-b">
          <p className="t-md" role="alert">
            여행자 목록을 불러오지 못했습니다.
          </p>
          <div className="row">
            <Button icon="renew" onClick={onRetry}>
              다시 시도
            </Button>
          </div>
        </div>
      )}
      {picked.map((t, i) => (
        <div key={t.travelerId} className={cx('pax', i === 0 && 'first')}>
          <span className="nm t-md w5">{travelerName(t)}</span>
          <span className="t-sm c2 num grow">
            {t.passport ? `${travelerFacts(t)} · ${passportLine(t.passport)}` : travelerFacts(t)}
          </span>
          {!t.passport ? (
            <Status tone="warn">여권 정보 없음</Status>
          ) : expiresSoon(t.travelerId) ? (
            <Status tone="warn">여권 만료일 가까움</Status>
          ) : (
            <Status tone="ok">여권 정보 입력됨</Status>
          )}
        </div>
      ))}
      {picked.some((t) => expiresSoon(t.travelerId)) && (
        <div className="pnl-b" role="status">
          <Note tone="y" icon="warning--alt">
            {`${picked
              .filter((t) => expiresSoon(t.travelerId))
              .map(travelerName)
              .join(
                ' · ',
              )} 님의 여권 만료일이 가깝습니다. 입국일부터 6개월 넘게 남은 여권을 요구하는 나라가 있으니 목적지의 입국 조건을 확인해 주세요. 결제는 그대로 할 수 있습니다.`}
          </Note>
        </div>
      )}
      {query.data && (missing > 0 || noPassport > 0) && (
        <div className="pnl-b" role="status">
          <Note tone="y" icon="warning--alt">
            {missing > 0
              ? `탑승객 · 투숙객을 ${missing}명 더 골라 주세요. [고르기 · 수정]에서 등록하거나 고릅니다.`
              : '여권 정보가 없는 여행자가 있습니다. 항공권을 예약하려면 [고르기 · 수정]에서 여권 정보를 넣어 주세요.'}
          </Note>
        </div>
      )}
      {open && need !== null && (
        <Modal
          title="탑승객 · 투숙객 고르기"
          sub={`검색한 인원(성인 ${need}명)만큼 고릅니다. 여기서 등록 · 수정한 여행자는 설정의 여행자 목록에도 저장됩니다.`}
          onClose={() => setOpen(false)}
          foot={
            <>
              <span className="t-sm c2 num grow">{`${ids.length} / ${need}명 고름`}</span>
              <Button kind="pri" onClick={() => setOpen(false)}>
                완료
              </Button>
            </>
          }
        >
          <TravelerManager
            pick={{
              need,
              chosen: ids,
              onChange: selection.choose,
              onSaved: selection.noteSaved,
            }}
          />
        </Modal>
      )}
    </section>
  );
}
