// eslint-disable-next-line @typescript-eslint/no-var-requires
const AuthRedirect = require('../src/public/authRedirect.js');

const pageOrigin = 'https://localhost:4000';
const startPage = `${pageOrigin}/auth_start.html`;
const endPage = `${pageOrigin}/auth_end.html`;

const startUrl = (query: Record<string, string>): string => `${startPage}?${new URLSearchParams(query).toString()}`;

const endUrl = (code: string, method: string, hostName = 'Orange'): string =>
  `${endPage}?${new URLSearchParams({
    code,
    state: JSON.stringify({ authId: 'a1', method, hostName }),
  }).toString()}`;

const refusedTargets: Array<[string, string]> = [
  ['an external https URL', 'https://example.com/auth_end.html'],
  ['an external http URL', 'https://example.com/'],
  ['a protocol-relative URL', '//example.com/auth_end.html'],
  ['a backslash host', 'https:\\\\example.com\\auth_end.html'],
  ['a lookalike host', 'https://localhost:4000.example.com/auth_end.html'],
  ['a userinfo host', 'https://localhost:4000@example.com/auth_end.html'],
  ['another port', 'https://localhost:4001/auth_end.html'],
  ['another scheme on the same host', 'http://localhost:4000/auth_end.html'],
  ['same-origin credentials', 'https://user:pass@localhost:4000/auth_end.html'],
  ['a javascript: URL', 'javascript:alert(1)'],
  ['a mixed-case javascript: URL', 'JaVaScRiPt:alert(1)'],
  ['a data: URL', 'data:text/html,<script>alert(1)</script>'],
  ['a vbscript: URL', 'vbscript:msgbox(1)'],
  ['a blob: URL', 'blob:https://localhost:4000/1234'],
  ['a file: URL', 'file:///etc/passwd'],
  ['an unlisted custom scheme', 'msteams://testapp.com/auth_callback'],
  ['an unlisted host on an app link scheme', 'msorange://example.com/auth_callback'],
  ['an app link host with a lookalike suffix', 'msteams://teams.microsoft.com.example.com/l/auth-callback'],
  ['an app link host on an unlisted path', 'msorange://teams.microsoft.com/l/other'],
  ['an app link with a longer path', 'msteams://teams.microsoft.com/l/auth-callback/x'],
  ['an unlisted app scheme', 'intent://teams.microsoft.com/l/auth-callback'],
];

const hostAppLinks: Array<[string, string]> = [
  ['the Android and macOS Orange app link', 'msorange://teams.microsoft.com/l/auth-callback'],
  ['the iOS Teams app link', 'msteams://teams.microsoft.com/l/auth-callback'],
  ['the Orange test app link', 'msorange://testapp.com/auth_callback'],
];

describe('AuthRedirect.getAllowedRedirectUrl', () => {
  it.each([
    ['a same-origin absolute URL', `${pageOrigin}/auth_end.html`, `${pageOrigin}/auth_end.html`],
    ['a same-origin URL with a query', `${pageOrigin}/cb?x=1`, `${pageOrigin}/cb?x=1`],
    ['a relative path', 'auth_end.html', `${pageOrigin}/auth_end.html`],
  ])('allows %s', (_name, target, expected) => {
    expect(AuthRedirect.getAllowedRedirectUrl(target, startPage)).toBe(expected);
  });

  it.each(hostAppLinks)('allows %s only when host app links are enabled', (_name, target) => {
    const withQuery = `${target}?authId=a1&result=x`;
    expect(AuthRedirect.getAllowedRedirectUrl(withQuery, startPage, { allowHostAppLinks: true })).toBe(withQuery);
    expect(AuthRedirect.getAllowedRedirectUrl(withQuery, startPage)).toBeNull();
  });

  it.each([...refusedTargets, ['an empty value', ''], ['a missing value', null as unknown as string]])(
    'refuses %s',
    (_name, target) => {
      expect(AuthRedirect.getAllowedRedirectUrl(target, startPage)).toBeNull();
      expect(AuthRedirect.getAllowedRedirectUrl(target, startPage, { allowHostAppLinks: true })).toBeNull();
    },
  );
});

