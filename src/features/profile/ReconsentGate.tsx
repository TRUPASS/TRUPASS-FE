import { useState } from 'react';
import { useLocation } from 'react-router';
import { routes } from '@/app/routes';
import { useLogout } from '@/features/auth/useLogout';
import type { Me, TermsType } from '@/shared/api/profile';
import { useMe, useSaveProfile, useTerms } from '@/shared/api/queries/me';
import { Button } from '@/shared/ui/Button';
import { Checkbox } from '@/shared/ui/Check';
import { Modal } from '@/shared/ui/Modal';
import { Note } from '@/shared/ui/Status';
import { REQUIRED_TERMS, TERMS_LABEL, bodyFromMe, saveFailure } from './form';

/** 재동의 창을 띄우지 않는 화면: 로그인 · 회원 정보 입력(입력 전이면 재동의할 것이 없다) */
const SKIP: string[] = [routes.login, routes.signup];

/** 재동의 창. 지난 판에 동의한 필수 약관을 다시 받는다. 마케팅(선택)도 지난 판이면 함께 묻는다(체크하지 않은 채) */
function ReconsentDialog({ me }: { me: Me }) {
  const terms = useTerms();
  const save = useSaveProfile();
  const logout = useLogout();
  const outdatedRequired = REQUIRED_TERMS.filter((t) => me.agreements.outdated.includes(t));
  const marketingOutdated = me.agreements.outdated.includes('MARKETING');
  const [checked, setChecked] = useState<Partial<Record<TermsType, boolean>>>({});
  const [error, setError] = useState<string | null>(null);
  const version = (type: TermsType) => terms.data?.find((t) => t.type === type)?.version;
  const ready = outdatedRequired.every((t) => checked[t]);

  const agree = async () => {
    if (!ready) {
      setError('필수 약관에 다시 동의해 주세요.');
      return;
    }
    setError(null);
    try {
      // 지금 내 정보(닉네임 · 출생 연도 · 성별 · 관심사)를 그대로 보내고 약관만 지금 판으로 다시 동의한다.
      // 마케팅은 지난 판이면 이번에 고른 대로, 아니면 지금 동의 그대로 보낸다 (보지 않은 새 판에 동의한 것으로 적지 않는다)
      await save.mutateAsync(
        bodyFromMe(me, {
          TERMS_OF_SERVICE: true,
          PRIVACY_COLLECTION: true,
          MARKETING: marketingOutdated ? Boolean(checked.MARKETING) : me.agreements.marketing,
        }),
      );
    } catch (e) {
      const failed = saveFailure(e);
      setError(failed.message ?? Object.values(failed.fields)[0] ?? '동의를 저장하지 못했습니다.');
    }
  };

  const row = (type: TermsType, required: boolean) => (
    <div key={type} className="term">
      <Checkbox
        checked={checked[type] ?? false}
        required={required}
        onChange={(e) => {
          setChecked((c) => ({ ...c, [type]: e.target.checked }));
          setError(null);
        }}
      >
        {TERMS_LABEL[type]}
      </Checkbox>
      {version(type) && (
        <span className="t-xs c3 num" title="약관 판">
          {`${version(type)} (새 판)`}
        </span>
      )}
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
          <Button kind="pri" disabled={save.isPending} onClick={() => void agree()}>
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
 * 창은 닫을 수 없다: 동의하거나 로그아웃한다. 선택 약관(마케팅)만 지난 판이면 띄우지 않는다(설정의 마케팅 수신 옆에만 알린다).
 */
export function ReconsentGate() {
  const { pathname } = useLocation();
  const { data } = useMe();
  if (!data?.profileCompleted || !data.agreements.reconsentRequired) return null;
  if (SKIP.includes(pathname.replace(/\/+$/, '') || '/')) return null;
  return <ReconsentDialog key={data.user.userId} me={data} />;
}
