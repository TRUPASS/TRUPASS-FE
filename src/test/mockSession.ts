import { mockDb } from '@/mocks/db';
import { session, sessionFrom } from '@/shared/auth/session';

type Account = { sub: string; email: string; name: string };

/** Mock API(MSW)가 받아 주는 토큰으로 로그인한 상태를 만든다. 돌려주는 값은 목 서버의 사용자 */
export function signInMock(
  account: Account = { sub: 'traveler', email: 'traveler@example.com', name: '여행자' },
) {
  const { user, signedIn } = mockSessionOf(account);
  session.set(signedIn);
  return user;
}

/** 다른 탭에서 로그인한 것처럼 저장소만 바꾸고 storage 이벤트를 보낸다 */
export function signInMockElsewhere(account: Account) {
  const { user, signedIn } = mockSessionOf(account);
  localStorage.setItem('tp.auth', JSON.stringify(signedIn));
  window.dispatchEvent(new StorageEvent('storage', { key: 'tp.auth' }));
  return user;
}

function mockSessionOf(account: Account) {
  const { user } = mockDb.signIn(account);
  const until = Date.now() + 30 * 60 * 1000;
  return {
    user,
    signedIn: sessionFrom(
      {
        accessToken: `mock-access.${user.userId}.${until}.1`,
        accessTokenExpiresIn: 1800,
        refreshToken: `mock-refresh.${user.userId}.${until + 14 * 86_400_000}.1`,
        refreshTokenExpiresIn: 1_209_600,
      },
      { userId: user.userId, email: user.email, name: user.name, pictureUrl: null },
    ),
  };
}
