import { NextResponse } from 'next/server';

export function GET() {
  return NextResponse.json(
    {
      name: 'XpressDataGH Admin',
      short_name: 'XDG Admin',
      description: 'Administrative Console for XpressDataGH',
      start_url: '/dagodzoisxpressdataghadmin',
      scope: '/dagodzoisxpressdataghadmin',
      display: 'standalone',
      background_color: '#07111F',
      theme_color: '#07111F',
      icons: [
        {
          src: '/icon-admin.png',
          sizes: '512x512',
          type: 'image/png',
        },
      ],
    },
    {
      headers: {
        'Content-Type': 'application/manifest+json; charset=utf-8',
      },
    }
  );
}
