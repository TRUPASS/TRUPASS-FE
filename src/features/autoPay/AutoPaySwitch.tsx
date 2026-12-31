import { useId } from 'react';
import { cx } from '@/shared/lib/cx';
import { Checkbox } from '@/shared/ui/Check';
import { Note } from '@/shared/ui/Status';
import { BlockNote } from './BlockNote';
import { CardAndLimits } from './CardAndLimits';
import { TestPaymentNote } from './TestPaymentNote';
import { TravelersField } from './TravelersField';
import { TRAVELERS_MAX, type AutoPayChoice } from './useAutoPayChoice';
import { WaitField } from './WaitField';

/** 스위치 칸. 켠 채로 시작할 수 없으면 여기로 초점을 옮긴다 */
export const AUTO_PAY_ID = 'auto-pay';

const PICK_GUIDE = '문장에 적은 인원만큼 골라 주세요. 다르면 자동 결제하지 않습니다.';

/** 새 검색의 자동 결제 칸. 늘 꺼진 채로 시작하고, 켜면 여행자 · 동의 · 카드와 한도를 보여 준다 */
export function AutoPaySwitch({ auto, busy }: { auto: AutoPayChoice; busy: boolean }) {
  const { on, blocked } = auto;
  const noteId = useId();
  if (!auto.shown) return null;
  return (
    <section
      id={AUTO_PAY_ID}
      className={cx('pnl', 'home-ap', on && 'on')}
      aria-label="AI 자동 결제"
      tabIndex={-1}
    >
      <div className="pnl-b g12">
        <Checkbox
          role="switch"
          className="toggle"
          textClassName="w6"
          checked={on}
          // 켤 수 없을 때도 이미 켠 것은 끌 수 있다
          disabled={busy || (!on && blocked !== null)}
          aria-describedby={noteId}
          onChange={(e) => auto.turn(e.target.checked)}
        >
          AI 자동 결제
        </Checkbox>
        <div>
          <p id={noteId} className="t-sm c2">
            켜고 검색하면 결제 버튼을 누르지 않아도 1순위 조합을 결제합니다. 검색을 시작할 때
            패스키로 한 번 서명하고, 결제 전에는 화면이나 메일에서 멈출 수 있습니다. 이번 검색에만
            적용됩니다.
          </p>
          <div className="home-ap-b g8" role="status">
            {on && <TestPaymentNote />}
            {blocked && <BlockNote {...blocked} />}
          </div>
        </div>
        {on && (
          <>
            <TravelersField
              travelers={auto.travelers}
              picked={auto.picked}
              need={TRAVELERS_MAX}
              guide={PICK_GUIDE}
              busy={busy}
              count={`${auto.ids.length}명 고름 (${TRAVELERS_MAX}명까지)`}
              onChoose={auto.choose}
            >
              {auto.expired && (
                <div role="status">
                  <Note tone="y" icon="warning--alt">
                    여권 유효기간이 지난 여행자가 있습니다. 해외 여행이면 자동 결제하지 않습니다.
                  </Note>
                </div>
              )}
            </TravelersField>
            <WaitField
              id="auto-pay-wait"
              value={auto.waitMinutes}
              disabled={busy}
              onChange={auto.wait}
            />
            <Checkbox
              className="top"
              checked={auto.agreed}
              disabled={busy}
              onChange={(e) => auto.agree(e.target.checked)}
            >
              예약에 필요한 여행자 정보를 항공사와 숙소에 제공하는 데 동의합니다.
            </Checkbox>
            <CardAndLimits mandate={auto.mandate} />
          </>
        )}
      </div>
    </section>
  );
}
