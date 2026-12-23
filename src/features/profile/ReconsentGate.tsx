import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation } from 'react-router';
import { needsConsentFirst } from '@/features/auth/next';
import { useLogout } from '@/features/auth/useLogout';
import { DOCUMENT_OF } from '@/features/terms/documents';
import { LegalViewButton } from '@/features/terms/LegalViewButton';
import { TermsTextOutdated } from '@/features/terms/TermsTextOutdated';
import type { Me, TermsType } from '@/shared/api/profile';
import { queryKeys } from '@/shared/api/queries/keys';
import { useMe, useSaveProfile, useTerms } from '@/shared/api/queries/me';
import { Button } from '@/shared/ui/Button';
import { Checkbox } from '@/shared/ui/Check';
import { Modal } from '@/shared/ui/Modal';
import { Note } from '@/shared/ui/Status';
import { REQUIRED_TERMS, TERMS_LABEL, bodyFromMe, saveFailure, termsName } from './form';
import { TermsLoadError } from './TermsLoadError';
import { TermsChangedError, checkShownTerms, termsState, textMatches, versionIn } from './terms';

/** 재동의 창. 지난 판에 동의한 필수 약관을 다시 받는다. 마케팅(선택)도 지난 판이면 함께 묻는다(체크하지 않은 채) */
function ReconsentDialog({ me }: { me: Me }) {
  // 창을 열 때마다 약관 판을 새로 받는다: 같은 탭에서 앞서 받은 판이 그사이 올라갔을 수 있다
  const terms = useTerms({ fresh: true });
  const client = useQueryClient();
  const save = useSaveProfile({ reconsent: true });
  const logout = useLogout();
  const outdatedRequired = REQUIRED_TERMS.filter((t) => me.agreements.outdated.includes(t));
  const marketingOutdated = me.agreements.outdated.includes('MARKETING');
  // 체크한 약관과 그때 보인 판. 판이 바뀌면 그 체크는 없던 것이 된다 (앞 판에 한 체크를 새 판의 동의로 쓰지 않는다)
  const [agreed, setAgreed] = useState<Partial<Record<TermsType, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const version = (type: TermsType) => versionIn(terms.data, type);
  const checked = (type: TermsType) => agreed[type] !== undefined && agreed[type] === version(type);
  // 보이는 판이 방금 받은 것일 때만 체크와 동의를 받는다 (판을 보여 주지 못한 채 동의한 것으로 적지 않는다)
  const state = termsState(terms);
  const termsReady = state === 'ready';
  const ready = outdatedRequired.every(checked);
  // 이 앱에 들어 있는 글의 판이 지금 판과 다른 약관: 새 글을 보여 줄 수 없으므로 동의를 받지 않는다
  const asked: TermsType[] = marketingOutdated
    ? [...outdatedRequired, 'MARKETING']
    : outdatedRequired;
  const unread = termsReady ? asked.filter((t) => !textMatches(terms.data, t)) : [];
  const blocked = outdatedRequired.some((t) => unread.includes(t));

  const agree = async () => {
    if (!termsReady || blocked) return;
    if (!ready) {
      setError('필수 약관에 다시 동의해 주세요.');
      return;
    }
    setError(null);
    const shown = terms.data; // 화면에 보인 판
    try {
      // 저장 직전의 최신 내 정보(닉네임 · 출생 연도 · 성별 · 관심사)를 그대로 보내고 약관만 지금 판으로 다시 동의한다.
      // 마케팅은 지난 판이면 이번에 고른 대로, 아니면 지금 동의 그대로 보낸다 (보지 않은 새 판에 동의한 것으로 적지 않는다)
      await save.mutateAsync(async (latest) => {
        const outdated = latest.agreements.outdated;
        // 창을 연 뒤 다른 필수 약관도 지난 판이 됐다: 보여 주지 않은 약관에 동의한 것으로 적지 않는다
        if (REQUIRED_TERMS.some((t) => outdated.includes(t) && !checked(t))) {
          throw new TermsChangedError();
        }
        await checkShownTerms(shown, asked.filter(checked)); // 화면에 보인 판이 그사이 또 올라갔으면 보내지 않는다
        return bodyFromMe(latest, {
          TERMS_OF_SERVICE: true,
          PRIVACY_COLLECTION: true,
          MARKETING: outdated.includes('MARKETING')
            ? checked('MARKETING')
            : latest.agreements.marketing,
        });
      });
    } catch (e) {
      if (e instanceof TermsChangedError) {
        setError(e.message);
        setAgreed({}); // 새 판을 본 뒤 다시 체크하게 한다
        void client.invalidateQueries({ queryKey: queryKeys.me(me.user.userId) });
        void terms.refetch();
        return;
      }
      const failed = saveFailure(e);
      setError(failed.message ?? Object.values(failed.fields)[0] ?? '동의를 저장하지 못했습니다.');
    }
  };

  const row = (type: TermsType, required: boolean) => (
    <div key={type} className="term">
      <Checkbox
        checked={checked(type)}
        required={required}
        disabled={!termsReady || save.isPending || unread.includes(type)}
        onChange={(e) => {
          const shown = e.target.checked ? version(type) : undefined;
          setAgreed((a) => ({ ...a, [type]: shown }));
          setError(null);
        }}
      >
        {TERMS_LABEL[type]}
      </Checkbox>
      <div className="row g10">
        {version(type) && (
          <span className="t-xs c3 num" title="약관 판">
            {`${version(type)} (새 판)`}
          </span>
        )}
        <LegalViewButton name={DOCUMENT_OF[type]} label={termsName(type)} />
      </div>
    </div>
  );

  return (
    <Modal
      title="약관이 바뀌었습니다"
      sub="계속 이용하려면 바뀐 약관에 다시 동의해 주세요."
      foot={
        <>
          <Button kind="txt n" disabled={save.isPending} onClick={() => void logout()}>
            로그아웃
          </Button>
          <Button
            kind="pri"
            disabled={save.isPending || !termsReady || blocked}
            onClick={() => void agree()}
          >
            {save.isPending ? '저장하는 중' : '동의하고 계속'}
          </Button>
        </>
      }
    >
      <div className="pnl-b g10">
        {outdatedRequired.map((t) => row(t, true))}
        {marketingOutdated && (
          <>
            {row('MARKETING', false)}
            <p className="t-xs c3">
              {me.agreements.marketing
                ? '여행 혜택 · 알림을 계속 받으려면 새 판에 다시 동의해 주세요. 동의하지 않으면 수신이 해제됩니다.'
                : '여행 혜택 · 알림 수신은 선택입니다.'}
            </p>
          </>
        )}
        {state === 'error' && <TermsLoadError onRetry={() => void terms.refetch()} />}
        {unread.length > 0 && <TermsTextOutdated names={unread.map(termsName)} />}
        {error && (
          <div role="alert">
            <Note tone="y" icon="warning--alt">
              {error}
            </Note>
          </div>
        )}
      </div>
    </Modal>
  );
}

/**
 * 약관 재동의. 회원 정보 입력을 마친 회원의 필수 약관 중 하나라도 지난 판이면(agreements.reconsentRequired) 앱에 들어올 때 창을 띄운다.
 * 동의하면 PUT /users/me/profile 로 지금 내 정보를 그대로 보내고 약관을 true 로 보낸다. 응답의 reconsentRequired 가 false 가 되면 창이 닫힌다.
 * 창은 닫을 수 없다: 동의하거나 로그아웃한다. 약관마다 [보기]로 글을 읽을 수 있고, 약관 화면에서는 창을 띄우지 않는다. 선택 약관(마케팅)만 지난 판이면 띄우지 않는다(설정의 마케팅 수신 옆에만 알린다).
 */
export function ReconsentGate() {
  const { pathname } = useLocation();
  const { data } = useMe();
  if (!data?.profileCompleted || !data.agreements.reconsentRequired) return null;
  if (!needsConsentFirst(pathname)) return null;
  return <ReconsentDialog key={data.user.userId} me={data} />;
}
