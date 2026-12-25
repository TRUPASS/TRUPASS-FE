import { useRef, useState } from 'react';
import { ApiError } from '@/shared/api/client';
import { useEditTripDocuments, useReloadTrips } from '@/shared/api/queries/tripDocuments';
import {
  getTripPdf,
  resendTripMail,
  type DocumentType,
  type TripMail,
} from '@/shared/api/tripDocuments';
import { getTripCalendar, type TripSummary } from '@/shared/api/trips';
import { AccountChangedError } from '@/shared/auth/accountChanged';
import { useSignedInUser } from '@/shared/auth/member';
import { session } from '@/shared/auth/session';
import { saveFile } from '@/shared/lib/saveFile';

/**
 * 화면이 아는 예약 상태가 낡았다: 확인 중(409_1) · 취소하는 중(409_2) · 취소됨(409_3. 영수증만 받을 수 있다)
 * · 확정된 여행이 아니라 캘린더 파일을 받을 수 없다(TRIP409_1)
 */
const STATUS_CHANGED: readonly (string | undefined)[] = [
  'DOCUMENT409_1',
  'DOCUMENT409_2',
  'DOCUMENT409_3',
  'TRIP409_1',
];
/** 메일을 하루에 보낼 수 있는 만큼 다시 보냈다 */
const MAIL_LIMIT = 'DOCUMENT429_1';

export const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : undefined);

/** 실패한 이유. 서버가 업무 오류로 준 문장은 그대로 쓰고, 그 밖(연결 문제 · 5xx · 없는 API)은 fallback */
export function reasonOf(error: unknown, fallback: string): string {
  if (error instanceof AccountChangedError) return error.message;
  const own = codeOf(error)?.startsWith('COMMON') === false;
  if (error instanceof ApiError && error.status < 500 && own) {
    return error.serverMessage ?? fallback;
  }
  return fallback;
}

/** 모든 문서를 담은 한 파일의 이름 (서버가 붙이는 이름과 같다) */
export const allDocsName = (orderNo: string) => `trupass-${orderNo}.pdf`;

export interface FileAction {
  busy: boolean;
  /** 받아서 저장했다 */
  done: boolean;
  /** 받지 못한 이유 */
  problem: string | null;
  start: () => Promise<void>;
}

/**
 * 누른 사람(owner)의 토큰으로 파일을 받아 fileName 으로 저장한다. 버튼마다 하나씩 써서 받는 동안 그 버튼만 막는다.
 * 파일에는 여행자 이름이나 일정이 있어 저장하고 나면 어디에도 두지 않는다.
 */
function useFile(
  get: (owner: number) => Promise<Blob>,
  fileName: string,
  fallback: string,
): FileAction {
  const owner = useSignedInUser()?.userId;
  const reloadTrips = useReloadTrips();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const start = async () => {
    if (running.current || owner === undefined) return;
    running.current = true;
    setBusy(true);
    setDone(false);
    setProblem(null);
    try {
      const file = await get(owner);
      // 받는 사이 로그아웃했거나 다른 계정으로 바뀌었으면 앞 사람의 파일을 저장하지 않는다
      if (session.reload()?.user.userId !== owner) throw new AccountChangedError();
      saveFile(file, fileName);
      setDone(true);
    } catch (error) {
      setProblem(reasonOf(error, fallback));
      if (STATUS_CHANGED.includes(codeOf(error))) void reloadTrips();
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, done, problem, start };
}

/** 문서 PDF. type 이 null 이면 모든 문서를 담은 한 파일이다 */
export const usePdf = (tripId: number, type: DocumentType | null, fileName: string) =>
  useFile(
    (owner) => getTripPdf(tripId, type, owner),
    fileName,
    'PDF를 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
  );

/** 여행 일정 캘린더 파일. 이름은 서버가 붙이는 것과 같다 */
export const useCalendar = ({ tripId, orderNo }: TripSummary) =>
  useFile(
    (owner) => getTripCalendar(tripId, owner),
    `trupass-${orderNo}.ics`,
    '캘린더 파일을 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
  );

export interface MailAction {
  busy: boolean;
  /** 보내지 못한 이유 */
  problem: string | null;
  send: () => Promise<void>;
}

/** 예약 확정 메일(취소한 여행이면 취소 메일)을 다시 보낸다. 두 번 눌러도 한 번만 보낸다 */
export function useResendMail(
  tripId: number,
  mail: TripMail | null,
  cancelled: boolean,
): MailAction {
  const owner = useSignedInUser()?.userId;
  const { putMail, reload } = useEditTripDocuments(tripId, cancelled);
  const reloadTrips = useReloadTrips();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  /** 보내지 못한 이유와 그때 보이던 메일. 그 뒤 메일 상태가 바뀌었으면 지난 이유라 보이지 않는다 */
  const [failure, setFailure] = useState<{ text: string; at: string | null } | null>(null);
  const at = mail?.requestedAt ?? null;

  const send = async () => {
    if (running.current || owner === undefined) return;
    running.current = true;
    setBusy(true);
    setFailure(null);
    try {
      // 다른 탭에서 로그아웃했거나 계정이 바뀐 것을 이 탭이 아직 모를 수 있다. 보낸 메일은 되돌릴 수 없어 저장소를 다시 보고 보낸다
      if (session.reload()?.user.userId !== owner) throw new AccountChangedError();
      await putMail(owner, await resendTripMail(tripId, owner));
    } catch (error) {
      const text = reasonOf(error, '메일을 다시 보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
      const code = codeOf(error);
      setFailure({
        text: code === MAIL_LIMIT ? `${text} 문서는 PDF로 받을 수 있습니다.` : text,
        at,
      });
      if (STATUS_CHANGED.includes(code)) void reloadTrips();
      // 답을 받지 못했을 뿐 서버에는 들어갔을 수 있다. 문서함을 다시 읽어 확인한다
      else if (!(error instanceof ApiError && error.status < 500)) void reload();
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, problem: failure?.at === at ? failure.text : null, send };
}
