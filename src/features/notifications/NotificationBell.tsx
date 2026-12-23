import { routes } from '@/app/routes';
import { useUnreadCount } from '@/shared/api/queries/notifications';
import { useSignedInUser } from '@/shared/auth/member';
import { authMode } from '@/shared/auth/mode';
import { IconButton } from '@/shared/ui/Button';

function Bell({ owner }: { owner: number }) {
  // 읽지 못했으면 수를 적지 않는다. 종은 그대로 눌러 알림을 볼 수 있다
  const unread = useUnreadCount(owner).data ?? 0;
  return (
    <span className="bell">
      <IconButton
        icon="notification"
        kind="txt n"
        label={unread > 0 ? `알림, 읽지 않은 알림 ${unread}건` : '알림'}
        to={routes.notifications}
      />
      {unread > 0 && (
        <span className="bell-n num" aria-hidden="true">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </span>
  );
}

/** 상단 바의 종. 누르면 알림 화면으로 간다. 로그인하지 않았으면 두지 않고, 로그인 없이 화면만 볼 때는 모양만 둔다 */
export function NotificationBell() {
  const owner = useSignedInUser()?.userId;
  if (authMode === 'off') return <IconButton icon="notification" kind="txt n" label="알림" />;
  return owner === undefined ? null : <Bell owner={owner} />;
}
