import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'XpressDataGH',
    short_name: 'XpressDataGH',
    description: 'Instant Data Bundles & Digital Services in Ghana',
    start_url: '/',
    display: 'standalone',
    background_color: '#F3F6FA',
    theme_color: '#071B3A',
    icons: [
      {
        src: '/icon-store-192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/icon-store.png',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
  };
}
