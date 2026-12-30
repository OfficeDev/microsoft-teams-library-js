// Shared by auth_start.html and auth_end.html. Plain script so the pages can load it and Jest can require it.
// The pages only navigate to targets this file allows: http(s) on the page's own origin and, for the host
// callback only (hostRedirectUrl), the app links the native test hosts use.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.AuthRedirect = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const googleAuthUrl = 'https://accounts.google.com/o/oauth2/v2/auth';
  const googleClientId = '1073583513214-oplf5k63msf7at9rcj68vbrh265803vo.apps.googleusercontent.com';

  // Matched on everything before the query, which is free (authId, result). Compared as text because Chromium before 130
  // reports no host for custom schemes.
  const hostAppLinkAllowlist = [
    'msorange://teams.microsoft.com/l/auth-callback',
    'msteams://teams.microsoft.com/l/auth-callback',
    'msorange://testapp.com/auth_callback',
  ];

  function getAllowedRedirectUrl(target, pageUrl, options) {
    if (typeof target !== 'string' || target.trim() === '') {
      return null;
    }

    let url;
    let page;
    try {
      page = new URL(pageUrl);
      url = new URL(target, page);
    } catch (e) {
      return null;
    }

    if (url.username !== '' || url.password !== '') {
      return null;
    }

    const isSameOrigin = (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === page.origin;
    const isHostAppLink =
      !!(options && options.allowHostAppLinks) && hostAppLinkAllowlist.includes(url.href.split(/[?#]/)[0]);
    return isSameOrigin || isHostAppLink ? url.href : null;
  }

  function parsesTo(value, expectedUrl) {
    try {
      return new URL(value).href === expectedUrl;
    } catch (e) {
      return false;
    }
  }

  function parseState(value) {
    try {
      return JSON.parse(value) || {};
    } catch (e) {
      return {};
    }
  }

  function getAuthStartNavigation(pageUrl) {
    const params = new URL(pageUrl).searchParams;
    const mockOAuth = params.get('mockOAuth');
    const authId = params.get('authId');
    const method = params.get('oauthRedirectMethod');
    const redirectUri = params.get('redirect_uri');
    const hostName = params.get('hostName');
    const state = encodeURIComponent(
      JSON.stringify({ authId: `${authId}`, method: `${method}`, hostName: `${hostName}` }),
    );

    const target = getAllowedRedirectUrl(redirectUri || 'auth_end.html', pageUrl);
    if (!target) {
      return { error: 'Unable to start auth: redirect_uri is not an allowed redirect target' };
    }

    if (mockOAuth === 'true') {
      return { url: target + `?state=${state}&code=test_auth_code_1234` };
    }

    const queryObj = {
      state,
      client_id: googleClientId,
      response_type: 'code',
      access_type: 'offline',
      scope: 'email%20profile',
    };
    const query = Object.entries(queryObj)
      .map(([k, v]) => `&${k}=${v}`)
      .join('');
    // Google matches redirect_uri exactly, so one that means the checked URL on its own is sent as given, not normalized.
    const googleRedirectUri = parsesTo(redirectUri, target) ? redirectUri : target;
    return { url: `${googleAuthUrl}?redirect_uri=${encodeURIComponent(googleRedirectUri)}${query}` };
  }

  function getAuthEndNavigation(pageUrl, storedRedirectUrl) {
    const params = new URL(pageUrl).searchParams;
    const result = params.get('code');
    const { authId, method, hostName } = parseState(params.get('state'));
    const failure = { error: 'Unable to redirect back to the App' };

    if (method !== 'deeplink') {
      return failure;
    }
    if (storedRedirectUrl) {
      let target;
      try {
        if (storedRedirectUrl.includes('{result}')) {
          target = storedRedirectUrl.replace('{result}', () => encodeURIComponent(result));
        } else {
          const url = new URL(storedRedirectUrl);
          url.searchParams.append('result', result);
          target = url.toString();
        }
      } catch (e) {
        return failure;
      }
      const allowed = getAllowedRedirectUrl(target, pageUrl, { allowHostAppLinks: true });
      return allowed
        ? { url: allowed }
        : { error: 'Unable to redirect back to the App: hostRedirectUrl is not an allowed redirect target' };
    }
    if (hostName === 'Orange') {
      return {
        url: `msorange://testapp.com/auth_callback?authId=${encodeURIComponent(authId)}&result=${encodeURIComponent(result)}`,
      };
    }
    return failure;
  }

  return { getAllowedRedirectUrl, getAuthStartNavigation, getAuthEndNavigation };
});
