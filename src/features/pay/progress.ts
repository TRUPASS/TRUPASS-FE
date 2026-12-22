// 주문 진행 상태(GET /checkouts/{id})의 단계를 화면에 적는 말. 상품 이름과 단계별 시각은 응답에 없다.
import type {
  CheckoutDraft,
  CheckoutProgress,
  CheckoutStep,
  CheckoutStepType,
} from '@/shared/api/checkout';

export interface StepView {
  tone?: 'ok' | 'run' | 'bad';
  text: string;
}

/** 판매자마다 하는 단계. COLLECT(내 카드 결제)는 판매자가 아니라 주문에 한 번 있다 */
export type SellerStage = Exclude<CheckoutStepType, 'COLLECT'>;

export interface SellerView {
  merchantId: string;
  /** 상품 이름. 이 탭에서 만든 초안이 없으면(새로고침 등) 판매자 번호로 적는다 */
  name: string;
  /** 확정된 금액. 초안이 없으면 모른다 */
  amount: number | null;
  stages: Record<SellerStage, StepView | null>;
}

const WORDS: Record<
  CheckoutStepType,
  { running: string; done: string; failed: string; undone: string }
> = {
  HOLD: { running: '확보 중', done: '확보 완료', failed: '확보 실패', undone: '확보 취소' },
  COLLECT: { running: '결제 중', done: '결제 완료', failed: '결제 실패', undone: '결제 취소' },
  PAY: { running: '결제 중', done: '결제 완료', failed: '결제 실패', undone: '결제 취소' },
  CONFIRM: { running: '확정 중', done: '예약 확정', failed: '확정 실패', undone: '예약 취소' },
};

/** 지금 하고 있는 단계. 서버는 받은 순서대로 하나씩 하므로, 진행 중이면 아직 시작하지 않은 첫 단계다 */
const runningStep = ({ status, steps }: CheckoutProgress) =>
  status === 'IN_PROGRESS' ? steps.find((s) => s.status === 'PENDING') : undefined;

function stepView(
  step: CheckoutStep,
  progress: CheckoutProgress,
  running = runningStep(progress),
): StepView {
  const words = WORDS[step.type];
  switch (step.status) {
    case 'SUCCEEDED':
      return { tone: 'ok', text: words.done };
    case 'FAILED':
      return { tone: 'bad', text: words.failed };
    case 'COMPENSATED':
      return { text: words.undone };
    case 'COMPENSATION_FAILED':
      return { tone: 'bad', text: '확인 필요' };
    case 'PENDING':
      // 앞 단계가 실패하면 뒤 단계는 시작하지 않은 채로 끝난다
      if (progress.status !== 'IN_PROGRESS') return { text: '진행 안 함' };
      return step === running ? { tone: 'run', text: words.running } : { text: '대기' };
  }
}

/** 판매자별 확보 · 결제 · 확정. 판매자는 단계에 나온 순서대로 둔다 */
export function sellersOf(progress: CheckoutProgress, draft: CheckoutDraft | null): SellerView[] {
  const running = runningStep(progress);
  const sellers = new Map<string, SellerView>();
  for (const step of progress.steps) {
    if (step.type === 'COLLECT') continue;
    let seller = sellers.get(step.merchantId);
    if (!seller) {
      const item = draft?.items.find((i) => i.merchantId === step.merchantId);
      seller = {
        merchantId: step.merchantId,
        name: item?.title ?? `판매자 ${step.merchantId}`,
        amount: item?.amount ?? null,
        stages: { HOLD: null, PAY: null, CONFIRM: null },
      };
      sellers.set(step.merchantId, seller);
    }
    seller.stages[step.type] = stepView(step, progress, running);
  }
  return [...sellers.values()];
}

/** 내 카드 결제(COLLECT) 단계. 없으면 null */
export function collectOf(progress: CheckoutProgress): StepView | null {
  const step = progress.steps.find((s) => s.type === 'COLLECT');
  return step ? stepView(step, progress) : null;
}

/** 성공한 단계 수와 전체 단계 수 */
export const stepCount = ({ steps }: CheckoutProgress) => ({
  done: steps.filter((s) => s.status === 'SUCCEEDED').length,
  all: steps.length,
});
