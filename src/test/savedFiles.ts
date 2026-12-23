/** 화면이 저장한 파일을 모은다. jsdom 에는 object URL 과 내려받기가 없어 대신 적어 둔다 */
export function catchSavedFiles() {
  const files = new Map<string, Blob>();
  const saved: { name: string; file: Blob | undefined }[] = [];
  /** 아직 해제하지 않은 파일 주소 */
  const urls = new Set<string>();
  URL.createObjectURL = (file) => {
    const url = `blob:test/${files.size + 1}`;
    files.set(url, file as Blob);
    urls.add(url);
    return url;
  };
  URL.revokeObjectURL = (url) => void urls.delete(url);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ name: this.download, file: files.get(this.href) });
  });
  return { saved, urls };
}
