import { NextResponse, type NextRequest } from 'next/server';

const ROOT_DOMAIN = 'xpressdatagh.com';
const RESERVED_SUBDOMAINS = new Set([
  'www',
  'api',
  'admin',
  'mail',
  'app',
  'cdn',
  'static',
]);

export function middleware(request: NextRequest) {
  const hostHeader = (request.headers.get('host') || '').toLowerCase().split(':')[0];

  // Force HTTPS on xpressdatagh.com and all subdomains so browsers never show insecure HTTP warnings
  const fwdProto = (request.headers.get('x-forwarded-proto') || '').toLowerCase();
  const cfVisitor = request.headers.get('cf-visitor') || '';
  const isHttp = fwdProto === 'http' || cfVisitor.includes('"scheme":"http"');
  if (isHttp && (hostHeader === ROOT_DOMAIN || hostHeader.endsWith(`.${ROOT_DOMAIN}`))) {
    const httpsUrl = request.nextUrl.clone();
    httpsUrl.protocol = 'https:';
    httpsUrl.host = hostHeader;
    httpsUrl.port = '';
    return NextResponse.redirect(httpsUrl, 301);
  }

  if (!hostHeader.endsWith(`.${ROOT_DOMAIN}`)) {
    return NextResponse.next();
  }

  let subdomain = hostHeader.slice(0, -(ROOT_DOMAIN.length + 1));
  if (subdomain.startsWith('www.')) {
    subdomain = subdomain.slice(4);
  }
  if (!subdomain || subdomain.includes('.') || RESERVED_SUBDOMAINS.has(subdomain)) {
    return NextResponse.next();
  }

  const { pathname, search } = request.nextUrl;
  if (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/s/') ||
    pathname === '/favicon.ico' ||
    pathname === '/robots.txt' ||
    pathname === '/sitemap.xml'
  ) {
    return NextResponse.next();
  }

  // Rewrite root or /store on <slug>.xpressdatagh.com to /s/<slug>
  if (pathname === '/' || pathname === '/store' || pathname === '/buy') {
    const url = request.nextUrl.clone();
    url.pathname = `/s/${subdomain}`;
    url.search = search;
    return NextResponse.rewrite(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
