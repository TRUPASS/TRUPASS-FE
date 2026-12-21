// 로그인 · 로그아웃 (백엔드 AuthController). 내 정보 · 회원 정보는 profile.ts
import { afterRefresh } from '@/shared/auth/authFetch';
import { parseLogin } from '@/shared/auth/payload';
import { session, sessionFrom } from '@/shared/auth/session';
import { ApiError, apiClient, unwrapResult } from './client';
import { parseMe, type Me } from './profile';

/** 응답이 약속한 형식이 아닐 때 (필수 값이 빠졌을 때) */
function malformed(response: Response, body: unknown): ApiError {
  return new ApiError(response.status, body);
}

/**
 * Google 로그인. Google Identity Services 가 준 ID 토큰(credential)을 보내 Trupass 토큰을 받고 로그인 상태로 둔다.
 * 처음 온 계정이면 백엔드가 그 자리에서 가입시키고 newUser 가 true 다.
 * 회원 정보 입력으로 보낼지는 newUser 가 아니라 profileCompleted 로 정한다: 가입만 하고 입력을 마치지 않고 나간 사람도 다시 보낸다.
 * me 는 응답의 user 를 다 읽었을 때만 있다(예전 백엔드 응답이면 없다).
 */
export async function loginWithGoogle(
  idToken: string,
): Promise<{ newUser: boolean; profileCompleted: boolean; me: Me | null }> {
  const res = await apiClient.POST('/auth/google', { body: { idToken } });
  const result = unwrapResult(res);
  const login = parseLogin(result);
  if (!login) throw malformed(res.response, res.data);
  const me = parseMe(result?.user);
  session.set(sessionFrom(login.tokens, me?.user ?? login.user), { confirmed: true });
  // profileCompleted 를 주지 않는 예전 백엔드면 예전처럼 newUser 로 정한다
  const profileCompleted = me?.profileCompleted ?? login.user.profileCompleted ?? !login.newUser;
  return { newUser: login.newUser, profileCompleted, me };
}

/**
 * 로그아웃. 이 기기의 로그인 상태를 먼저 지우고, 백엔드에 refresh token 폐기를 알린다(백엔드는 그 토큰이 속한 세션의 토큰을 모두 폐기한다).
 * - 진행 중인 재발급이 있으면 그 결과는 버린다(새 토큰을 저장하지 않는다 · authFetch). 그 응답이 AUTH401_3 이어도 이미 로그아웃한 것으로 본다.
 * - 알리는 요청은 진행 중인 재발급(다른 탭 포함)이 끝난 뒤에 보낸다(afterRefresh). 로그아웃이 먼저 서버에 닿고 같은 토큰의 재발급이
 *   뒤따르면 백엔드가 탈취로 보고 다른 기기의 세션까지 폐기한다. 이미 재발급에 쓴 토큰을 보내도 백엔드가 세션째 폐기한다.
 * 알리지 못해도(네트워크 오류 등) 이 기기에서는 로그아웃된 상태다. access token 은 만료될 때까지(30분) 유효하다.
 */
export async function logout(): Promise<void> {
  const current = session.get();
  session.end('signed-out'); // 직접 끝냈다: 이 탭에도 다른 탭에도 만료 안내를 띄우지 않는다
  if (!current) return;
  try {
    await afterRefresh(() =>
      // keepalive: 보낸 뒤 탭을 닫아도 요청은 끝까지 간다
      apiClient.POST('/auth/logout', {
        body: { refreshToken: current.refreshToken },
        keepalive: true,
      }),
    );
  } catch {
    // 이미 이 기기의 로그인 상태는 지웠다
  }
}
