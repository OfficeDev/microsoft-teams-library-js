import { errorLibraryNotInitialized } from '../../src/internal/constants';
import { ApiName, ApiVersionNumber, getApiVersionTag } from '../../src/internal/telemetry';
import { localNetworkAccess, loopbackNetworkAccess } from '../../src/public';
import * as app from '../../src/public/app/app';
import { errorNotSupportedOnPlatform, FrameContexts } from '../../src/public/constants';
import { DevicePermission, ErrorCode } from '../../src/public/interfaces';
import { Runtime } from '../../src/public/runtime';
import { Utils } from '../utils';

describe('loopbackNetworkAccess', () => {
  const allowedContexts = [FrameContexts.content, FrameContexts.task];
  const unsupportedCapabilities: Runtime['supports'][] = [
    {},
    { permissions: {} },
    { permissions: { localNetworkAccess: {} } },
    { permissions: { clipboardRead: {} } },
  ];
  let utils: Utils;

  beforeEach(() => {
    utils = new Utils();
  });

  afterEach(() => {
    app._uninitialize();
  });

  describe('isSupported', () => {
    it('should not allow calls before initialization', () => {
      expect(() => loopbackNetworkAccess.isSupported()).toThrowError(new Error(errorLibraryNotInitialized));
    });

    it('should return false for the default legacy runtime', async () => {
      await utils.initializeWithContext(FrameContexts.content);

      expect(loopbackNetworkAccess.isSupported()).toBe(false);
    });

    it.each(unsupportedCapabilities)('should return false without explicit loopback support: %j', async (supports) => {
      await utils.initializeWithContext(FrameContexts.content);
      utils.setRuntimeConfig({ apiVersion: 4, supports });

      expect(loopbackNetworkAccess.isSupported()).toBe(false);
    });

    it('should support loopback without enabling local network permission', async () => {
      await utils.initializeWithContext(FrameContexts.content);
      utils.setRuntimeConfig({
        apiVersion: 4,
        supports: { permissions: { loopbackNetworkAccess: {} } },
      });

      expect(loopbackNetworkAccess.isSupported()).toBe(true);
      expect(localNetworkAccess.isSupported()).toBe(false);
    });
  });

  describe.each([
    {
      apiName: 'hasPermission',
      actionName: 'permissions.has',
      telemetryName: ApiName.LoopbackNetworkAccess_HasPermission,
      call: () => loopbackNetworkAccess.hasPermission(),
    },
    {
      apiName: 'requestPermission',
      actionName: 'permissions.request',
      telemetryName: ApiName.LoopbackNetworkAccess_RequestPermission,
      call: () => loopbackNetworkAccess.requestPermission(),
    },
  ])('$apiName', ({ actionName, telemetryName, call }) => {
    it('should not allow calls before initialization', () => {
      expect(call).toThrowError(new Error(errorLibraryNotInitialized));
    });

    describe.each(allowedContexts)('in context %s', (context) => {
      it.each(unsupportedCapabilities)('should fail closed without loopback support: %j', async (supports) => {
        await utils.initializeWithContext(context);
        utils.setRuntimeConfig({ apiVersion: 4, supports });

        expect.assertions(2);
        try {
          call();
        } catch (error) {
          expect(error).toEqual(errorNotSupportedOnPlatform);
        }
        expect(utils.findMessageByFunc(actionName)).toBeNull();
      });

      it.each([true, false])('should send the exact loopback wire value and resolve to %s', async (result) => {
        await utils.initializeWithContext(context);
        utils.setRuntimeConfig({
          apiVersion: 4,
          supports: { permissions: { localNetworkAccess: {}, loopbackNetworkAccess: {} } },
        });

        const promise = call();
        const message = utils.findMessageByFunc(actionName);

        expect(message).not.toBeNull();
        expect(message!.args).toEqual(['loopbackNetworkAccess']);
        expect(message!.args).toEqual([DevicePermission.LoopbackNetworkAccess]);
        expect(message!.apiVersionTag).toBe(getApiVersionTag(ApiVersionNumber.V_2, telemetryName));

        await utils.respondToMessage(message!, undefined, result);
        await expect(promise).resolves.toBe(result);
      });

      it('should reject when the host returns an error', async () => {
        await utils.initializeWithContext(context);
        utils.setRuntimeConfig({
          apiVersion: 4,
          supports: { permissions: { loopbackNetworkAccess: {} } },
        });
        const hostError = { errorCode: ErrorCode.INTERNAL_ERROR };

        const promise = call();
        const message = utils.findMessageByFunc(actionName);

        expect(message).not.toBeNull();
        await utils.respondToMessage(message!, hostError);
        await expect(promise).rejects.toEqual(hostError);
      });
    });

    Object.values(FrameContexts).forEach((context) => {
      if (!allowedContexts.includes(context)) {
        it(`should not allow calls from context ${context}`, async () => {
          await utils.initializeWithContext(context);
          utils.setRuntimeConfig({
            apiVersion: 4,
            supports: { permissions: { loopbackNetworkAccess: {} } },
          });

          expect(call).toThrowError(
            `This call is only allowed in following contexts: ${JSON.stringify(
              allowedContexts,
            )}. Current context: ${JSON.stringify(context)}.`,
          );
          expect(utils.findMessageByFunc(actionName)).toBeNull();
        });
      }
    });

    it('should not reuse an existing local network grant', async () => {
      await utils.initializeWithContext(FrameContexts.content);
      utils.setRuntimeConfig({
        apiVersion: 4,
        supports: { permissions: { localNetworkAccess: {}, loopbackNetworkAccess: {} } },
      });
      const localPromise = localNetworkAccess.hasPermission();
      const localMessage = utils.findMessageByFunc('permissions.has');
      expect(localMessage!.args).toEqual(['localNetworkAccess']);
      await utils.respondToMessage(localMessage!, undefined, true);
      await expect(localPromise).resolves.toBe(true);
      utils.messages = [];

      const promise = call();
      const message = utils.findMessageByFunc(actionName);
      expect(message!.args).toEqual(['loopbackNetworkAccess']);
      await utils.respondToMessage(message!, undefined, false);
      await expect(promise).resolves.toBe(false);
    });
  });
});
