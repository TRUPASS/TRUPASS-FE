// 테스트용 가짜 인증기. 테스트 파일에서 vi.mock('@simplewebauthn/browser') 로 라이브러리를 바꾼 뒤 installFakePasskey() 를 부르면,
// 패스키 창(startRegistration · startAuthentication)이 서버가 준 옵션의 challenge 로 인증기 응답을 만들어 바로 돌려준다.
// 서명은 만들지 않는다 (Mock API 는 clientDataJSON 의 challenge · type 만 본다).
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import { vi } from 'vitest';
import { toBase64Url } from '@/mocks/fixtures/passkey';

const clientData = (type: 'webauthn.create' | 'webauthn.get', challenge: string) =>
  toBase64Url(
    new TextEncoder().encode(
      JSON.stringify({ type, challenge, origin: location.origin, crossOrigin: false }),
    ),
  );

/** 인증기 데이터 (rpIdHash 32바이트 + flags + 서명 횟수 4바이트). flags 의 0x18 은 동기화되는 패스키다 */
function authenticatorData(backedUp: boolean): string {
  const bytes = new Uint8Array(37);
  bytes[32] = 0x05 | (backedUp ? 0x18 : 0);
  return toBase64Url(bytes);
}

export interface FakeCredential {
  /** credential id (패딩 없는 base64url) */
  id: string;
  transports?: RegistrationResponseJSON['response']['transports'];
  backedUp?: boolean;
}

/** 등록 창이 돌려주는 값 (RegistrationResponseJSON) */
export function fakeAttestation(
  options: PublicKeyCredentialCreationOptionsJSON,
  { id, transports = ['internal'], backedUp = false }: FakeCredential,
): RegistrationResponseJSON {
  return {
    id,
    rawId: id,
    response: {
      clientDataJSON: clientData('webauthn.create', options.challenge),
      attestationObject: toBase64Url(new Uint8Array([0xa0])),
      authenticatorData: authenticatorData(backedUp),
      transports,
    },
    clientExtensionResults: {},
    type: 'public-key',
  };
}

/** 인증 창이 돌려주는 값 (AuthenticationResponseJSON) */
export function fakeAssertion(
  options: PublicKeyCredentialRequestOptionsJSON,
  id: string,
): AuthenticationResponseJSON {
  return {
    id,
    rawId: id,
    response: {
      clientDataJSON: clientData('webauthn.get', options.challenge),
      authenticatorData: authenticatorData(false),
      signature: toBase64Url(new Uint8Array([1, 2, 3])),
    },
    clientExtensionResults: {},
    type: 'public-key',
  };
}

/** 브라우저가 패스키 창에서 던지는 에러 (이름으로 구분한다) */
export function ceremonyError(name: 'NotAllowedError' | 'InvalidStateError' | 'SecurityError') {
  return Object.assign(new Error(name), { name });
}

export interface FakePasskey {
  /** 다음 등록 창이 만들 패스키. 정하지 않으면 cred-1, cred-2 … 를 차례로 만든다 */
  next: FakeCredential | null;
  /** 다음 인증 창에서 쓸 패스키. 정하지 않으면 서버가 허용한 것 가운데 첫 번째를 쓴다 */
  use: string | null;
  /** 등록 창 · 인증 창이 뜬 횟수 */
  created: number;
  asserted: number;
}

/** 가짜 인증기를 단다. 창이 뜨면 사용자가 바로 승인한 것처럼 응답한다 */
export function installFakePasskey({ supported = true } = {}): FakePasskey {
  const state: FakePasskey = { next: null, use: null, created: 0, asserted: 0 };
  vi.mocked(browserSupportsWebAuthn).mockReset().mockReturnValue(supported);
  vi.mocked(startRegistration)
    .mockReset()
    .mockImplementation(({ optionsJSON }) => {
      state.created += 1;
      const credential = state.next ?? { id: `cred-${state.created}` };
      state.next = null;
      return Promise.resolve(fakeAttestation(optionsJSON, credential));
    });
  vi.mocked(startAuthentication)
    .mockReset()
    .mockImplementation(({ optionsJSON }) => {
      state.asserted += 1;
      const id = state.use ?? optionsJSON.allowCredentials?.[0]?.id ?? 'cred-unknown';
      state.use = null;
      return Promise.resolve(fakeAssertion(optionsJSON, id));
    });
  return state;
}
