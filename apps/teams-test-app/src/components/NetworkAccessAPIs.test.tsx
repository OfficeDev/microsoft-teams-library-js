import { localNetworkAccess, loopbackNetworkAccess } from '@microsoft/teams-js';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';

import LocalNetworkAccessAPIs from './LocalNetworkAccessAPIs';
import LoopbackNetworkAccessAPIs from './LoopbackNetworkAccessAPIs';

jest.mock('@microsoft/teams-js', () => ({
  localNetworkAccess: {
    isSupported: jest.fn(),
    hasPermission: jest.fn(),
    requestPermission: jest.fn(),
  },
  loopbackNetworkAccess: {
    isSupported: jest.fn(),
    hasPermission: jest.fn(),
    requestPermission: jest.fn(),
  },
}));
jest.mock('../App', () => ({ noHostSdkMsg: 'Waiting for host response' }));
jest.mock('./utils/utils.css', () => ({}));

describe('network permission controls', () => {
  let container: HTMLDivElement;
  let root: Root;
  const fetchResource = jest.fn();
  const originalFetch = globalThis.fetch;

  beforeAll(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, fetch: fetchResource });
  });

  afterAll(() => {
    Object.assign(globalThis, { fetch: originalFetch });
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  });

  beforeEach(async () => {
    jest.resetAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <>
          <LocalNetworkAccessAPIs />
          <LoopbackNetworkAccessAPIs />
        </>,
      );
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function click(name: string): Promise<string | null | undefined> {
    const button = container.querySelector<HTMLInputElement>(`input[name="button_${name}"]`);
    expect(button).not.toBeNull();
    await act(async () => button?.click());
    return container.querySelector(`#text_${name}`)?.textContent;
  }

  it('does not request consent or fetch a resource on render', () => {
    expect(localNetworkAccess.isSupported).not.toHaveBeenCalled();
    expect(loopbackNetworkAccess.isSupported).not.toHaveBeenCalled();
    expect(localNetworkAccess.hasPermission).not.toHaveBeenCalled();
    expect(loopbackNetworkAccess.hasPermission).not.toHaveBeenCalled();
    expect(localNetworkAccess.requestPermission).not.toHaveBeenCalled();
    expect(loopbackNetworkAccess.requestPermission).not.toHaveBeenCalled();
    expect(fetchResource).not.toHaveBeenCalled();
    expect(container.textContent).toContain('does not prove browser permission or network reachability');
    expect(container.querySelector('#box_fetchLocalNetworkResource')).not.toBeNull();
    expect(container.querySelector('#box_fetchLoopbackNetworkResource')).toBeNull();
  });

  it.each([true, false])(
    'reports loopback host support as %s independently of local-network support',
    async (supported) => {
      jest.mocked(loopbackNetworkAccess.isSupported).mockReturnValue(supported);
      jest.mocked(localNetworkAccess.isSupported).mockReturnValue(!supported);

      expect(await click('checkLoopbackNetworkAccessCapability')).toBe(
        `Host ${supported ? 'supports' : 'does not support'} loopbackNetworkAccess`,
      );
      expect(localNetworkAccess.isSupported).not.toHaveBeenCalled();
    },
  );

  describe.each([
    {
      permission: 'LoopbackNetworkAccess',
      sdk: loopbackNetworkAccess,
      otherSdk: localNetworkAccess,
    },
    {
      permission: 'LocalNetworkAccess',
      sdk: localNetworkAccess,
      otherSdk: loopbackNetworkAccess,
    },
  ])('$permission host consent', ({ permission, sdk, otherSdk }) => {
    it.each([true, false])('checks only its own host consent and displays %s', async (granted) => {
      jest.mocked(sdk.hasPermission).mockResolvedValue(granted);
      jest.mocked(otherSdk.hasPermission).mockResolvedValue(!granted);

      expect(await click(`has${permission}Permission`)).toBe(JSON.stringify(granted));
      expect(sdk.hasPermission).toHaveBeenCalledTimes(1);
      expect(otherSdk.hasPermission).not.toHaveBeenCalled();
      expect(sdk.requestPermission).not.toHaveBeenCalled();
    });

    it.each([true, false])('requests only its own host consent and displays %s', async (granted) => {
      jest.mocked(sdk.requestPermission).mockResolvedValue(granted);
      jest.mocked(otherSdk.requestPermission).mockResolvedValue(!granted);

      expect(await click(`request${permission}Permission`)).toBe(JSON.stringify(granted));
      expect(sdk.requestPermission).toHaveBeenCalledTimes(1);
      expect(otherSdk.requestPermission).not.toHaveBeenCalled();
      expect(sdk.hasPermission).not.toHaveBeenCalled();
    });

    it.each(['hasPermission', 'requestPermission'] as const)(
      'shows unsupported-host errors from %s without falling back to the other grant',
      async (method) => {
        const error = { errorCode: 100, message: 'Not supported on platform' };
        jest.mocked(sdk[method]).mockImplementation(() => {
          throw error;
        });
        jest.mocked(otherSdk[method]).mockResolvedValue(true);
        const action = method === 'hasPermission' ? 'has' : 'request';

        expect(await click(`${action}${permission}Permission`)).toBe(`Error: ${JSON.stringify(error)}`);
        expect(otherSdk[method]).not.toHaveBeenCalled();
      },
    );
  });
});
