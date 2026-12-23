import { mockDb, type MockUser } from '@/mocks/db';
import { session, sessionFrom } from '@/shared/auth/session';

type Account = { sub: string; email: string; name: string };

interface Options {
  /** 회원 정보 입력을 마친 계정으로 둔다 (기본 true). false 면 가입만 한 계정이다 */
  profile?: boolean;
}

const TRAVELER: Account = { sub: 'traveler', email: 'traveler@example.com', name: '여행자' };

/** Mock API(MSW)가 받아 주는 토큰으로 로그인한 상태를 만든다. 돌려주는 값은 목 서버의 사용자 */
export function signInMock(account: Account = TRAVELER, options: Options = {}) {
  const { user, signedIn } = mockSessionOf(account, options);
  session.set(signedIn);
  return user;
}

/**
 * 다른 탭에서 로그인한 것처럼 저장소만 바꾸고 storage 이벤트를 보낸다.
 * notify 가 false 면 이벤트를 보내지 않는다(이 탭이 아직 모르는 짧은 구간)
 */
export function signInMockElsewhere(
  account: Account,
  { notify = true, ...options }: Options & { notify?: boolean } = {},
) {
  const { user, signedIn } = mockSessionOf(account, options);
  localStorage.setItem('tp.auth', JSON.stringify(signedIn));
  if (notify) window.dispatchEvent(new StorageEvent('storage', { key: 'tp.auth' }));
  return user;
}

function mockSessionOf(account: Account, { profile = true }: Options) {
  const signed = mockDb.signIn(account).user;
  const user: MockUser =
    profile && !signed.profile ? (mockDb.completeProfile(signed.userId) ?? signed) : signed;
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
      {
        userId: user.userId,
        email: user.email,
        name: user.name,
        pictureUrl: null,
        nickname: user.profile?.nickname ?? null,
        profileCompleted: user.profile !== undefined,
      },
    ),
  };
}
