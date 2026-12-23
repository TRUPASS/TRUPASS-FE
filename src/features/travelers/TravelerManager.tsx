import { useState } from 'react';
import { deleteTraveler, type Traveler } from '@/shared/api/travelers';
import { useEditTravelers, useTravelers } from '@/shared/api/queries/travelers';
import { session } from '@/shared/auth/session';
import { cx } from '@/shared/lib/cx';
import { Button } from '@/shared/ui/Button';
import { Checkbox } from '@/shared/ui/Check';
import { Icon } from '@/shared/ui/Icon';
import { Note, Spinner, Status, Tag } from '@/shared/ui/Status';
import { passportLine, travelerFacts, travelerFailure, travelerName } from './form';
import { TravelerEditor } from './TravelerEditor';

/** 결제 확인 화면에서 쓸 때: 검색 인원만큼 고른다 */
export interface TravelerPick {
  /** 골라야 할 인원 (검색의 성인 수) */
  need: number;
  /** 고른 여행자 */
  chosen: number[];
  onChange: (chosen: number[]) => void;
  /** 이 여행자의 내용을 고쳐 저장했다 (바꾼 것 없이 저장했으면 부르지 않는다) */
  onSaved?: (travelerId: number) => void;
}

interface RowProps {
  traveler: Traveler;
  first: boolean;
  pick?: TravelerPick;
  /** 다른 일을 하는 중이라 누를 수 없다 */
  disabled: boolean;
  confirming: boolean;
  deleting: boolean;
  onEdit: () => void;
  onAsk: () => void;
  onCancel: () => void;
  onDelete: () => void;
}

/** 여행자 한 줄: (고르기) · 이름 · 본인 · 생년월일 · 여권 상태 · [수정] [삭제] */
function TravelerRow({
  traveler: t,
  first,
  pick,
  disabled,
  confirming,
  deleting,
  onEdit,
  onAsk,
  onCancel,
  onDelete,
}: RowProps) {
  const name = travelerName(t);
  const chosen = pick?.chosen.includes(t.travelerId) ?? false;
  const full = pick ? pick.chosen.length >= pick.need : false;
  const info = (
    <div className="g2 grow">
      <div className="row g8 wrap">
        <span className="t-md w5">{name}</span>
        {t.self && <Tag tone="b">본인</Tag>}
      </div>
      <span className="t-sm c2 num">{travelerFacts(t)}</span>
      {t.passport ? (
        <span className="row g8 wrap">
          <Status tone="ok">여권 정보 입력됨</Status>
          <span className="t-xs c3 num">{passportLine(t.passport)}</span>
        </span>
      ) : (
        <Status tone="warn">여권 정보 없음</Status>
      )}
    </div>
  );
  return (
    <li className={cx('doc', first && 'first', chosen && 'on')}>
      {pick ? (
        <Checkbox
          className="tv-pick"
          checked={chosen}
          disabled={disabled || (!chosen && full)}
          aria-label={`${name} 선택`}
          onChange={(e) =>
            pick.onChange(
              e.target.checked
                ? [...pick.chosen, t.travelerId]
                : pick.chosen.filter((id) => id !== t.travelerId),
            )
          }
        >
          <span className="vh">선택</span>
        </Checkbox>
      ) : (
        <Icon name="identification" size={20} className="c2" />
      )}
      {info}
      {confirming ? (
        <div className="acts">
          <Button kind="pri" size="sm" disabled={disabled} onClick={onDelete}>
            {deleting ? '삭제하는 중' : '삭제 확인'}
          </Button>
          <Button kind="txt n" size="sm" disabled={disabled} onClick={onCancel}>
            취소
          </Button>
        </div>
      ) : (
        <div className="acts">
          <Button
            kind="txt n"
            size="sm"
            icon="edit"
            aria-label={`${name} 수정`}
            disabled={disabled}
            onClick={onEdit}
          >
            수정
          </Button>
          <Button
            kind="txt n"
            size="sm"
            icon="trash-can"
            aria-label={`${name} 삭제`}
            disabled={disabled}
            onClick={onAsk}
          >
            삭제
          </Button>
        </div>
      )}
    </li>
  );
}

/**
 * 탑승객 · 투숙객 목록과 편집. 설정의 여행자 화면과 결제 확인 화면의 창이 같이 쓴다.
 * - 목록: 본인이 맨 앞이고 나머지는 등록 순(GET /travelers). 여권은 가린 번호만 보이고, 등록했으면 "여권 정보 입력됨", 아니면 "여권 정보 없음".
 * - [여행자 추가]: 최대 인원(maxCount)을 채웠으면 막는다. 넘겨서 보냈다면 서버가 TRAVELER409_2 로 거절하고 목록을 다시 불러온다.
 * - [수정] · [삭제]: 그사이 지워졌거나 남의 여행자면(TRAVELER404_1) 목록을 다시 불러온다.
 * - 고르기(pick): 결제 확인 화면에서 검색 인원만큼 고른다. 다 고르면 나머지는 잠근다.
 */
