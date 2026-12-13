import { loadTossPayments, type TossPaymentsSDK } from '@tosspayments/tosspayments-sdk';
import { openCardWindow } from './toss';

vi.mock('@tosspayments/tosspayments-sdk');
vi.mock('./env', () => ({ env: { tossClientKey: 'test_ck_mock' } }));

const REQUEST = { customerKey: 'c', successUrl: 'https://a.test/ok', failUrl: 'https://a.test/no' };

describe('카드 등록창 (openCardWindow)', () => {
  const requestBillingAuth = vi.fn<() => Promise<void>>();
  const destroy = vi.fn<() => Promise<void>>();
  beforeEach(() => {
    requestBillingAuth.mockReset();
    destroy.mockReset().mockResolvedValue();
    vi.mocked(loadTossPayments).mockResolvedValue({
      payment: () => ({ requestBillingAuth, destroy }),
    } as unknown as TossPaymentsSDK);
  });

  it('창이 떠 있을 때 중단하면 창을 닫고, 요청은 에러로 끝난다', async () => {
    const aborted = { code: 'PAYMENT_REQUEST_ABORTED' };
    let reject: (reason: unknown) => void = () => {};
    requestBillingAuth.mockReturnValue(
      new Promise((_, fail) => {
        reject = fail;
      }),
    );
    destroy.mockImplementation(() => {
      reject(aborted);
      return Promise.resolve();
    });
    const controller = new AbortController();
    const opened = openCardWindow(REQUEST, controller.signal);
    const ended = expect(opened).rejects.toBe(aborted);
    await vi.waitFor(() => expect(requestBillingAuth).toHaveBeenCalled());
    expect(destroy).not.toHaveBeenCalled();

    controller.abort();

    await ended;
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('SDK 를 불러오는 사이 중단하면 창을 열지 않는다', async () => {
    const controller = new AbortController();
    const opened = openCardWindow(REQUEST, controller.signal);
    controller.abort();

    await expect(opened).rejects.toBe(controller.signal.reason);
    expect(requestBillingAuth).not.toHaveBeenCalled();
  });

  it('이미 닫힌 창을 닫다가 난 에러는 무시한다', async () => {
    requestBillingAuth.mockRejectedValue({ code: 'USER_CANCEL' });
    // 처리하지 않은 거절이 남으면 vitest 가 실패로 알린다
    destroy.mockRejectedValue({ code: 'NO_ACTIVE_PAYMENT_REQUEST' });
    const controller = new AbortController();
    await expect(openCardWindow(REQUEST, controller.signal)).rejects.toEqual({
      code: 'USER_CANCEL',
    });

    controller.abort();
    await vi.waitFor(() => expect(destroy).toHaveBeenCalledOnce());
  });
});