// Chromium before 130 (still found in older Android WebViews) parses custom schemes as opaque paths: no host, and the
// host stays in the pathname.
describe('AuthRedirect host app links on a browser without custom-scheme hosts', () => {
  const RealURL = global.URL;
  const isWebUrl = (url: URL): boolean => /^https?:$/.test(url.protocol);

  class OpaquePathURL extends RealURL {
    public get host(): string {
      return isWebUrl(this) ? super.host : '';
    }
    public get pathname(): string {
      return isWebUrl(this) ? super.pathname : `//${super.host}${super.pathname}`;
    }
  }

  beforeEach(() => {
    global.URL = OpaquePathURL as unknown as typeof URL;
  });
  afterEach(() => {
    global.URL = RealURL;
  });

  it.each(hostAppLinks)('still redirects to %s', (_name, appLink) => {
    const nav = AuthRedirect.getAuthEndNavigation(endUrl('code123', 'deeplink'), appLink);
    expect(nav).toEqual({ url: `${appLink}?result=code123` });
  });

  it('still refuses an unlisted app link', () => {
    const nav = AuthRedirect.getAuthEndNavigation(
      endUrl('code123', 'deeplink'),
      'msteams://example.com/l/auth-callback',
    );
    expect(nav.url).toBeUndefined();
  });
});

describe('AuthRedirect.getAuthStartNavigation', () => {
  it('sends a mock flow to the sibling auth_end.html when no redirect_uri is given', () => {
    const nav = AuthRedirect.getAuthStartNavigation(
      startUrl({ mockOAuth: 'true', authId: 'a1', oauthRedirectMethod: 'deeplink' }),
    );
    expect(nav.error).toBeUndefined();
    expect(nav.url.startsWith(`${endPage}?state=`)).toBe(true);
    expect(nav.url.endsWith('&code=test_auth_code_1234')).toBe(true);
  });

  it('finds the sibling auth_end.html even when the query string contains slashes', () => {
    const nav = AuthRedirect.getAuthStartNavigation(
      startUrl({ mockOAuth: 'true', hostRedirectUrl: 'msorange://testapp.com/auth_callback' }),
    );
    expect(nav.url.startsWith(`${endPage}?state=`)).toBe(true);
  });

  it('honors a same-origin redirect_uri in a mock flow', () => {
    const nav = AuthRedirect.getAuthStartNavigation(
      startUrl({ mockOAuth: 'true', redirect_uri: `${pageOrigin}/custom_end.html` }),
    );
    expect(nav.url.startsWith(`${pageOrigin}/custom_end.html?state=`)).toBe(true);
  });

  it('keeps sending the real flow to the identity provider with the redirect_uri', () => {
    const url = new URL(AuthRedirect.getAuthStartNavigation(startUrl({ redirect_uri: endPage })).url);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.getAll('redirect_uri')).toEqual([endPage]);
    expect(url.searchParams.get('scope')).toBe('email profile');
  });

  it.each([
    ['a mixed-case host', 'https://LOCALHOST:4000/auth_end.html', startPage],
    ['an explicit default port', 'https://contoso.com:443/auth_end.html', 'https://contoso.com/auth_start.html'],
  ])('sends the identity provider the exact redirect_uri it was given for %s', (_name, redirectUri, page) => {
    const nav = AuthRedirect.getAuthStartNavigation(`${page}?${new URLSearchParams({ redirect_uri: redirectUri })}`);
    expect(new URL(nav.url).searchParams.getAll('redirect_uri')).toEqual([redirectUri]);
  });

  it.each(['https:example.com/cb', 'https:/example.com/cb', 'https:\\example.com\\cb'])(
    'sends the identity provider the checked URL, not %s, when the two could name different hosts',
    (redirectUri) => {
      const nav = AuthRedirect.getAuthStartNavigation(startUrl({ redirect_uri: redirectUri }));
      const sent = nav.url && new URL(nav.url).searchParams.get('redirect_uri');
      expect(sent === undefined || new URL(sent).origin === pageOrigin).toBe(true);
    },
  );

  it('keeps redirect_uri and authId values from adding parameters to the identity provider request', () => {
    const redirectUri = `${pageOrigin}/x&redirect_uri=https://example.com/cb&client_id=other`;
    const nav = AuthRedirect.getAuthStartNavigation(
      startUrl({ redirect_uri: redirectUri, authId: 'a&client_id=other' }),
    );
    const params = new URL(nav.url).searchParams;
    expect(params.getAll('redirect_uri')).toEqual([redirectUri]);
    expect(params.getAll('client_id')).toHaveLength(1);
    expect(params.get('client_id')).not.toBe('other');
  });

  it('round-trips an authId with reserved characters through the mock flow', () => {
    const authId = 'a"b&code=other#c';
    const start = AuthRedirect.getAuthStartNavigation(
      startUrl({ mockOAuth: 'true', authId, oauthRedirectMethod: 'deeplink', hostName: 'Orange' }),
    );
    expect(new URL(start.url).searchParams.getAll('code')).toEqual(['test_auth_code_1234']);
    const end = AuthRedirect.getAuthEndNavigation(start.url, null);
    expect(end.url).toBe(
      `msorange://testapp.com/auth_callback?authId=${encodeURIComponent(authId)}&result=test_auth_code_1234`,
    );
  });

  it.each([...refusedTargets, ...hostAppLinks])('does not navigate in a mock flow for %s', (_name, target) => {
    const nav = AuthRedirect.getAuthStartNavigation(startUrl({ mockOAuth: 'true', redirect_uri: target }));
    expect(nav.url).toBeUndefined();
    expect(typeof nav.error).toBe('string');
  });

  it.each([...refusedTargets, ...hostAppLinks])('does not navigate in the real flow for %s', (_name, target) => {
    const nav = AuthRedirect.getAuthStartNavigation(startUrl({ redirect_uri: target }));
    expect(nav.url).toBeUndefined();
    expect(typeof nav.error).toBe('string');
  });
});

