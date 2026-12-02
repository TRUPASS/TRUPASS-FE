import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { ceremonyError, installFakePasskey } from '@/test/fakePasskey';
import { assertPasskey, createPasskey } from './passkey';

vi.mock('@simplewebauthn/browser');

const CREATE: PublicKeyCredentialCreationOptionsJSON = {
  rp: { id: 'localhost', name: 'Trupass' },
  user: { id: 'dXNlcg', name: 'traveler@example.com', displayName: '여행자' },
  challenge: 'challenge-create',
  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
};
const GET: PublicKeyCredentialRequestOptionsJSON = {
  challenge: 'challenge-get',
  rpId: 'localhost',
  allowCredentials: [{ type: 'public-key', id: 'cred-1' }],
};

/** 실패한 이유 (PasskeyCeremonyError 의 reason). 실패하지 않았으면 null */
const reasonOf = (run: Promise<unknown>) =>
  run.then(
    () => null,
    (error: unknown) => (error as { reason?: string }).reason,
  );

describe('패스키 창 (createPasskey · assertPasskey)', () => {
  beforeEach(() => {
    installFakePasskey();
  });

  it('서버가 준 옵션을 고치지 않고 넘기고, 인증기가 돌려준 값을 그대로 돌려준다', async () => {
    const created = await createPasskey(CREATE);
    const asserted = await assertPasskey(GET);

    expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: CREATE });
    expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: GET });
    expect(created.id).toBe('cred-1');
    expect(asserted.id).toBe('cred-1');
  });

  it('창을 닫으면(NotAllowedError) cancelled 다', async () => {
    vi.mocked(startRegistration).mockRejectedValueOnce(ceremonyError('NotAllowedError'));
    vi.mocked(startAuthentication).mockRejectedValueOnce(ceremonyError('NotAllowedError'));

    expect(await reasonOf(createPasskey(CREATE))).toBe('cancelled');
    expect(await reasonOf(assertPasskey(GET))).toBe('cancelled');
  });

  it('이미 등록한 인증기(InvalidStateError)는 등록에서 already-registered 다', async () => {
    vi.mocked(startRegistration).mockRejectedValueOnce(ceremonyError('InvalidStateError'));
    vi.mocked(startAuthentication).mockRejectedValueOnce(ceremonyError('InvalidStateError'));

    expect(await reasonOf(createPasskey(CREATE))).toBe('already-registered');
    // 인증에는 '이미 등록됨'이 없다
    expect(await reasonOf(assertPasskey(GET))).toBe('failed');
  });

  it('그 밖의 에러(SecurityError: RP ID 불일치 등)는 failed 다', async () => {
    vi.mocked(startRegistration).mockRejectedValueOnce(ceremonyError('SecurityError'));
    vi.mocked(startAuthentication).mockRejectedValueOnce(new Error('알 수 없는 에러'));

    expect(await reasonOf(createPasskey(CREATE))).toBe('failed');
    expect(await reasonOf(assertPasskey(GET))).toBe('failed');
  });

  it('패스키를 쓸 수 없는 브라우저면 라이브러리를 부르지 않는다', async () => {
    vi.mocked(browserSupportsWebAuthn).mockReturnValue(false);

    expect(await reasonOf(createPasskey(CREATE))).toBe('unsupported');
    expect(await reasonOf(assertPasskey(GET))).toBe('unsupported');
    expect(startRegistration).not.toHaveBeenCalled();
    expect(startAuthentication).not.toHaveBeenCalled();
  });
});
