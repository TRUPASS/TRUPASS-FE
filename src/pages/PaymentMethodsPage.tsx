import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import type { PaymentMethod } from '@/shared/api/paymentMethod';
import { usePaymentMethods } from '@/shared/api/queries/paymentMethods';
import { authMode } from '@/shared/auth/mode';
import { cx } from '@/shared/lib/cx';
import { Button } from '@/shared/ui/Button';
import { Icon } from '@/shared/ui/Icon';
import { Note, Spinner, Tag } from '@/shared/ui/Status';

const two = (n: number) => String(n).padStart(2, '0');

/** 날짜를 "2026.12.13" 으로 적는다 (이 기기의 시간대) */
function day(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`;
}

/** 카드 종류, 유효기간("12/29", PG 가 주지 않으면 뺀다), 등록한 날 */
function detailOf({ cardType, expiryMonth, expiryYear, createdAt }: PaymentMethod): string {
  const expiry =
    expiryMonth !== null && expiryYear !== null
      ? `유효기간 ${two(expiryMonth)}/${two(expiryYear % 100)}`
      : null;
  return [cardType === 'CHECK' ? '체크카드' : '신용카드', expiry, `등록 ${day(createdAt)}`]
    .filter((part) => part !== null)
    .join(' · ');
}

/** 카드 한 줄: 카드사와 끝 4자리, 종류 · 유효기간 · 등록한 날, 결제 권한 연결 여부. first 면 위쪽 선을 긋지 않는다 */
function PaymentMethodRow({ method, first }: { method: PaymentMethod; first: boolean }) {
  return (
    <li className={cx('doc', first && 'first')}>
      <Icon name="purchase" size={20} className="c2" />
      <div className="g2 grow">
        <div className="row g8 wrap">
          <span className="t-md w5 num">{`${method.cardCompany} ···· ${method.cardLast4}`}</span>
          {method.linkedToMandate && <Tag tone="b">결제 권한에 연결됨</Tag>}
        </div>
        <span className="t-md num">{detailOf(method)}</span>
      </div>
    </li>
  );
}

/** 결제수단 관리. 계정 메뉴의 [결제수단 관리]를 누르면 온다. 등록한 카드를 최근 등록 순으로 보여 준다. */
export function PaymentMethodsPage() {
  // 로그인 없이 화면만 볼 때(off)는 조회하지 않고 빈 상태를 보여 준다
  const signedIn = authMode !== 'off';
  const query = usePaymentMethods({ enabled: signedIn });

  const methods = query.data?.paymentMethods ?? [];
  const loading = signedIn && query.isPending;
  // 받아 둔 목록이 있으면 다시 불러오다 실패해도 그 목록을 그대로 보여 준다
  const loadFailed = signedIn && query.isError && query.data === undefined;
  const loaded = !loading && !loadFailed;

  return (
    <>
      <title>결제수단 | Trupass</title>
      <AppHeader />
      <main className="main">
        <div className="cx w680 g24">
          <div className="g10">
            <div className="pt">
              <h1 className="t-h1">결제수단</h1>
            </div>
            <p className="t-md c2 mw720">결제 권한에 연결해 쓸 카드를 확인합니다.</p>
          </div>

          <section className="pnl">
            <div className="pnl-h jb">
              <div className="row g10">
                <Icon name="wallet" size={20} />
                <h2 className="t-h3">등록된 카드</h2>
              </div>
              {loaded && <span className="t-sm c3 num">{`${methods.length}장`}</span>}
            </div>

            {loading && (
              <div className="pnl-b">
                <div className="row g8" role="status">
                  <Spinner />
                  <span className="t-md c2">카드를 불러오는 중입니다</span>
                </div>
              </div>
            )}

            {loadFailed && (
              <div className="pnl-b">
                <p className="t-md" role="alert">
                  카드 목록을 불러오지 못했습니다.
                </p>
                <div className="row">
                  <Button
                    icon="renew"
                    disabled={query.isFetching}
                    onClick={() => void query.refetch()}
                  >
                    다시 시도
                  </Button>
                </div>
              </div>
            )}

            {loaded && methods.length === 0 && (
              <div className="pnl-b">
                <p className="t-md">등록된 카드가 없습니다</p>
              </div>
            )}

            {methods.length > 0 && (
              <ul>
                {methods.map((method, i) => (
                  <PaymentMethodRow key={method.paymentMethodId} method={method} first={i === 0} />
                ))}
              </ul>
            )}
          </section>

          <Note>
            카드를 등록하는 것만으로는 결제되지 않습니다. 결제 권한에 연결한 카드로만 결제됩니다.
          </Note>
        </div>
      </main>
      <AppFooter />
    </>
  );
}
