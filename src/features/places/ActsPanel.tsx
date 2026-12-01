import { useMemo } from 'react';
import { cx } from '@/shared/lib/cx';
import { Icon } from '@/shared/ui/Icon';
import { Tag } from '@/shared/ui/Status';
import { OutLink } from './OutLink';
import { sampleActs, type ActView } from './placeView';

/** 활동 한 줄: 사진 | 이름 · 요청과 맞는 점 · 설명 · 걸리는 시간 */
function ActRow({ act: a, first }: { act: ActView; first: boolean }) {
  return (
    <div className={cx('pc', first && 'first')}>
      {a.photo ? (
        <img className="pc-ph" src={a.photo} width={112} height={84} alt="" />
      ) : (
        <span className="pc-ph ph-box" aria-hidden="true">
          <Icon name="pedestrian" size={24} />
        </span>
      )}
      <div className="pc-i">
        <div className="row g8 wrap">
          <span className="t-md w6">{a.title}</span>
          <Tag tone="b">{`요청: ${a.fit}`}</Tag>
        </div>
        {a.d && <span className="t-sm c2">{a.d}</span>}
        <div className="pc-m">
          <span className="i c2">
            <Icon name="time" size={14} />
            <span>{a.time}</span>
          </span>
          {a.links.map((l) => (
            <OutLink key={l.label} brand={l.brand} href={l.href}>
              {l.label}
            </OutLink>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 추천 활동. 요청사항의 어느 말과 맞는지를 함께 보여 준다. acts 가 없으면 시안 자료 */
export function ActsPanel({ acts }: { acts?: ActView[] }) {
  const list = useMemo(() => acts ?? sampleActs(), [acts]);
  return (
    <section className="pnl clip">
      <div className="pnl-h jb">
        <div className="row g10 wrap">
          <Icon name="pedestrian" size={20} />
          <h2 className="t-h3">{`추천 활동 ${list.length}건`}</h2>
          <span className="t-sm c3">요청사항 기준</span>
        </div>
      </div>
      {list.length ? (
        list.map((a, i) => <ActRow key={a.key} act={a} first={i === 0} />)
      ) : (
        <div className="pnl-b">
          <span className="t-sm c3">요청사항과 맞는 활동을 아직 찾지 못했습니다.</span>
        </div>
      )}
    </section>
  );
}
