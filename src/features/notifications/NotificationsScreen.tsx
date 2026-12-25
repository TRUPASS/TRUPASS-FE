import { useEffect } from 'react';
import { Link } from 'react-router';
import { MoreButton } from '@/shared/ui/MoreButton';
import { stampText } from '@/features/search/progressText';
import { Loading, LoadFailed } from '@/features/trips/LoadNotice';
import type { NotificationItem } from '@/shared/api/notifications';
import { useMarkRead, useNotifications } from '@/shared/api/queries/notifications';
import { useSeoulToday } from '@/shared/hooks/useSeoulToday';
import { cx } from '@/shared/lib/cx';
import { whenVisible } from '@/shared/lib/whenVisible';
import { Icon } from '@/shared/ui/Icon';
import { Tag } from '@/shared/ui/Status';
import { noticeView } from './view';

/** 알림 한 줄. 갈 곳이 있으면 누를 수 있다 */
function Notice({
  item,
  today,
  first,
}: {
  item: NotificationItem;
  /** 오늘의 한국 날짜 */
  today: string;
  first: boolean;
}) {
  const { icon, title, text, urgent, path } = noticeView(item, today);
  const cls = cx('li', path !== null && 'trip-row', first && 'first');
  const body = (
    <>
      <Icon name={icon} size={20} className={urgent ? 'cwarn' : 'c2'} />
      <div className="g2 grow">
        <div className="row g8 wrap">
          <span className="t-md w6">{title}</span>
          {!item.read && <Tag tone="b">새 알림</Tag>}
        </div>
        <span className="t-sm c2">{item.subject}</span>
        {text && <span className="t-sm c2">{text}</span>}
        <span className="t-xs c3 num">{stampText(item.createdAt)}</span>
      </div>
      {path !== null && <Icon name="chevron--right" size={20} className="c3" />}
    </>
  );
  return (
    <li>
      {path === null ? (
        <div className={cls}>{body}</div>
      ) : (
        <Link className={cls} to={path}>
          {body}
        </Link>
      )}
    </li>
  );
}

/** 로그인한 사람의 알림. 목록을 보여 준 뒤 화면에 보인 가장 최근 알림까지 읽은 것으로 한다 */
export function NotificationsScreen({ owner }: { owner: number }) {
  const list = useNotifications(owner);
  const markRead = useMarkRead();
  const today = useSeoulToday();
  const { data, isError, isFetching, isFetchedAfterMount, dataUpdatedAt } = list;
  const latest = data?.pages[0];
  const upTo = latest?.items[0]?.notificationId;
  // 앞서 받아 둔 목록이 아니라 이번에 받은 목록에 읽지 않은 것이 있을 때만 보낸다
  const unread = isFetchedAfterMount && !isError && (latest?.unreadCount ?? 0) > 0;

  useEffect(() => {
    if (!unread || upTo === undefined) return;
    // 보내지 못해도 알림을 보는 데는 지장이 없다. 다음에 목록을 받으면 다시 보낸다
    return whenVisible(() => void markRead(owner, upTo).catch(() => undefined));
  }, [unread, upTo, dataUpdatedAt, owner, markRead]);

  const retry = () => void list.refetch();
  const items = data?.pages.flatMap((page) => page.items) ?? [];
  // 앞서 받은 것이 빈 목록뿐인데 다시 읽지 못했으면, 받은 알림이 없다고 하지 않고 읽지 못했다고 한다
  if (!data || (isError && items.length === 0)) {
    return (
      <section className="pnl">
        <div className="pnl-b g12">
          {isError ? (
            <LoadFailed text="알림을 불러오지 못했습니다." retry={retry} busy={isFetching} />
          ) : (
            <Loading text="알림을 불러오는 중입니다" />
          )}
        </div>
      </section>
    );
  }
  return (
    <>
      {isError && !list.isFetchNextPageError && (
        <LoadFailed
          text="최신 내용을 불러오지 못해 앞서 받은 알림을 보여 줍니다."
          retry={retry}
          busy={isFetching}
        />
      )}
      <section className="pnl clip" aria-label="알림 목록">
        {items.length === 0 ? (
          <div className="pnl-b g12">
            <p className="t-md">아직 받은 알림이 없습니다.</p>
            <p className="t-sm c3">
              예약과 취소의 결과, 출발 전 안내, 패스키 초기화 소식을 여기에 알립니다.
            </p>
          </div>
        ) : (
          <ul>
            {items.map((item, i) => (
              <Notice key={item.notificationId} item={item} today={today} first={i === 0} />
            ))}
          </ul>
        )}
        <MoreButton list={list} what="알림" />
      </section>
    </>
  );
}
