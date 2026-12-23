/** 저장을 시작한 뒤 파일 주소를 살려 두는 시간. iOS Safari 는 저장할지 물은 뒤에야 파일을 읽어서 바로 해제하면 받지 못한다 */
export const FILE_URL_KEEP_MS = 40_000;

/** 받아 둔 파일을 name 으로 저장한다. 파일을 가리키는 주소(object URL)는 저장을 시작한 뒤 해제한다 */
export function saveFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), FILE_URL_KEEP_MS);
}
