import { useState } from 'react';
import { draftFromMe, saveFailure, toProfileBody } from '@/features/profile/form';
import { ProfileForm } from '@/features/profile/ProfileForm';
import type { Me } from '@/shared/api/profile';
import { useSaveProfile, useSavingProfile } from '@/shared/api/queries/me';
import { seoulDate } from '@/shared/lib/seoulDate';
import { Note } from '@/shared/ui/Status';

/**
 * 회원 정보 수정. 회원 정보 입력 폼을 그대로 쓰고(약관 칸 없이) PUT /users/me/profile 로 전체를 다시 보낸다.
 * 약관은 지금 동의를 그대로 보낸다. 마케팅 약관이 지난 판이면 수신 동의를 이어 보내지 않는다:
 * 보내면 사용자가 보지 않은 새 판에 동의한 것으로 기록되기 때문이다(수신을 이어 가려면 마케팅 수신에서 새 약관에 동의한다).
 */
export function ProfilePanel({ me }: { me: Me }) {
  const save = useSaveProfile();
  // 마케팅 수신 저장(다른 패널)이 진행 중이면 그 결과가 반영될 때까지 [저장]을 잠근다
  const saving = useSavingProfile();
  const [saved, setSaved] = useState(false);
  const [thisYear] = useState(() => Number(seoulDate(Date.now()).slice(0, 4)));
  const staleMarketing = me.agreements.marketing && me.agreements.outdated.includes('MARKETING');

  return (
    <div className="g12">
      {saved && (
        <div role="status">
          <Note tone="g" icon="checkmark--outline">
            회원 정보를 저장했습니다.
          </Note>
        </div>
      )}
      {staleMarketing && (
        <Note tone="y" icon="warning--alt">
          여행 혜택 · 알림 수신 약관이 바뀌었습니다. 회원 정보를 저장하면 이전 약관에 대한 수신
          동의는 해제됩니다. 계속 받으려면 아래 [새 약관에 동의]를 눌러 주세요.
        </Note>
      )}
      <ProfileForm
        email={me.user.email}
        initial={draftFromMe(me)}
        thisYear={thisYear}
        withTerms={false}
        locked={saving}
        submitLabel="저장"
        busyLabel="저장하는 중"
        footnote="관심사와 연령대는 AI 추천에 반영됩니다."
        onSave={async (draft) => {
          setSaved(false);
          try {
            // 약관은 저장 직전의 최신 동의를 그대로 보낸다. 마케팅이 지난 판이면 수신 동의를 이어 보내지 않는다
            await save.mutateAsync((latest) =>
              toProfileBody({
                ...draft,
                terms: {
                  TERMS_OF_SERVICE: latest.agreements.termsOfService,
                  PRIVACY_COLLECTION: latest.agreements.privacyCollection,
                  MARKETING:
                    latest.agreements.marketing &&
                    !latest.agreements.outdated.includes('MARKETING'),
                },
              }),
            );
            setSaved(true);
            return null;
          } catch (error) {
            return saveFailure(error);
          }
        }}
      />
    </div>
  );
}
