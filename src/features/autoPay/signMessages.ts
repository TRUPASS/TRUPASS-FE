import { routes } from '@/app/routes';
import { passkeyReasonMessage } from '@/features/passkey/messages';
import { ApiError } from '@/shared/api/client';
import { AccountChangedError } from '@/shared/auth/accountChanged';
import { PasskeyCeremonyError } from '@/shared/lib/passkey';
import type { BlockGuide } from './blocked';

const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : undefined);

/** 서명 준비가 실패한 까닭과 갈 곳. 아직 아무것도 켜지지 않았다 */
export function prepareFailure(error: unknown): BlockGuide {
  if (codeOf(error) === 'PASSKEY403_1') {
    return {
      text: '등록된 패스키가 없습니다. 패스키를 먼저 등록해 주세요.',
      link: { label: '패스키 등록', to: routes.passkeys },
    };
  }
  if (error instanceof AccountChangedError) return { text: error.message };
  // 성공 응답인데 내용을 읽지 못했으면 서버 문구("성공했습니다.")를 보여 주지 않는다
  if (error instanceof ApiError && error.status >= 400 && error.serverMessage) {
    return { text: error.serverMessage };
  }
  return { text: '서명할 내용을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.' };
}

/** 패스키 창이 끝나지 못한 까닭. again: 창을 닫은 것이라 같은 내용에 다시 서명할 수 있다 */
export function ceremonyFailure(error: unknown): { again: boolean; text: string } {
  const reason = error instanceof PasskeyCeremonyError ? error.reason : 'failed';
  return { again: reason === 'cancelled', text: passkeyReasonMessage(reason) };
}

/** 서명을 보냈는데 거절된 까닭 가운데, 서명 준비부터 다시 하면 되는 것. redo 는 다시 하는 방법이다. 그 밖에는 undefined */
export function signatureRefused(error: unknown, redo: string): string | undefined {
  switch (codeOf(error)) {
    case 'AUTOPAY400_1':
      return `서명을 확인하지 못했습니다. ${redo}`;
    case 'AUTOPAY410_1':
      return `서명할 수 있는 시간이 지났거나 이미 쓴 서명입니다. ${redo}`;
    case 'MANDATE500_1':
      return `서명 기록을 보관하지 못해 자동 결제를 켜지 않았습니다. ${redo}`;
    default:
      return undefined;
  }
}
