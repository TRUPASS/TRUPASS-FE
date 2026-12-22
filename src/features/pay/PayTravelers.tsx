import { useState } from 'react';
import { searchPaths } from '@/features/search/searchRef';
import { passportLine, travelerFacts, travelerName } from '@/features/travelers/form';
import { TravelerManager } from '@/features/travelers/TravelerManager';
import type { SearchKey } from '@/shared/api/queries/searches';
import { useSearchVersion } from '@/shared/api/queries/searches';
import { useTravelers } from '@/shared/api/queries/travelers';
import type { Traveler } from '@/shared/api/travelers';
import { useSignedInUser } from '@/shared/auth/member';
import { cx } from '@/shared/lib/cx';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';
import { Note, Spinner, Status } from '@/shared/ui/Status';

// 여권 영문 이름 자리. 회원은 OO, 동반자도 특정 인물로 보이지 않게 기호로 둔다. [이름, 관계, 생년월일과 성별]
const PAX = [
  ['OOO / OO', '본인', '1994.03.22, 여'],
  ['△△△ / △△', '동반 1', '1993.07.09, 남'],
] as const;
/** 검색 번호 없이 연 예시 화면의 인원 (예시 데이터의 성인 2명) */
const SAMPLE_ADULTS = 2;

/** 로그인 없이 화면만 볼 때: 디자인 그대로의 예시 */
function SampleTravelers() {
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

/** 처음 고른 상태: 본인이 있으면 본인 */
const firstPick = (travelers: Traveler[]) =>
  travelers.filter((t) => t.self).map((t) => t.travelerId);

/**
 * 고른 탑승객 · 투숙객. 검색 인원(성인 N명)만큼 고른다. [고르기 · 수정]은 설정의 여행자 화면과 같은 목록 · 편집을 창으로 띄운다.
 * 고른 여행자는 이 화면의 상태로만 둔다(저장소에 남기지 않는다). 주문 API(백엔드 #81)가 아직 없어 결제 요청에는 싣지 않는다.
 */
function ChooseTravelers({ searchKey }: { searchKey: SearchKey | null }) {
  const version = useSearchVersion(searchKey?.searchId ?? 0, searchKey?.versionNo ?? 0, {
    enabled: searchKey !== null,
  });
  const query = useTravelers();
  const [chosen, setChosen] = useState<number[] | null>(null);
  const [open, setOpen] = useState(false);

  // 검색 번호가 있으면 그 검색의 성인 수, 없으면(예시 화면) 예시의 인원
  const need = searchKey ? (version.data?.adultCount ?? null) : SAMPLE_ADULTS;
  // 인원을 알 수 없다: 조회가 실패했거나, 받은 검색에 성인 수가 없다(문장 해석 전 등)
  const needUnknown =
    searchKey !== null &&
    need === null &&
    !version.isFetching &&
    (version.isError || version.isSuccess);
  const travelers = query.data?.travelers ?? [];
  // 그사이 지워진 여행자는 빼고, 인원보다 많이 고른 것은 앞에서부터 인원만큼만 쓴다
  const picked = (chosen ?? firstPick(travelers))
    .filter((id) => travelers.some((t) => t.travelerId === id))
    .slice(0, need ?? undefined);
  const pickedTravelers = picked
    .map((id) => travelers.find((t) => t.travelerId === id))
    .filter((t): t is Traveler => t !== undefined);
  const missing = need !== null ? need - picked.length : 0;
  const noPassport = pickedTravelers.filter((t) => !t.passport).length;

  return (
    <section className="pnl" aria-labelledby="pay-pax-h">
      <div className="pnl-h jb">
        <div className="row g10">
          <h2 id="pay-pax-h" className="t-h3">
            탑승객 · 투숙객
          </h2>
          <span className="t-sm c3 num">
            {need !== null
              ? `성인 ${need}명 · ${picked.length}명 고름`
              : needUnknown
                ? '인원 확인 못 함'
                : '인원 확인 중'}
          </span>
        </div>
        <Button kind="txt" size="sm" disabled={need === null} onClick={() => setOpen(true)}>
          고르기 · 수정
        </Button>
      </div>
      {needUnknown && searchKey && (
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
            <Button icon="renew" onClick={() => void query.refetch()}>
              다시 시도
            </Button>
          </div>
        </div>
      )}
      {pickedTravelers.map((t, i) => (
        <div key={t.travelerId} className={cx('pax', i === 0 && 'first')}>
          <span className="nm t-md w5">{travelerName(t)}</span>
          <span className="t-sm c2 num grow">
            {t.passport ? `${travelerFacts(t)} · ${passportLine(t.passport)}` : travelerFacts(t)}
          </span>
          {t.passport ? (
            <Status tone="ok">여권 정보 입력됨</Status>
          ) : (
            <Status tone="warn">여권 정보 없음</Status>
          )}
        </div>
      ))}
      {query.data && (missing > 0 || noPassport > 0) && (
        <div className="pnl-b" role="status">
          <Note tone="y" icon="warning--alt">
            {missing > 0
              ? `탑승객 · 투숙객을 ${missing}명 더 골라 주세요. [고르기 · 수정]에서 등록하거나 고릅니다.`
              : '여권 정보가 없는 여행자가 있습니다. 해외 항공권이면 여권 정보를 넣어 주세요.'}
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
              <span className="t-sm c2 num grow">{`${picked.length} / ${need}명 고름`}</span>
              <Button kind="pri" onClick={() => setOpen(false)}>
                완료
              </Button>
            </>
          }
        >
          <TravelerManager pick={{ need, chosen: picked, onChange: setChosen }} />
        </Modal>
      )}
    </section>
  );
}

/**
 * 탑승객 · 투숙객: 예약에 들어가는 사람과 여권 정보 입력 상태.
 * 로그인했으면 내 여행자(GET /travelers)에서 검색 인원만큼 고르고, 로그인 없이 화면만 볼 때는 예시를 그린다.
 * 다른 사람으로 바뀌면(다른 탭에서 로그인) 새로 만든다: 앞 사람이 고른 여행자와 입력하던 여권 정보가 남지 않게 한다.
 */
export function PayTravelers({ searchKey }: { searchKey: SearchKey | null }) {
  const user = useSignedInUser();
  return user ? <ChooseTravelers key={user.userId} searchKey={searchKey} /> : <SampleTravelers />;
}
