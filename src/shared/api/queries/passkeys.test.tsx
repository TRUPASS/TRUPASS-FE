import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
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

const wrapperOf = (client: QueryClient) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };

function open() {
  const client = new QueryClient();
  for (const key of [...Object.values(CHANGED), queryKeys.travelers])
    client.setQueryData(key, '전');
  const { result } = renderHook(() => useOldCardsRemoval(), { wrapper: wrapperOf(client) });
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

  it.each(['forgetAll', 'reloadAll'] as const)(
    '%s: 권한 증명서는 버린다. 폐기됐을 수 있는 권한이 유효로 보이지 않는다',
    async (how) => {
      const { client, removal } = open();
      client.setQueryData(queryKeys.mandateCertificate(7), { status: 'ACTIVE' });

      await removal[how]();

      expect(client.getQueryData(queryKeys.mandateCertificate(7))).toBeUndefined();
    },
  );

  it.each(['forgetAll', 'reloadAll'] as const)(
    '%s: 카드 화면이 처음 묻는 중이었으면 새로 묻는다. 지우기 전에 읽은 목록이 늦게 와도 남지 않는다',
    async (how) => {
      const answers: ((list: string) => void)[] = [];
      const { result } = renderHook(
        () => ({
          removal: useOldCardsRemoval(),
          cards: useQuery({
            queryKey: queryKeys.paymentMethods,
            queryFn: () => new Promise<string>((answer) => answers.push(answer)),
          }),
        }),
        { wrapper: wrapperOf(new QueryClient()) },
      );
      await waitFor(() => expect(answers).toHaveLength(1));

      const done = result.current.removal[how]();
      await waitFor(() => expect(answers).toHaveLength(2));
      answers[0]!('지우기 전');
      answers[1]!('지운 뒤');
      await done;

      await waitFor(() => expect(result.current.cards.data).toBe('지운 뒤'));
    },
  );
});
