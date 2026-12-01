import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { cx } from '@/shared/lib/cx';
import { BrandMark } from '@/shared/ui/BrandMark';
import { Icon } from '@/shared/ui/Icon';
import { Tag } from '@/shared/ui/Status';
import { OutLink } from './OutLink';
import { samplePlaces, type PlaceRowView, type PlacesView, type ReviewView } from './placeView';

/** 사진 자리. 사진이 없거나 불러오지 못하면 같은 크기의 빈 상자에 그림 아이콘을 둔다 */
function Thumb({
  src,
  className,
  width,
  height,
}: {
  src?: string | null;
  className: string;
  width: number;
  height: number;
}) {
  // 다른 사이트의 사진은 없어지거나 외부 링크를 막을 수 있다. 실패한 주소는 빈 상자로 바꾼다
  const [failed, setFailed] = useState<string | null>(null);
  if (src && failed !== src) {
    return (
      <img
        className={className}
        src={src}
        width={width}
        height={height}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(src)}
      />
    );
  }
  return (
    <span className={cx(className, 'ph-box')} aria-hidden="true">
      <Icon name="image" size={className === 'rv-ph' ? 16 : 24} />
    </span>
  );
}

/** 웹 검색으로 찾은 후기 한 건: 썸네일 + 제목 + 사이트(마크와 이름) */
function ReviewRow({ review: r }: { review: ReviewView }) {
  return (
    <div className="rv">
      <Thumb className="rv-ph" src={r.photo} width={48} height={36} />
      <div className="g2 grow">
        {r.href ? (
          <a className="t-sm rv-a" href={r.href} target="_blank" rel="noopener noreferrer">
            {r.title}
          </a>
        ) : (
          <span className="t-sm">{r.title}</span>
        )}
        <span className="src">
          {r.brand && <BrandMark name={r.brand} size={14} />}
          <span>{r.site}</span>
        </span>
      </div>
    </div>
  );
}

/** 장소 한 곳의 후기 묶음. 후기가 없으면 없다고 적는다. */
function Reviews({ list }: { list: ReviewView[] }) {
  return (
    <div className="pc-rv">
      {list.length ? (
        <>
          <span className="t-xs c3">{`웹 검색으로 찾은 후기 ${list.length}건`}</span>
          {list.map((r) => (
            <ReviewRow key={r.key} review={r} />
          ))}
        </>
      ) : (
        <>
          <span className="t-xs c3">웹 검색으로 찾은 후기</span>
          <span className="t-sm c3">아직 검색된 후기가 없습니다.</span>
        </>
      )}
    </div>
  );
}

/** 장소 한 줄: 사진 | 번호 · 이름 · 요청과 맞는 점 · 거리 · 평점 | 후기 */
function PlaceRow({ place: p }: { place: PlaceRowView }) {
  return (
    <div className="pc">
      <Thumb className="pc-ph" src={p.photo} width={112} height={84} />
      <div className="pc-i">
        <div className="row g8 wrap">
          <span className="pno">{p.no}</span>
          <span className="t-md w6">{p.name}</span>
          {p.localName && <span className="t-sm c3">{p.localName}</span>}
          {p.fit && <Tag tone="b">{`요청: ${p.fit}`}</Tag>}
        </div>
        {p.kind && <span className="t-sm c2">{p.kind}</span>}
        {p.why && <span className="t-sm c2">{p.why}</span>}
        <div className="pc-m">
          <span className="i c2">
            <Icon name="pedestrian" size={14} />
            <span>{`${p.walk} (${p.dist})`}</span>
          </span>
          {p.rate && (
            <span className="i">
              <Icon name="star--filled" size={14} className="star" />
              <span className="num">
                <b>{p.rate}</b> <span className="c3">{`(${p.cnt})`}</span>
              </span>
            </span>
          )}
          {p.links.map((l) => (
            <OutLink key={l.label} brand={l.brand} href={l.href}>
              {l.label}
            </OutLink>
          ))}
        </div>
      </div>
      <Reviews list={p.reviews} />
    </div>
  );
}

interface PlacesPanelProps {
  /** 그릴 장소. 없으면 시안 자료 */
  data?: PlacesView;
  /** 머리줄 아래에 붙는 안내 (다시 찾는 중 · 오류) */
  notice?: ReactNode;
}

/**
 * 맞춤 추천 장소. 요청사항에 맞춘 장소 · 많이 찾는 명소 · 주변 음식점을 지도와 같은 번호로 보여 준다.
 * 장소마다 웹 검색으로 찾은 후기를 썸네일과 함께 싣고 후기 사이트의 이름과 마크를 붙인다.
 */
export function PlacesPanel({ data, notice }: PlacesPanelProps) {
  const view = useMemo(() => data ?? samplePlaces(), [data]);
  return (
    <section className="pnl clip">
      <div className="pnl-h jb">
        <div className="row g10 wrap">
          <Icon name="map" size={20} />
          <h2 className="t-h3">{`맞춤 추천 장소 ${view.count}곳`}</h2>
          <span className="t-sm c3">요청사항과 숙소 위치 기준</span>
        </div>
        {view.at && <span className="t-xs c3 dt-only fn num">{`검색 ${view.at}`}</span>}
      </div>
      {notice && <div className="pnl-b">{notice}</div>}
      {view.groups.map((g, gi) => (
        <Fragment key={g.key}>
          <div className={cx('grp-h', gi === 0 && !notice && 'first')}>
            <h3 className="t-sm w6">{g.title}</h3>
            {g.sub && <span className="t-xs c3">{g.sub}</span>}
          </div>
          {g.items.map((p) => (
            <PlaceRow key={p.no} place={p} />
          ))}
        </Fragment>
      ))}
      {view.notes.length > 0 && (
        <div className="pn-n">
          {view.notes.map((n) => (
            <span key={n} className="t-xs c3">
              {n}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

/** 장소 패널 자리의 안내 (불러오는 중 · 찾는 중 · 오류). 패널 모양은 그대로 둔다 */
export function PlacesPanelState({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <section className="pnl clip" aria-busy={busy || undefined}>
      <div className="pnl-h jb">
        <div className="row g10 wrap">
          <Icon name="map" size={20} />
          <h2 className="t-h3">맞춤 추천 장소</h2>
          <span className="t-sm c3">요청사항과 숙소 위치 기준</span>
        </div>
      </div>
      <div className="pnl-b">{children}</div>
    </section>
  );
}
