import { useCallback, useEffect, useRef } from 'react';

/** 나중에 불러도 마지막으로 그린 화면의 값으로 하는 함수. 묻거나 응답을 기다린 뒤에 부를 일에 쓴다 */
export function useLatestFn<Args extends unknown[], Result>(fn: (...args: Args) => Result) {
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  return useCallback((...args: Args) => latest.current(...args), []);
}
