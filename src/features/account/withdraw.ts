// 회원 탈퇴: 패스키로 본인을 다시 확인하고(재확인 토큰, action USER_WITHDRAW) DELETE /users/me 를 보낸다.
import { passkeyFailureMessage } from '@/features/passkey/messages';
import { ApiError } from '@/shared/api/client';
import { withdrawAccount } from '@/shared/api/profile';
import { AccountChangedError } from '@/shared/auth/accountChanged';
import { session } from '@/shared/auth/session';
import { StepUpError, withStepUp } from '@/shared/auth/stepUp';

/**
 * 회원 탈퇴. 패스키 창을 띄울 수 있으므로 사용자 동작(클릭) 안에서 부른다.
 * - 패스키가 있으면(hasPasskeys !== false) POST /step-up/options · /step-up/verify 로 받은 토큰을 X-Step-Up-Token 에 싣는다(targetId 없음).
 * - 패스키가 없으면 헤더 없이 보낸다. Google 로그인한 지 10분 안이면 탈퇴되고, 아니면 PASSKEY403_6 이다(다시 로그인).
 * - 받아 둔 목록이 낡아 재확인에서 "등록된 패스키 없음"(PASSKEY403_1)이 오면 헤더 없이 보낸다.
 * - owner: 탈퇴를 시작한 사람. 보내기 직전마다, 그리고 실을 토큰을 고를 때(authFetchAs) 지금 로그인한 사람이 그 사람인지 본다.
 *   그사이 다른 탭에서 다른 계정으로 로그인했으면 보내지 않는다(그 계정이 지워지지 않게). 패스키가 없는 계정은 재확인 토큰이 계정을 묶어 주지 않아 이 확인이 꼭 필요하다.
 * 실패는 StepUpError(재확인을 마치지 못함 · 토큰 거절), AccountChangedError, ApiError(PASSKEY403_6 등)로 던진다.
 */
export async function withdraw(hasPasskeys: boolean | undefined, owner: number): Promise<void> {
  const send = (stepUpToken?: string) => {
    if (session.get()?.user.userId !== owner) throw new AccountChangedError();
    return withdrawAccount(owner, stepUpToken);
  };
  if (hasPasskeys === false) {
    await send();
    return;
  }
  try {
    await withStepUp('USER_WITHDRAW', undefined, (stepUpToken) => send(stepUpToken));
  } catch (error) {
    if (error instanceof StepUpError && error.reason === 'no-passkey') {
      await send();
      return;
    }
    throw error;
  }
}

/** 다시 로그인해야 탈퇴할 수 있는가 (패스키가 없고 Google 로그인한 지 10분이 지났다) */
export const needsRelogin = (error: unknown) =>
  error instanceof ApiError && error.code === 'PASSKEY403_6';

/** 탈퇴하지 못했을 때 보여 줄 문장 */
export function withdrawFailureMessage(error: unknown): string {
  if (error instanceof AccountChangedError) {
    return '탈퇴를 시작한 뒤 로그인한 계정이 바뀌어 탈퇴하지 않았습니다. 화면을 새로 열어 다시 확인해 주세요.';
  }
  if (needsRelogin(error)) {
    return '패스키가 없는 계정은 방금 로그인한 상태(10분 이내)에서만 탈퇴할 수 있습니다. 다시 로그인한 뒤 진행해 주세요.';
  }
  // 재확인 토큰이 없거나(PASSKEY403_2) 만료 · 이미 씀(PASSKEY403_3): 재확인부터 다시 한다
  const rejected =
    error instanceof StepUpError &&
    error.cause instanceof ApiError &&
    (error.cause.code === 'PASSKEY403_2' || error.cause.code === 'PASSKEY403_3');
  if (rejected) {
    return '본인 확인이 만료되었거나 유효하지 않습니다. [회원 탈퇴]를 다시 눌러 본인 확인부터 다시 해 주세요.';
  }
  return passkeyFailureMessage(error);
}