describe('AuthRedirect.getAuthEndNavigation', () => {
  it.each(hostAppLinks)('redirects to %s, substituting {result}', (_name, appLink) => {
    const nav = AuthRedirect.getAuthEndNavigation(
      endUrl('code123', 'deeplink'),
      `${appLink}?authId=a1&result={result}`,
    );
    expect(nav).toEqual({ url: `${appLink}?authId=a1&result=code123` });
  });

  it.each(hostAppLinks)('redirects to %s, appending result when there is no placeholder', (_name, appLink) => {
    const nav = AuthRedirect.getAuthEndNavigation(endUrl('code123', 'deeplink'), appLink);
    expect(nav).toEqual({ url: `${appLink}?result=code123` });
  });

  it('appends result to an allowed same-origin stored URL without a placeholder', () => {
    const nav = AuthRedirect.getAuthEndNavigation(endUrl('code123', 'deeplink'), `${pageOrigin}/done?x=1`);
    expect(nav).toEqual({ url: `${pageOrigin}/done?x=1&result=code123` });
  });

  it('keeps the built-in Orange callback when nothing is stored', () => {
    const nav = AuthRedirect.getAuthEndNavigation(endUrl('code123', 'deeplink', 'Orange'), null);
    expect(nav).toEqual({ url: 'msorange://testapp.com/auth_callback?authId=a1&result=code123' });
  });

  it('encodes the code in the built-in Orange callback', () => {
    const nav = AuthRedirect.getAuthEndNavigation(endUrl('4/a&authId=other#x', 'deeplink', 'Orange'), null);
    expect(nav).toEqual({ url: 'msorange://testapp.com/auth_callback?authId=a1&result=4%2Fa%26authId%3Dother%23x' });
  });

  it.each([
    ['missing', '?code=code123'],
    ['empty', '?code=code123&state='],
    ['not JSON', '?code=code123&state=abc'],
    ['null', '?code=code123&state=null'],
  ])('reports an error when state is %s', (_name, query) => {
    const nav = AuthRedirect.getAuthEndNavigation(`${endPage}${query}`, `${pageOrigin}/done`);
    expect(nav).toEqual({ error: 'Unable to redirect back to the App' });
  });

  it('does not redirect when the method is not deeplink', () => {
    const nav = AuthRedirect.getAuthEndNavigation(endUrl('code123', 'other'), `${pageOrigin}/done`);
    expect(nav.url).toBeUndefined();
    expect(nav.error).toBe('Unable to redirect back to the App');
  });

  it.each(refusedTargets)('does not navigate to a stored %s', (_name, target) => {
    const nav = AuthRedirect.getAuthEndNavigation(endUrl('code123', 'deeplink'), target);
    expect(nav.url).toBeUndefined();
    expect(typeof nav.error).toBe('string');
  });

  it.each([
    ['an external URL', 'https://example.com/steal'],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a data: URL', 'data:text/html,hi'],
  ])('keeps the code value from turning a {result}-only stored URL into %s', (_name, code) => {
    const nav = AuthRedirect.getAuthEndNavigation(endUrl(code, 'deeplink'), '{result}');
    expect(nav.url === undefined || new URL(nav.url).origin === pageOrigin).toBe(true);
  });
});
