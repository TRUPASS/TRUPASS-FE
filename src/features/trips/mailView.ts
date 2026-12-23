import { stampText } from '@/features/search/progressText';
import type { TripMail } from '@/shared/api/tripDocuments';

export interface MailView {
  /** 상태 한마디. 확인하지 못했으면 없다 */
  badge: { tone?: 'ok' | 'bad' | 'run'; text: string } | null;
  lines: string[];
  /** 메일 버튼. 없으면 두지 않는다. off 면 눌러지지 않는다 */
  button: { text: string; off?: boolean } | null;
}

const RESEND = '메일 다시 보내기';

// 메일마다 붙는 문서. 취소한 여행의 메일에는 환불 내역이 적힌 영수증만 붙는다
const CONFIRMED = { name: '확정 메일', of: '영수증과 예약 확정서를', on: '영수증과 예약 확정서는' };
const CANCELLED = {
  name: '취소 메일',
  of: '환불 내역이 적힌 영수증을',
  on: '환불 내역이 적힌 영수증은',
};

/**
 * 예약 확정 메일(취소한 여행이면 취소 메일)의 상태를 화면의 글로 바꾼다. 메일은 문서를 모두 붙인 한 통이다.
 * 서버는 발송 서비스가 받았는지(SENT)까지만 안다. 받은편지함에 닿았다고 쓰지 않고, 실제로 보내지 않은 것(SIMULATED)을 보냈다고 쓰지 않는다.
 * late: 한참 지켜봐도 아직 보내는 중이라 다시 읽기를 멈췄다
 */
export function mailView(
  mail: TripMail | null,
  { late, email, cancelled = false }: { late: boolean; email: string; cancelled?: boolean },
): MailView {
  const { name, of, on } = cancelled ? CANCELLED : CONFIRMED;
  if (!mail) {
    return {
      badge: { text: '보낸 메일 없음' },
      lines: [
        `이 여행의 ${name}을 보낸 적이 없습니다.`,
        `${of} 붙인 메일을 ${email} 주소로 받을 수 있습니다.`,
      ],
      button: { text: '메일로 받기' },
    };
  }
  switch (mail.status) {
    case 'PENDING':
      return {
        badge: { tone: 'run', text: '보내는 중' },
        lines: [
          `${of} 붙인 메일을 ${email} 주소로 보내는 중입니다.`,
          ...(late
            ? [
                '메일을 보내는 데 시간이 걸리고 있습니다. 계속 시도하고 있으니 잠시 뒤 이 화면을 다시 열어 확인해 주세요.',
              ]
            : []),
        ],
        button: { text: RESEND, off: true },
      };
    case 'SENT': {
      const at = stampText(mail.sentAt);
      return {
        badge: { tone: 'ok', text: '보냄' },
        lines: [
          `${of} 붙인 메일을 ${email} 주소로 ${at ? `${at}에 ` : ''}보냈습니다.`,
          '메일이 보이지 않으면 스팸함을 확인해 주세요.',
        ],
        button: { text: RESEND },
      };
    }
    case 'SIMULATED':
      return {
        badge: { text: '보내지 않음' },
        lines: [`지금은 메일을 보내지 않습니다. ${on} PDF로 받아 주세요.`],
        button: null,
      };
    case 'FAILED':
      return {
        badge: { tone: 'bad', text: '보내지 못함' },
        lines: [`메일을 ${email} 주소로 보내지 못했습니다. 다시 보내거나 PDF로 받아 주세요.`],
        button: { text: RESEND },
      };
    case 'UNKNOWN':
      return {
        badge: null,
        lines: [`메일 상태를 확인하지 못했습니다. ${on} PDF로 받을 수 있습니다.`],
        button: null,
      };
  }
}
