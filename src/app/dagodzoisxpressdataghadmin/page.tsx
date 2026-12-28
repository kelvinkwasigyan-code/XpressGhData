import type { Metadata } from 'next';
import { AdminConsoleClient } from '@/components/AdminConsoleClient';

export const metadata: Metadata = {
  title: 'Administrative Console | XpressDataGH',
  description: 'Operations and agent command center for XpressDataGH.',
  manifest: '/dagodzoisxpressdataghadmin/manifest.webmanifest',
  icons: {
    icon: '/icon-admin.png',
    shortcut: '/icon-admin.png',
    apple: '/icon-admin.png',
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminPage() {
  return <AdminConsoleClient />;
}
