import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { queryKeys } from './keys';
import { useOldCardsRemoval } from './passkeys';

const ME = 1;
/** 서버가 예전 카드를 지우고 결제 권한을 폐기하면 달라지는 것 */
const CHANGED = {
  패스키: queryKeys.passkeys,
  '초기화 상태': queryKeys.passkeyReset(ME),
  카드: queryKeys.paymentMethods,
  '결제 권한': queryKeys.myMandate,
  '자동 결제': queryKeys.myAutoPayment(ME),
  알림: queryKeys.notificationList(ME),
};

function open() {
  const client = new QueryClient();
  for (const key of [...Object.values(CHANGED), queryKeys.travelers])
    client.setQueryData(key, '전');
  const { result } = renderHook(() => useOldCardsRemoval(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { client, removal: result.current };
}

describe('예전 카드가 지워졌을 때 받아 둔 값 (useOldCardsRemoval)', () => {
  it('끝냈으면 달라진 것을 모두 버린다. 상관없는 것은 그대로 둔다', async () => {
    const { client, removal } = open();

    await removal.forgetAll();

    for (const [name, key] of Object.entries(CHANGED)) {
      expect(client.getQueryData(key), name).toBeUndefined();
    }
    expect(client.getQueryData(queryKeys.travelers)).toBe('전');
  });

  it('끝냈는지 모르면 받아 둔 값을 남긴 채 모두 다시 읽게 한다', async () => {
    const { client, removal } = open();

    await removal.reloadAll();

    for (const [name, key] of Object.entries(CHANGED)) {
      expect(client.getQueryState(key), name).toMatchObject({ data: '전', isInvalidated: true });
    }
    expect(client.getQueryState(queryKeys.travelers)?.isInvalidated).toBe(false);
  });
});
