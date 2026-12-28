import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

interface Tab {
  key: string;
  label: string;
  panel: ReactNode;
}

const STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };

/** 탭. 처음에는 첫 탭을 연다. 좌우 화살표 · Home · End 로도 옮긴다. 닫힌 탭의 내용은 숨겨만 두어 펼친 상태가 남는다 */
export function Tabs({ label, tabs }: { label: string; tabs: readonly Tab[] }) {
  const id = useId();
  const [at, setAt] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: KeyboardEvent) => {
    const last = tabs.length - 1;
    const step = STEP[e.key];
    const to =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? last
          : step !== undefined
            ? (at + step + tabs.length) % tabs.length
            : null;
    if (to === null) return;
    e.preventDefault();
    setAt(to);
    buttons.current[to]?.focus();
  };

  return (
    <div className="g12">
      <div className="tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
        {tabs.map((t, i) => (
          <button
            key={t.key}
            ref={(el) => {
              buttons.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${id}-t-${t.key}`}
            aria-selected={i === at}
            aria-controls={`${id}-p-${t.key}`}
            tabIndex={i === at ? 0 : -1}
            onClick={() => setAt(i)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => (
        <div
          key={t.key}
          role="tabpanel"
          id={`${id}-p-${t.key}`}
          aria-labelledby={`${id}-t-${t.key}`}
          hidden={i !== at}
        >
          {t.panel}
        </div>
      ))}
    </div>
  );
}