export function TravelerManager({ pick }: { pick?: TravelerPick }) {
  const query = useTravelers();
  const cache = useEditTravelers();
  /** null: 목록, 'new': 등록, 번호: 그 여행자 수정 */
  const [editing, setEditing] = useState<'new' | number | null>(null);
  const [asking, setAsking] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);

  const list = query.data;
  const travelers = list?.travelers ?? [];
  const maxCount = list?.maxCount ?? 10;
  const full = travelers.length >= maxCount;
  const selfTaken = travelers.some((t) => t.self);
  const target =
    typeof editing === 'number' ? travelers.find((t) => t.travelerId === editing) : undefined;

  const remove = async (traveler: Traveler) => {
    const owner = session.get()?.user.userId;
    if (owner === undefined) return;
    setDeleting(true);
    setNotice(null);
    try {
      await deleteTraveler(traveler.travelerId, owner);
      await cache.drop(owner, traveler.travelerId);
      if (pick?.chosen.includes(traveler.travelerId)) {
        pick.onChange(pick.chosen.filter((id) => id !== traveler.travelerId));
      }
      setNotice({ tone: 'ok', text: `${travelerName(traveler)}을(를) 삭제했습니다.` });
    } catch (error) {
      const failure = travelerFailure(error);
      if (failure.refresh) void cache.refresh();
      setNotice({
        tone: 'warn',
        text: failure.message ?? '삭제하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
      });
    } finally {
      setDeleting(false);
      setAsking(null);
    }
  };

  if (editing !== null && (editing === 'new' || target)) {
    return (
      <div className="pnl-b">
        <TravelerEditor
          key={editing}
          traveler={target}
          selfTaken={selfTaken && !target?.self}
          onCancel={() => setEditing(null)}
          onDone={(saved, changed) => {
            setEditing(null);
            if (!saved) {
              setNotice({
                tone: 'warn',
                text: '여행자를 찾을 수 없습니다. 목록을 다시 불러왔습니다.',
              });
              return;
            }
            setNotice({ tone: 'ok', text: `${travelerName(saved)}을(를) 저장했습니다.` });
            if (changed) pick?.onSaved?.(saved.travelerId);
            // 결제 화면에서 새로 등록했으면 자리가 남는 한 바로 고른다
            if (pick && target === undefined && pick.chosen.length < pick.need) {
              pick.onChange([...pick.chosen, saved.travelerId]);
            }
          }}
        />
      </div>
    );
  }

  return (
    <div className="g0">
      {notice && (
        <div className="pnl-b" role={notice.tone === 'warn' ? 'alert' : 'status'}>
          <Note
            tone={notice.tone === 'ok' ? 'g' : 'y'}
            icon={notice.tone === 'ok' ? 'checkmark--outline' : 'warning--alt'}
          >
            {notice.text}
          </Note>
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
      {query.isError && !list && (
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
      {list && travelers.length === 0 && (
        <div className="pnl-b">
          <p className="t-md">등록된 여행자가 없습니다</p>
          <p className="t-sm c3">
            본인과 함께 가는 사람을 여권에 적힌 대로 등록해 두면 결제할 때 고르기만 하면 됩니다.
          </p>
        </div>
      )}
      {travelers.length > 0 && (
        <ul aria-label="탑승객 · 투숙객">
          {travelers.map((t, i) => (
            <TravelerRow
              key={t.travelerId}
              traveler={t}
              first={i === 0 && !notice}
              pick={pick}
              disabled={deleting}
              confirming={asking === t.travelerId}
              deleting={deleting && asking === t.travelerId}
              onEdit={() => {
                setNotice(null);
                setEditing(t.travelerId);
              }}
              onAsk={() => setAsking(t.travelerId)}
              onCancel={() => setAsking(null)}
              onDelete={() => void remove(t)}
            />
          ))}
        </ul>
      )}
      {list && (
        <div className="pnl-f">
          <span className="t-sm c2 num">
            {full
              ? `여행자는 ${maxCount}명까지 등록할 수 있습니다.`
              : `${travelers.length} / ${maxCount}명 등록`}
          </span>
          <Button
            icon="add"
            disabled={full || deleting}
            onClick={() => {
              setNotice(null);
              setEditing('new');
            }}
          >
            여행자 추가
          </Button>
        </div>
      )}
    </div>
  );
}
