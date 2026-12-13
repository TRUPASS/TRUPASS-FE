import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { RouterProvider } from 'react-router/dom';
import { withoutCardKeys } from '@/features/paymentMethod/cardWindow';
import { AppProviders } from './providers';
import { router } from './router';
import { SessionSync } from './SessionSync';

export function App() {
  return (
    <AppProviders>
      <SessionSync />
      <RouterProvider router={router} />
      {/* 카드 등록창에서 돌아온 주소의 인증 키 · 고객 키는 분석에 보내지 않는다 */}
      <Analytics beforeSend={(event) => ({ ...event, url: withoutCardKeys(event.url) })} />
      <SpeedInsights beforeSend={(event) => ({ ...event, url: withoutCardKeys(event.url) })} />
    </AppProviders>
  );
}
