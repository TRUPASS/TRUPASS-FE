import { useState } from 'react';
import { bodyFromMe, saveFailure } from '@/features/profile/form';
import { checkTermsText } from '@/features/profile/terms';
import { LegalViewButton } from '@/features/terms/LegalViewButton';
import type { Me } from '@/shared/api/profile';
import { useSaveProfile, useSavingProfile } from '@/shared/api/queries/me';
import { Button } from '@/shared/ui/Button';
import { Checkbox } from '@/shared/ui/Check';
import { Icon } from '@/shared/ui/Icon';
import { Note, Tag } from '@/shared/ui/Status';

const two = (n: number) => String(n).padStart(2, '0');
/** 시각을 "2026.12.21" 로 적는다 (이 기기의 시간대) */
function day(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`;
}

/**
 * 마케팅(여행 혜택 · 알림) 수신. PUT /users/me/profile 에 저장 직전의 최신 회원 정보를 그대로 넣고 agreements.marketing 만 바꿔 보낸다.
 * 회원 정보 저장과 한 줄로 차례를 지키고, 어느 쪽이든 저장 중이면 토글을 잠근다.
 * 켜기 직전에 약관 판을 받아, 이 앱에 들어 있는 글의 판과 다르면 켜지 않는다.
 * 동의 중이면 지금 유지 중인 동의 시각(marketingAgreedAt)을 보인다.
 * 마케팅 약관이 지난 판(outdated)이면 "새 약관 동의 필요"를 붙이고 [새 약관에 동의]로 다시 동의를 받는다(강제하지 않는다).
 */
export function MarketingPanel({ me }: { me: Me }) {
  const save = useSaveProfile();
  // 회원 정보 저장(다른 패널)이 진행 중이면 그 결과가 반영될 때까지 기다린다
  const saving = useSavingProfile();
  const [error, setError] = useState<string | null>(null);
  const { marketing, marketingAgreedAt, outdated } = me.agreements;
  const stale = outdated.includes('MARKETING');

  const change = async (next: boolean) => {
    setError(null);
    try {
      await save.mutateAsync(async (latest) => {
        // 켤 때만 본다: [보기]의 글이 지금 판이 아니면 동의한 것으로 적지 않는다. 끄는 것은 언제나 된다
        if (next) await checkTermsText('MARKETING');
        return bodyFromMe(latest, { MARKETING: next });
      });
    } catch (e) {
      const failed = saveFailure(e);
      setError(failed.message ?? Object.values(failed.fields)[0] ?? '바꾸지 못했습니다.');
    }
  };

  return (
    <section className="pnl" aria-labelledby="acc-mkt-h">
      <div className="pnl-h">
        <div className="row g10">
          <Icon name="notification" size={20} />
          <h2 id="acc-mkt-h" className="t-h3">
            여행 혜택 · 알림 수신
          </h2>
        </div>
      </div>
      <div className="pnl-b g10">
        <div className="row jb g12 wrap">
          <div className="row g8 wrap">
            <Checkbox
              checked={marketing}
              disabled={saving}
              onChange={(e) => void change(e.target.checked)}
            >
              (선택) 여행 혜택 · 알림 수신에 동의합니다
            </Checkbox>
            <LegalViewButton name="marketing" label="마케팅 정보 수신 약관" />
            {marketing && stale && <Tag tone="y">새 약관 동의 필요</Tag>}
          </div>
          {marketing && stale && (
            <Button size="sm" disabled={saving} onClick={() => void change(true)}>
              새 약관에 동의
            </Button>
          )}
        </div>
        <p className="t-sm c3" role="status">
          {saving
            ? '저장하는 중입니다.'
            : marketing && marketingAgreedAt
              ? `${day(marketingAgreedAt)}에 동의했습니다. 언제든 끌 수 있습니다.`
              : '동의하면 항공권 · 숙소 할인과 여행 알림을 보내 드립니다.'}
        </p>
        {error && (
          <div role="alert">
            <Note tone="y" icon="warning--alt">
              {error}
            </Note>
          </div>
        )}
      </div>
    </section>
  );
}
