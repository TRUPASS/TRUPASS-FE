import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { afterLogin } from '@/features/auth/next';
import {
  TERMS_ORDER,
  emptyDraft,
  saveFailure,
  toProfileBody,
  type ProfileDraft,
} from '@/features/profile/form';
import { ProfileForm } from '@/features/profile/ProfileForm';
import { checkShownTerms, termsState, textMatches } from '@/features/profile/terms';
import type { TermsType } from '@/shared/api/profile';
import { useSaveProfile, useTerms } from '@/shared/api/queries/me';
import { authMode } from '@/shared/auth/mode';
import { seoulDate } from '@/shared/lib/seoulDate';
import { U } from '@/shared/sample/data';

interface SignupFormProps {
  /** 로그인한 Google 계정의 이메일 (고칠 수 없다) */
  email: string;
  /** 닉네임 칸에 처음 채워 둘 값 (Google 계정의 이름) */
  nickname: string;
}

/** 로그인 없이 화면만 볼 때(off)의 예시 값: 디자인 그대로 */
const sampleDraft = (nickname: string): ProfileDraft => ({
  nickname,
  birthYear: U.birth,
  gender: 'FEMALE',
  interests: ['CULTURE', 'ARCHITECTURE'],
  terms: { TERMS_OF_SERVICE: true, PRIVACY_COLLECTION: true, MARKETING: false },
});

/**
 * 회원 정보 입력 폼. 닉네임 · 출생 연도 · 성별(선택) · 여행 관심사(0~3개) · 약관을 PUT /users/me/profile 로 저장한다.
 * 저장하면 응답(Me, profileCompleted = true)으로 로그인 상태를 바꾸고, 회원 정보 입력 화면이 다음 화면으로 넘긴다
 * (저장을 기다리는 사이 화면을 떠났거나 다른 계정으로 바뀌었으면 넘기지 않는다). 서버가 거절하면 그 칸 아래에 서버 문구를 보여 주고 머문다.
 * 약관 옆에는 지금 판(GET /terms)을 적는다. 약관은 직접 동의하도록 처음에 체크하지 않는다. 판을 받기 전이거나 받지 못했으면 체크할 수 없고,
 * 저장 직전에 판이 바뀌었으면 보내지 않고 새 판을 보여 준 뒤 다시 동의하게 한다. 이 앱에 들어 있는 글([보기])의 판이 서버의 판과 다른 약관은
 * 동의를 받지 않는다.
 * 로그인 없이 화면만 볼 때(off)는 디자인의 예시 값으로 채우고, 서버 없이 다음 화면으로 넘어간다.
 */
export function SignupForm({ email, nickname }: SignupFormProps) {
  const navigate = useNavigate();
  const { search } = useLocation();
  const offline = authMode === 'off';
  const save = useSaveProfile();
  const terms = useTerms({ enabled: !offline });
  const [initial] = useState(() => (offline ? sampleDraft(nickname) : emptyDraft(nickname)));
  const [thisYear] = useState(() => Number(seoulDate(Date.now()).slice(0, 4)));
  const termsVersion = Object.fromEntries(
    (terms.data ?? []).map((t) => [t.type, t.version]),
  ) as Partial<Record<TermsType, string>>;

  return (
    <ProfileForm
      email={email}
      initial={initial}
      thisYear={thisYear}
      withTerms
      termsVersion={termsVersion}
      termsState={offline ? 'ready' : termsState(terms)}
      termsOutdated={
        !offline && terms.data ? TERMS_ORDER.filter((type) => !textMatches(terms.data, type)) : []
      }
      onRetryTerms={() => void terms.refetch()}
      submitLabel="가입하고 검색 시작"
      busyLabel="저장하는 중"
      footnote="가입을 마치면 적어 둔 조건으로 바로 검색합니다."
      onSave={async (draft) => {
        if (offline) {
          void navigate(afterLogin(search));
          return null;
        }
        try {
          await save.mutateAsync(async () => {
            await checkShownTerms(
              terms.data,
              TERMS_ORDER.filter((type) => draft.terms[type]),
            );
            return toProfileBody(draft);
          });
          return null;
        } catch (error) {
          const failed = saveFailure(error);
          if (failed.termsChanged) await terms.refetch(); // 새 판을 보여 준 뒤 다시 동의를 받는다
          return failed;
        }
      }}
    />
  );
}
