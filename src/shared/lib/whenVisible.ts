/** 화면이 보일 때 한 번 부른다. 다른 탭에 가려져 있으면 보일 때까지 기다린다. 돌려주는 함수로 그만 기다린다 */
export function whenVisible(run: () => void): () => void {
  if (document.visibilityState === 'visible') {
    run();
    return () => undefined;
  }
  const check = () => {
    if (document.visibilityState !== 'visible') return;
    document.removeEventListener('visibilitychange', check);
    run();
  };
  document.addEventListener('visibilitychange', check);
  return () => document.removeEventListener('visibilitychange', check);
}
