// 응답을 검사해서 읽는 도구. 있어야 하는 칸이 약속한 값이 아니면 Malformed 를 던지고, readResult 가 ApiError 로 바꾼다.
import { ApiError, unwrap, unwrapResult } from './client';

export type Check<T> = (v: unknown) => v is T;

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;
export const isText: Check<string> = (v): v is string => typeof v === 'string' && v.length > 0;
export const isId: Check<number> = (v): v is number => Number.isSafeInteger(v) && (v as number) > 0;
export const isCount: Check<number> = (v): v is number =>
  Number.isSafeInteger(v) && (v as number) >= 0;
export const isNumber: Check<number> = (v): v is number => Number.isFinite(v);
export const isFlag: Check<boolean> = (v): v is boolean => typeof v === 'boolean';
export const isTime: Check<string> = (v): v is string => isText(v) && !Number.isNaN(Date.parse(v));
export const isOneOf =
  <T extends string>(...values: T[]): Check<T> =>
  (v): v is T =>
    (values as unknown[]).includes(v);
/** 있어야 하는 칸이 약속한 값이 아닐 때. 밖으로는 ApiError 로 바꿔 던진다 */
export class Malformed extends Error {}

export function need<T>(v: unknown, check: Check<T>): T {
  if (!check(v)) throw new Malformed();
  return v;
}
/** 값이 없으면 null 로 온다. 키가 빠져 와도 없는 것으로 본다 */
export const orNull = <T>(v: unknown, check: Check<T>): T | null =>
  v == null ? null : need(v, check);
export const record = (v: unknown) => need(v, isRecord);
/** 모든 줄을 읽는다. 하나라도 읽지 못하면 실패한다 (여행이나 금액을 조용히 빠뜨리지 않는다) */
export const all = <T>(v: unknown, read: (item: unknown) => T): T[] =>
  need(v, (a): a is unknown[] => Array.isArray(a)).map(read);

/**
 * 성공하면 JSON 이 아니라 파일이 오는 응답을 읽는다. 성공 응답인데 그 파일이 아니면(빈 응답 · 로그인 화면 · 오류 본문)
 * 열리지 않는 파일을 저장하지 않게 ApiError 로 본다.
 */
export function readFile(
  res: { data?: Blob; error?: unknown; response: Response },
  mime: string,
): Blob {
  const file: Blob | undefined = unwrap(res);
  if (!file?.size || file.type.split(';')[0]?.trim().toLowerCase() !== mime) {
    throw new ApiError(res.response.status, undefined);
  }
  return file;
}

/** 응답을 읽는다. 약속한 모양이 아니면 ApiError */
export function readResult<T>(
  res: { data?: { isSuccess?: boolean; result?: unknown }; error?: unknown; response: Response },
  read: (raw: unknown) => T,
): T {
  const result = unwrapResult(res);
  try {
    return read(result);
  } catch (error) {
    if (error instanceof Malformed) throw new ApiError(res.response.status, res.data);
    throw error;
  }
}
