import { errorLibraryNotInitialized } from '../../src/internal/constants';
import { GlobalVars } from '../../src/internal/globalVars';
import { DOMMessageEvent } from '../../src/internal/interfaces';
import { ensureInitialized } from '../../src/internal/internalAPIs';
import * as internalUtils from '../../src/internal/utils';
import { AppId, dialog, menus, pages } from '../../src/public';
import * as app from '../../src/public/app/app';
import {
  ChannelType,
  FrameContexts,
  HostClientType,
  HostName,
  RenderingSurfaces,
  TeamType,
  UserTeamRole,
} from '../../src/public/constants';
import {
  ActionObjectType,
  Context,
  FileOpenPreference,
  LoadContext,
  M365ContentAction,
  SecondaryM365ContentIdName,
} from '../../src/public/interfaces';
import {
  _minRuntimeConfigToUninitialize,
  applyRuntimeConfig,
  generateVersionBasedTeamsRuntimeConfig,
  latestRuntimeApiVersion,
  mapTeamsVersionToSupportedCapabilities,
  runtime,
  versionAndPlatformAgnosticTeamsRuntimeConfig,
} from '../../src/public/runtime';
import { UUID } from '../../src/public/uuidObject';
import { version } from '../../src/public/version';
import { mockBrandColorPalettes } from '../brandColorPalettes';
import { Utils } from '../utils';

/* eslint-disable */
/* As part of enabling eslint on test files, we need to disable eslint checking on the specific files with
   large numbers of errors. Then, over time, we can fix the errors and reenable eslint on a per file basis. */

/**
 * Type guard to determine if an action item is of M365Content Type
 */
function isM365ContentType(actionItem: unknown): actionItem is M365ContentAction {
  // eslint-disable-next-line no-prototype-builtins
  return actionItem && Object.prototype.hasOwnProperty.call(actionItem, 'secondaryId');
}

/**
 * Builds a minimal valid Context to use as the payload of a contextChange event.
 */
function createChangedContext(frameContext: FrameContexts): app.Context {
  return {
    app: {
      locale: 'someChangedLocale',
      theme: 'someChangedTheme',
      sessionId: 'changedAppSessionId',
      host: {
        name: HostName.orange,
        clientType: HostClientType.web,
        sessionId: 'changedHostSessionId',
      },
      appId: new AppId('mock.m365testapp.test'),
    },
    page: {
      id: 'someChangedEntityId',
      frameContext,
    },
    dialogParameters: {},
  };
}

describe('Testing app capability', () => {
  const mockErrorMessage = 'Something went wrong...';
  /** Mirrors the (non-exported) initializationTimeoutInMs constant in src/internal/appHelpers.ts */
  const initializationTimeoutInMs = 60000;
  const loadContext: LoadContext = {
    entityId: 'testEntityId',
    contentUrl: 'https://localhost:4000',
  };
  describe('Framed - Testing app capability', () => {
    // Use to send a mock message from the app.
    let utils: Utils;

    beforeEach(() => {
      utils = new Utils();
      utils.processMessage = null;
      utils.messages = [];
      utils.childMessages = [];
      utils.childWindow.closed = false;
      utils.mockWindow.parent = utils.parentWindow;
      utils.setRespondWithTimestamp(false);

      // Set a mock window for testing
      app._initialize(utils.mockWindow);
    });

    afterEach(() => {
      // Reset the object since it's a singleton
      if (app._uninitialize) {
        utils.setRuntimeConfig(_minRuntimeConfigToUninitialize);
        app._uninitialize();
      }
    });

    describe('Testing app.isInitialized function', () => {
      it('app.isInitialized should return false when not initialized', () => {
        expect(app.isInitialized()).toBe(false);
      });

      it('app.isInitialized should return false after initialized but before initialization completed, and true once initialization completes', async () => {
        expect.assertions(2);

        const initPromise = app.initialize();
        expect(app.isInitialized()).toBe(false);

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(initMessage, 'content');

        await initPromise;

        expect(app.isInitialized()).toBe(true);
      });
    });

    describe('Testing app.getFrameContext function', () => {
      Object.values(FrameContexts).forEach((context) => {
        it(`app.getFrameContext should return ${context} context`, async () => {
          await utils.initializeWithContext(context);
          expect(app.getFrameContext()).toBe(context);
        });
      });
    });

    describe('Testing app.getImmediateParentOrigin function', () => {
      it('returns null when app is not running in an iframe', () => {
        const mockWindow = utils.mockWindow as any;
        mockWindow.parent = mockWindow;

        const result = app.getImmediateParentOrigin();

        expect(result).toBeNull();
      });

      it('returns immediate parent origin from location.ancestorOrigins when available', () => {
        const mockWindow = utils.mockWindow as any;
        mockWindow.parent = utils.parentWindow;
        mockWindow.location.ancestorOrigins = {
          length: 2,
          item: (index: number) =>
            index === 0
              ? 'https://widget-renderer.usercontent.microsoft'
              : index === 1
                ? 'https://ignored-ancestor.example.com'
                : null,
        };

        const result = app.getImmediateParentOrigin();

        expect(result).toBe('https://widget-renderer.usercontent.microsoft');
      });

      it('returns origin derived from document.referrer when ancestorOrigins is unavailable', () => {
        const mockWindow = utils.mockWindow as any;
        mockWindow.parent = utils.parentWindow;
        mockWindow.location.ancestorOrigins = undefined;
        mockWindow.document = {
          referrer: 'https://widget-renderer.usercontent.microsoft/embed/page?foo=bar',
        };

        const result = app.getImmediateParentOrigin();

        expect(result).toBe('https://widget-renderer.usercontent.microsoft');
      });

      it('returns null when referrer origin matches app origin', () => {
        const mockWindow = utils.mockWindow as any;
        mockWindow.parent = utils.parentWindow;
        mockWindow.location.origin = 'https://my-app.example.com';
        mockWindow.location.ancestorOrigins = undefined;
        mockWindow.document = {
          referrer: 'https://my-app.example.com/redirected/inside/iframe',
        };

        const result = app.getImmediateParentOrigin();

        expect(result).toBeNull();
      });

      it('returns null when ancestorOrigins is unavailable and document.referrer is invalid', () => {
        const mockWindow = utils.mockWindow as any;
        mockWindow.parent = utils.parentWindow;
        mockWindow.location.ancestorOrigins = undefined;
        mockWindow.document = {
          referrer: 'not-a-valid-url',
        };

        const result = app.getImmediateParentOrigin();

        expect(result).toBeNull();
      });
    });

    describe('Testing app.initialize function', () => {
      it('app.initialize message contains all necessary data', () => {
        app.initialize();

        expect(utils.processMessage).toBeDefined();
        expect(utils.messages.length).toBe(1);

        const initMessage = utils.findMessageByFunc('initialize');
        expect(initMessage).not.toBeNull();
        expect(initMessage.id).toBe(0);
        expect(initMessage.func).toBe('initialize');
        expect(initMessage.args.length).toEqual(3);
        expect(initMessage.args[0]).toEqual(version);
        expect(initMessage.args[1]).toEqual(latestRuntimeApiVersion);
        expect(initMessage.timestamp).not.toBeNull();
      });

      it('app.initialize should allow multiple initialize calls', () => {
        for (let i = 0; i < 2; i++) {
          app.initialize();
        }

        // Still only one message actually sent, the extra calls just no-op'ed
        expect(utils.processMessage).toBeDefined();
        expect(utils.messages.length).toBe(1);
      });

      it('app.initialize should invoke all callbacks once initialization completes', async () => {
        let firstCallbackInvoked = false;
        app.initialize().then(() => {
          firstCallbackInvoked = true;
        });

        let secondCallbackInvoked = false;
        const initPromise = app.initialize().then(() => {
          secondCallbackInvoked = true;
        });

        expect(utils.processMessage).toBeDefined();
        expect(utils.messages.length).toBe(1);

        expect(firstCallbackInvoked).toBe(false);
        expect(secondCallbackInvoked).toBe(false);

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(initMessage, 'content');
        await initPromise;

        expect(firstCallbackInvoked).toBe(true);
        expect(secondCallbackInvoked).toBe(true);
      });

      it('app.initialize should invoke callback immediately if initialization has already completed', async () => {
        const initPromise = app.initialize();

        expect(utils.processMessage).toBeDefined();
        expect(utils.messages.length).toBe(1);

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(initMessage, 'content');
        await initPromise;

        let callbackInvoked = false;
        await app.initialize().then(() => {
          callbackInvoked = true;
        });

        expect(callbackInvoked).toBe(true);
      });

      it('app.initialize should use version and platform-specific Teams runtime config if no runtime config is given', async () => {
        const initPromise = app.initialize();

        const initMessage = utils.findMessageByFunc('initialize');
        const highestSupportedVersion: string = '1.6.0';
        await utils.respondToMessage(initMessage, FrameContexts.content, HostClientType.web, highestSupportedVersion);
        await initPromise;
        expect(runtime).toEqual(
          generateVersionBasedTeamsRuntimeConfig(
            highestSupportedVersion,
            versionAndPlatformAgnosticTeamsRuntimeConfig,
            mapTeamsVersionToSupportedCapabilities,
          ),
        );
      });

      it('app.initialize should use version and platform-specific Teams runtime config if an empty runtime config is given', async () => {
        const initPromise = app.initialize();

        const initMessage = utils.findMessageByFunc('initialize');
        const highestSupportedVersion: string = '1.6.0';
        await utils.respondToMessage(
          initMessage,
          FrameContexts.content,
          HostClientType.web,
          '',
          highestSupportedVersion,
        );
        await initPromise;

        expect(runtime).toEqual(
          generateVersionBasedTeamsRuntimeConfig(
            highestSupportedVersion,
            versionAndPlatformAgnosticTeamsRuntimeConfig,
            mapTeamsVersionToSupportedCapabilities,
          ),
        );
      });

      it('app.initialize should use teams runtime config if a JSON parsing error is thrown by a given runtime config', async () => {
        const initPromise = app.initialize();

        const initMessage = utils.findMessageByFunc('initialize');
        const highestSupportedVersion: string = '1.6.0';
        await utils.respondToMessage(
          initMessage,
          FrameContexts.content,
          HostClientType.web,
          'nonJSONStr',
          highestSupportedVersion,
        );
        await initPromise;

        expect(runtime).toEqual(
          generateVersionBasedTeamsRuntimeConfig(
            highestSupportedVersion,
            versionAndPlatformAgnosticTeamsRuntimeConfig,
            mapTeamsVersionToSupportedCapabilities,
          ),
        );
      });

      it('app.initialize should throw an error if the given runtime config causes a non parsing related error', async () => {
        const promise = app.initialize();

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(initMessage, FrameContexts.content, HostClientType.web, null);

        await expect(promise).rejects.toThrowError('Received runtime config is invalid');
      });

      it('app.initialize should not use the teams config as a default if another proper config is given', async () => {
        const initPromise = app.initialize();

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(
          initMessage,
          FrameContexts.content,
          HostClientType.web,
          '{"apiVersion":1, "supports":{"mail":{}}}',
        );
        await initPromise;

        expect(runtime).not.toEqual(versionAndPlatformAgnosticTeamsRuntimeConfig);
        expect(runtime).toEqual({ apiVersion: latestRuntimeApiVersion, supports: { mail: {} } });
      });

      it('app.initialize should assign clientSupportedSDKVersion correctly when a proper runtime config is given', async () => {
        const initPromise = app.initialize();

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(
          initMessage,
          FrameContexts.content,
          HostClientType.web,
          '{"apiVersion":1, "supports":{"mail":{}}}',
          '1.0.0',
        );
        await initPromise;

        expect(runtime).toEqual({ apiVersion: latestRuntimeApiVersion, supports: { mail: {} } });
        expect(GlobalVars.clientSupportedSDKVersion).toBe('1.0.0');
      });

      it('app.initialize should initialize with clientSupportedSDKVersion and runtimeConfig arguments flipped', async () => {
        const initPromise = app.initialize();

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(
          initMessage,
          FrameContexts.content,
          HostClientType.web,
          '1.0.0',
          '{"apiVersion":1, "supports":{"mail":{}}}',
        );
        await initPromise;

        expect(runtime).toEqual({ apiVersion: latestRuntimeApiVersion, supports: { mail: {} } });
        expect(GlobalVars.clientSupportedSDKVersion).toBe('1.0.0');
      });

      it('app.initialize should initialize with teams config when an invalid runtimeConfig is given, with arguments flipped', async () => {
        const initPromise = app.initialize();

        const initMessage = utils.findMessageByFunc('initialize');
        const highestSupportedVersion: string = '1.6.0';
        await utils.respondToMessage(
          initMessage,
          FrameContexts.content,
          HostClientType.web,
          highestSupportedVersion,
          'nonJSONStr',
        );
        await initPromise;

        expect(runtime).toEqual(
          generateVersionBasedTeamsRuntimeConfig(
            highestSupportedVersion,
            versionAndPlatformAgnosticTeamsRuntimeConfig,
            mapTeamsVersionToSupportedCapabilities,
          ),
        );
      });

      it('app.initialize should throw an error when "null" runtimeConfig is given, with arguments flipped', async () => {
        const initPromise = app.initialize();

        const initMessage = utils.findMessageByFunc('initialize');
        expect(initMessage).not.toBeNull();

        await utils.respondToMessage(initMessage, FrameContexts.content, HostClientType.web, '1.6.0', 'null');

        await expect(initPromise).rejects.toThrowError(
          'givenRuntimeConfig string was successfully parsed. However, it parsed to value of null',
        );
      });

      Object.values(HostClientType).forEach((hostClientType) => {
        it(`app.initialize should assign hostClientType correctly when ${hostClientType} is given`, async () => {
          const initPromise = app.initialize();

          const initMessage = utils.findMessageByFunc('initialize');
          await utils.respondToMessage(initMessage, FrameContexts.content, hostClientType, '', '1.6.0');
          await initPromise;

          expect(GlobalVars.hostClientType).toBe(hostClientType);
        });
      });

      it('app.initialize should call menus.initialize', async () => {
        const spy = jest.spyOn(menus, 'initialize');

        const initPromise = app.initialize();
        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(initMessage, FrameContexts.content);
        await initPromise;

        expect(spy).toHaveBeenCalled();
      });

      it('app.initialize should call pages.config.initialize', async () => {
        const spy = jest.spyOn(pages.config, 'initialize');

        const initPromise = app.initialize();
        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(initMessage, FrameContexts.content);
        await initPromise;

        expect(spy).toHaveBeenCalled();
      });

      it('app.initialize should call dialog.initialize', async () => {
        const spy = jest.spyOn(dialog, 'initialize');

        const initPromise = app.initialize();
        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(initMessage, FrameContexts.content);
        await initPromise;

        expect(spy).toHaveBeenCalled();
      });

      it('app.initialize should assign additionalValidOrigins when supplied', async () => {
        const validOrigin = 'https://www.mydomain.com';
        const initPromise = app.initialize([validOrigin]);

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(initMessage!!, FrameContexts.content);
        await initPromise;

        expect(GlobalVars.additionalValidOrigins.length).toBe(1);
        expect(GlobalVars.additionalValidOrigins[0]).toBe(validOrigin);
      });

      it('app.initialize should not assign additionalValidOrigins when scheme is not supplied', async () => {
        const validOrigin = 'uri@test.com';
        const initPromise = app.initialize([validOrigin]);

        const initMessage = utils.findMessageByFunc('initialize');
        utils.respondToMessage(initMessage!!, FrameContexts.content);
        await initPromise;

        expect(GlobalVars.additionalValidOrigins.length).toBe(0);
      });

      it('app.initialize should assign additionalValidOrigins with custom origin when supplied', async () => {
        const validOrigin = 'mycustomprotocol://';
        const initPromise = app.initialize([validOrigin]);

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(initMessage!!, FrameContexts.content);
        await initPromise;

        expect(GlobalVars.additionalValidOrigins.length).toBe(1);
        expect(GlobalVars.additionalValidOrigins[0]).toBe(validOrigin);
      });

      it('app.initialize should assign additionalValidOrigins only store URLs with valid schema', async () => {
        const validOrigins = ['protocol-untrusted://', 'postgresql+test://', '+bad-protocol://', '__non-existing'];
        const initPromise = app.initialize(validOrigins);

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(initMessage!!, FrameContexts.content);
        await initPromise;

        expect(GlobalVars.additionalValidOrigins.length).toBe(2);
        expect(GlobalVars.additionalValidOrigins).toEqual(
          expect.arrayContaining(['protocol-untrusted://', 'postgresql+test://']),
        );
      });

      it('app.initialize should not assign additionalValidOrigins protocols with _', async () => {
        const validOrigins = ['_protocol://url.com', 'protocol_test://bad.url.com'];
        const initPromise = app.initialize(validOrigins);

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(initMessage!!, FrameContexts.content);
        await initPromise;

        expect(GlobalVars.additionalValidOrigins.length).toBe(0);
      });

      it('app.initialize should allow response from custom protocols when needed', async () => {
        const validOrigin = 'customprotocol://';
        utils.validOrigin = validOrigin;
        const initPromise = app.initialize([validOrigin]);
        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(initMessage!!, FrameContexts.content);
        expect(initPromise).resolves.toBeFalsy();
      });

      describe('Testing app.initialize in a server-side rendering environment', () => {
        afterEach(() => {
          jest.restoreAllMocks();
        });

        it('app.initialize should resolve without initializing anything when there is no window object', async () => {
          const inServerSideRenderingEnvironmentSpy = jest
            .spyOn(internalUtils, 'inServerSideRenderingEnvironment')
            .mockReturnValue(true);

          await expect(app.initialize()).resolves.toBeUndefined();

          expect(inServerSideRenderingEnvironmentSpy).toHaveBeenCalled();
          expect(utils.messages.length).toBe(0);
          expect(app.isInitialized()).toBe(false);
          expect(GlobalVars.initializeCalled).toBe(false);
          expect(GlobalVars.initializePromise).toBeUndefined();
        });
      });

      describe('Testing app.initialize timeout behavior', () => {
        beforeEach(() => {
          jest.useFakeTimers();
        });

        afterEach(() => {
          jest.useRealTimers();
        });

        it('app.initialize should reject if the host never responds within the initialization timeout', async () => {
          const initPromise = app.initialize();

          // The host is intentionally never responded to, so only the timeout can settle the promise.
          expect(utils.findMessageByFunc('initialize')).not.toBeNull();

          jest.advanceTimersByTime(initializationTimeoutInMs);

          await expect(initPromise).rejects.toThrowError(new Error('SDK initialization timed out.'));
        });

        it('app.initialize should not reject with a timeout if the host responds before the timeout elapses', async () => {
          const initPromise = app.initialize();

          const initMessage = utils.findMessageByFunc('initialize');
          await utils.respondToMessage(initMessage!!, FrameContexts.content);
          await expect(initPromise).resolves.toBeUndefined();

          jest.advanceTimersByTime(initializationTimeoutInMs);

          await expect(initPromise).resolves.toBeUndefined();
        });
      });
    });

    describe('Testing app.getContext function', () => {
      it('app.getContext should not allow calls before initialization', async () => {
        await expect(app.getContext()).rejects.toThrowError(new Error(errorLibraryNotInitialized));
      });

      it('app.getContext should allow calls after initialization called, but before it finished', async () => {
        expect.assertions(3);

        const initPromise = app.initialize();
        const initMessage = utils.findMessageByFunc('initialize');
        expect(initMessage).not.toBeNull();

        app.getContext();
        let message = utils.findMessageByFunc('getContext');
        expect(message).toBeNull();

        await utils.respondToMessage(initMessage, 'content');

        await initPromise;

        message = utils.findMessageByFunc('getContext');
        expect(message).not.toBeNull();
      });

      Object.values(FrameContexts).forEach((context) => {
        it(`app.getContext should successfully get frame context in ${context} context`, async () => {
          await utils.initializeWithContext(context);

          const contextPromise = app.getContext();

          const getContextMessage = utils.findMessageByFunc('getContext');
          expect(getContextMessage).not.toBeNull();

          await utils.respondToMessage(getContextMessage, {});
          const actualContext = await contextPromise;

          expect(actualContext.page.frameContext).toBe(context);
        });

        it(`app.getContext should successfully get frame context when returned from client from ${context} context`, async () => {
          await utils.initializeWithContext(context);

          const contextPromise = app.getContext();

          const getContextMessage = utils.findMessageByFunc('getContext');
          expect(getContextMessage).not.toBeNull();

          await utils.respondToMessage(getContextMessage, { frameContext: context });
          const actualContext = await contextPromise;

          expect(actualContext.page.frameContext).toBe(context);
        });

        it(`app.getContext should successfully get frame context in ${context} with fallback logic if not returned from client`, async () => {
          await utils.initializeWithContext(context);

          const contextPromise = app.getContext();

          const getContextMessage = utils.findMessageByFunc('getContext');
          expect(getContextMessage).not.toBeNull();

          await utils.respondToMessage(getContextMessage, {});
          const actualContext = await contextPromise;

          expect(actualContext.page.frameContext).toBe(context);
        });

        it(`app.getContext should successfully get context with ${context} context`, async () => {
          await utils.initializeWithContext(context);

          const contextPromise = app.getContext();

          const getContextMessage = utils.findMessageByFunc('getContext');
          expect(getContextMessage).not.toBeNull();

          const actionObjects = [
            {
              itemId: '1',
              secondaryId: {
                name: SecondaryM365ContentIdName.DriveId,
                value: 'secondaryDriveValue',
              },
              type: ActionObjectType.M365Content,
            },
            { itemId: '2', type: ActionObjectType.M365Content },
            {
              itemId: '3',
              secondaryId: {
                name: SecondaryM365ContentIdName.GroupId,
                value: 'secondaryGroupId',
              },
              type: ActionObjectType.M365Content,
            },
            {
              itemId: '4',
              secondaryId: {
                name: SecondaryM365ContentIdName.SiteId,
                value: 'secondarySiteId',
              },
              type: ActionObjectType.M365Content,
            },
            {
              itemId: '5',
              secondaryId: {
                name: SecondaryM365ContentIdName.UserId,
                value: 'secondarySiteId',
              },
              type: ActionObjectType.M365Content,
            },
          ];

          const mockAppIdString = 'mock.m365testapp.test';
          const mockManifestVersion = '1.13';
          const contextBridge: Context = {
            actionInfo: {
              actionId: 'actionId',
              actionObjects: actionObjects,
            },
            groupId: 'someGroupId',
            teamId: 'someTeamId',
            teamName: 'someTeamName',
            channelId: 'someChannelId',
            channelName: 'someChannelName',
            entityId: 'someEntityId',
            subEntityId: 'someSubEntityId',
            locale: 'someLocale',
            upn: 'someUpn',
            tid: 'someTid',
            theme: 'someTheme',
            brandColorPalettes: mockBrandColorPalettes,
            isFullScreen: true,
            teamType: TeamType.Staff,
            teamSiteUrl: 'someSiteUrl',
            teamSiteDomain: 'someTeamSiteDomain',
            teamSitePath: 'someTeamSitePath',
            mySiteDomain: 'myDomain',
            mySitePath: 'mySitePath',
            channelRelativeUrl: 'someChannelRelativeUrl',
            sessionId: 'someSessionId',
            userTeamRole: UserTeamRole.Admin,
            chatId: 'someChatId',
            loginHint: 'someLoginHint',
            userPrincipalName: 'someUserPrincipalName',
            userObjectId: 'someUserObjectId',
            isTeamArchived: false,
            hostClientType: HostClientType.web,
            sharepoint: {},
            tenantSKU: 'someTenantSKU',
            userLicenseType: 'someUserLicenseType',
            messageId: 'someMessageId',
            parentMessageId: 'someParentMessageId',
            launchSource: 'messageExtension',
            ringId: 'someRingId',
            appSessionId: 'appSessionId',
            meetingId: 'dummyMeetingId',
            appIconPosition: 5,
            channelType: ChannelType.Shared,
            defaultOneNoteSectionId: 'someDefaultOneNoteSectionId',
            hostName: HostName.orange,
            hostTeamGroupId: 'someHostGroupId',
            hostTeamTenantId: 'someHostTenantId',
            isCallingAllowed: true,
            sourceOrigin: 'www.origin.com',
            teamTemplateId: 'someTeamTemplateId',
            userClickTime: 2222,
            userClickTimeV2: 3333,
            userFileOpenPreference: FileOpenPreference.Inline,
            isMultiWindow: true,
            isBackgroundLoad: true,
            frameContext: context,
            renderingSurface: RenderingSurfaces.copilotSidePanel,
            appLaunchId: 'appLaunchId',
            userDisplayName: 'someTestUser',
            teamSiteId: 'someSiteId',
            appId: mockAppIdString,
            manifestVersion: mockManifestVersion,
          };

          const expectedContext: app.Context = {
            actionInfo: { actionId: 'actionId', actionObjects: actionObjects },
            app: {
              iconPositionVertical: 5,
              locale: 'someLocale',
              messageId: 'someMessageId',
              parentMessageId: 'someParentMessageId',
              launchSource: 'messageExtension',
              sessionId: 'appSessionId',
              theme: 'someTheme',
              brandColorPalettes: mockBrandColorPalettes,
              userClickTime: 2222,
              userClickTimeV2: 3333,
              userFileOpenPreference: FileOpenPreference.Inline,
              appLaunchId: 'appLaunchId',
              host: {
                name: HostName.orange,
                clientType: HostClientType.web,

                ringId: 'someRingId',
                sessionId: 'someSessionId',
              },
              appId: new AppId(mockAppIdString),
              manifestVersion: mockManifestVersion,
            },
            page: {
              id: 'someEntityId',
              subPageId: 'someSubEntityId',
              renderingSurface: RenderingSurfaces.copilotSidePanel,
              isFullScreen: true,
              sourceOrigin: 'www.origin.com',
              frameContext: context,
              isMultiWindow: true,
              isBackgroundLoad: true,
            },
            user: {
              id: 'someUserObjectId',
              displayName: 'someTestUser',
              isCallingAllowed: true,
              licenseType: 'someUserLicenseType',
              loginHint: 'someLoginHint',
              userPrincipalName: 'someUserPrincipalName',
              tenant: {
                id: 'someTid',
                teamsSku: 'someTenantSKU',
              },
            },
            channel: {
              id: 'someChannelId',
              displayName: 'someChannelName',
              relativeUrl: 'someChannelRelativeUrl',
              membershipType: ChannelType.Shared,
              defaultOneNoteSectionId: 'someDefaultOneNoteSectionId',
              ownerTenantId: 'someHostTenantId',
              ownerGroupId: 'someHostGroupId',
            },
            chat: {
              id: 'someChatId',
            },
            meeting: {
              id: 'dummyMeetingId',
            },
            sharepoint: {},
            team: {
              internalId: 'someTeamId',
              displayName: 'someTeamName',
              type: TeamType.Staff,
              groupId: 'someGroupId',
              templateId: 'someTeamTemplateId',
              isArchived: false,
              userRole: UserTeamRole.Admin,
            },
            sharePointSite: {
              teamSiteUrl: 'someSiteUrl',
              teamSiteDomain: 'someTeamSiteDomain',
              teamSitePath: 'someTeamSitePath',
              teamSiteId: 'someSiteId',
              mySitePath: 'mySitePath',
              mySiteDomain: 'myDomain',
            },
            dialogParameters: {},
          };

          //insert expected time comparison here?
          await utils.respondToMessage(getContextMessage, contextBridge);
          const actualContext = await contextPromise;

          const firstActionItem =
            isM365ContentType(actualContext.actionInfo?.actionObjects[0]) && actualContext.actionInfo?.actionObjects[0];
          const secondActionItem = actualContext.actionInfo?.actionObjects[1];

          expect(actualContext).toEqual(expectedContext);
          expect(actualContext.page.frameContext).toBe(context);
          expect(actualContext.meeting?.id).toBe('dummyMeetingId');
          expect(actualContext.actionInfo?.actionId).toBe('actionId');
          expect(actualContext.actionInfo?.actionObjects.length).toBe(5);
          expect(firstActionItem.secondaryId?.name).toEqual(SecondaryM365ContentIdName.DriveId);
          expect(isM365ContentType(secondActionItem)).toBe(false);
          const expectedAppId = new AppId(mockAppIdString);
          expect(actualContext.app.appId).toEqual(expectedAppId);
          expect(actualContext.app.manifestVersion).toBe(mockManifestVersion);
        });
      });
    });

    it.each(['messageExtension', 'MESSAGEEXTENSION', 'futureLaunchSource', '', undefined])(
        'app.getContext should preserve launchSource %j',
        async (launchSource) => {
          await utils.initializeWithContext(FrameContexts.content);

          const legacyContext: Context = {
            entityId: 'someEntityId',
            locale: 'en-us',
            ...(launchSource === undefined ? {} : { launchSource }),
          };
          const contextPromise = app.getContext();
          const getContextMessage = utils.findMessageByFunc('getContext');
          expect(getContextMessage).not.toBeNull();

          await utils.respondToMessage(getContextMessage, legacyContext);

          const actualContext = await contextPromise;
          expect(actualContext.app.launchSource).toBe(launchSource);
        },
      );

    describe('Testing app.notifyAppLoaded function', () => {
      it('app.notifyAppLoaded should not allow calls before initialization', () => {
        expect(() => app.notifyAppLoaded()).toThrowError(new Error(errorLibraryNotInitialized));
      });

      it('app.notifyAppLoaded should allow calls after initialization called, but before it finished', async () => {
        expect.assertions(3);

        const initPromise = app.initialize();
        const initMessage = utils.findMessageByFunc('initialize');
        expect(initMessage).not.toBeNull();

        app.notifyAppLoaded();
        let message = utils.findMessageByFunc('appInitialization.appLoaded');
        expect(message).toBeNull();

        await utils.respondToMessage(initMessage, 'content');

        await initPromise;

        message = utils.findMessageByFunc('appInitialization.appLoaded');
        expect(message).not.toBeNull();
      });

      Object.values(FrameContexts).forEach((context) => {
        it(`app.notifyAppLoaded should successfully notify app is loaded with no error from ${context} context`, async () => {
          await utils.initializeWithContext(context);
          app.notifyAppLoaded();
          const message = utils.findMessageByFunc(app.Messages.AppLoaded);
          expect(message).not.toBeNull();
          expect(message.args.length).toBe(1);
          expect(message.args[0]).toEqual(version);
        });
      });
    });

    describe('Testing app.notifySuccess function', () => {
      it('app.notifySuccess should not allow calls before initialization', async () => {
        expect(GlobalVars.initializeCompleted).toBe(false);
        expect(GlobalVars.initializePromise).toBeUndefined();

        await expect(app.notifySuccess()).rejects.toThrowError(new Error(errorLibraryNotInitialized));
      });

      it('app.notifySuccess should not allow calls after uninitialization', async () => {
        const initPromise = app.initialize();
        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(initMessage!!, FrameContexts.content);
        await initPromise;

        utils.setRuntimeConfig(_minRuntimeConfigToUninitialize);
        app._uninitialize();

        expect(GlobalVars.initializeCompleted).toBe(false);
        expect(GlobalVars.initializePromise).toBeUndefined();

        await expect(app.notifySuccess()).rejects.toThrowError(new Error(errorLibraryNotInitialized));
      });

      it('app.notifySuccess should allow calls after initialization called, but before it finished', async () => {
        expect.assertions(2);

        const initPromise = app.initialize();
        const initMessage = utils.findMessageByFunc('initialize');
        if (!initMessage) {
          return;
        }

        // Send notify success before response from host
        app.notifySuccess();
        let message = utils.findMessageByFunc('appInitialization.success');
        expect(message).toBeNull();

        // Respond from host and then search message
        await utils.respondToMessage(initMessage, 'content');
        await initPromise;
        message = utils.findMessageByFunc('appInitialization.success');
        expect(message).not.toBeNull();
      });

      it('app.notifySuccess should resolve without response from host if default runtime', async () => {
        expect.assertions(1);
        await utils.initializeWithContext('context');

        // Add app success message
        const result = await app.notifySuccess();
        expect(result.hasFinishedSuccessfully).toBe('unknown');
      });

      it('app.notifySuccess should resolve as soon as the host answers back', async () => {
        expect.assertions(3);
        await utils.initializeWithContext('context');
        if (!ensureInitialized(runtime)) {
          return;
        }
        applyRuntimeConfig({
          ...runtime,
          supports: {
            ...runtime.supports,
            app: {
              notifySuccessResponse: true,
            },
          },
        });

        // Test that the promise hasn't resolved before host answers back
        let hasPromisedResolved = false;
        const notifySuccessPromise = app.notifySuccess().then((v) => {
          hasPromisedResolved = true;
          return v;
        });
        expect(hasPromisedResolved).toBe(false);

        // Test the promise resolves successfully after host answers back
        const notifySuccessMessage = utils.findMessageByFunc('appInitialization.success');
        if (!notifySuccessMessage) {
          return;
        }
        await utils.respondToMessage(notifySuccessMessage);
        const result = await notifySuccessPromise;
        expect(hasPromisedResolved).toBe(true);
        expect(result.hasFinishedSuccessfully).toBe(true);
      });

      Object.values(FrameContexts).forEach((context) => {
        it(`app.notifySuccess should successfully notify success with no error from ${context} context`, async () => {
          await utils.initializeWithContext(context);
          app.notifySuccess();
          const message = utils.findMessageByFunc(app.Messages.Success);
          expect(message).not.toBeNull();
          expect(message?.args?.length).toBe(1);
          expect((message?.args ?? [])[0]).toEqual(version);
        });
      });
    });

    describe('Testing app.notifyFailure function', () => {
      it('app.notifyFailure should not allow calls before initialization', () => {
        expect(() =>
          app.notifyFailure({
            reason: app.FailedReason.AuthFailed,
            message: 'Failed message',
          }),
        ).toThrowError(new Error(errorLibraryNotInitialized));
      });

      it('app.notifyFailure should allow calls after initialization called, but before it finished', async () => {
        expect.assertions(3);

        const initPromise = app.initialize();
        const initMessage = utils.findMessageByFunc('initialize');
        expect(initMessage).not.toBeNull();

        app.notifyFailure({
          reason: app.FailedReason.AuthFailed,
          message: 'Failed message',
        });
        let message = utils.findMessageByFunc('appInitialization.failure');
        expect(message).toBeNull();

        await utils.respondToMessage(initMessage, 'content');

        await initPromise;

        message = utils.findMessageByFunc('appInitialization.failure');
        expect(message).not.toBeNull();
      });

      Object.values(FrameContexts).forEach((context) => {
        it(`app.notifyFailure should call notify failure correctly with ${context} context`, async () => {
          await utils.initializeWithContext(context);

          app.notifyFailure({
            reason: app.FailedReason.AuthFailed,
            message: 'Failed message',
          });
          const message = utils.findMessageByFunc(app.Messages.Failure);
          expect(message).not.toBeNull();
          expect(message.args.length).toBe(3);
          expect(message.args[0]).toEqual(app.FailedReason.AuthFailed);
          expect(message.args[1]).toEqual('Failed message');
          expect(message.args[2]).toBeUndefined();
        });

        it(`app.notifyFailure should call notify expected failure correctly with ${context} context`, async () => {
          await utils.initializeWithContext(context);

          app.notifyExpectedFailure({
            reason: app.ExpectedFailureReason.PermissionError,
            message: 'Failed message',
          });
          const message = utils.findMessageByFunc(app.Messages.ExpectedFailure);
          expect(message).not.toBeNull();
          expect(message.args.length).toBe(2);
          expect(message.args[0]).toEqual(app.ExpectedFailureReason.PermissionError);
          expect(message.args[1]).toEqual('Failed message');
        });
      });
    });

    describe('Testing hostToAppPerformanceMetricsHandler', () => {
      it('app.registerHostToAppPerformanceMetricsHandler registered function should get called when api SDK call has timestamp', async () => {
        await utils.initializeWithContext('content');
        utils.setRespondWithTimestamp(true);

        const handler = jest.fn();
        app.registerHostToAppPerformanceMetricsHandler(handler);

        // Call an sdk function such as getcontext
        app.getContext();
        const getContextMessage = utils.findMessageByFunc('getContext');
        if (!getContextMessage) {
          fail('Get context message was never created');
        }
        await utils.respondToMessage(getContextMessage, {});
        expect(handler).toBeCalled();
      });

      it('app.registerHostToAppPerformanceMetricsHandler registered function should not get called when api SDK call does not have timestamp', async () => {
        await utils.initializeWithContext('content');

        const handler = jest.fn();
        app.registerHostToAppPerformanceMetricsHandler(handler);

        // Call an sdk function such as getcontext
        app.getContext();
        const getContextMessage = utils.findMessageByFunc('getContext');
        if (!getContextMessage) {
          fail('Get context message was never created');
        }
        await utils.respondToMessage(getContextMessage, {});
        expect(handler).not.toBeCalled();
      });

      it('app.registerHostToAppPerformanceMetricsHandler registered function should not get called when api SDK call response has no info', async () => {
        await utils.initializeWithContext('content');

        const handler = jest.fn();
        app.registerHostToAppPerformanceMetricsHandler(handler);

        // Call an sdk function such as getcontext
        app.getContext();
        await utils.respondToMessage({ uuid: new UUID(), func: 'weirdFunc' }, {});
        expect(handler).not.toBeCalled();
      });

      it('app.registerHostToAppPerformanceMetricsHandler should replace previously registered handler', async () => {
        await utils.initializeWithContext('content');
        utils.setRespondWithTimestamp(true);

        const handlerOne = jest.fn();
        app.registerHostToAppPerformanceMetricsHandler(handlerOne);
        const handlerTwo = jest.fn();
        app.registerHostToAppPerformanceMetricsHandler(handlerTwo);

        // Call an sdk function such as getcontext
        app.getContext();
        const getContextMessage = utils.findMessageByFunc('getContext');
        if (!getContextMessage) {
          fail('Get context message was never created');
        }
        await utils.respondToMessage(getContextMessage, {});
        expect(handlerTwo).toBeCalled();
        expect(handlerOne).not.toBeCalled();
      });
    });

    describe('Testing app.registerOnThemeChangeHandler function', () => {
      it('app.registerOnThemeChangeHandler should not allow calls before initialization', () => {
        // eslint-disable-next-line @typescript-eslint/no-empty-function
        expect(() => app.registerOnThemeChangeHandler(() => {})).toThrowError(new Error(errorLibraryNotInitialized));
      });

      Object.values(FrameContexts).forEach((context) => {
        it(`app.registerOnThemeChangeHandler should successfully register a theme change handler from ${context} context`, async () => {
          await utils.initializeWithContext(context);
          let newTheme: string;
          app.registerOnThemeChangeHandler((theme) => {
            newTheme = theme;
          });
          await utils.sendMessage('themeChange', 'someTheme');
          expect(newTheme).toBe('someTheme');
        });
      });

      it('app.registerOnThemeChangeHandler should provide brand color palettes when supplied by the host', async () => {
        await utils.initializeWithContext(FrameContexts.content);
        const handler = jest.fn();
        app.registerOnThemeChangeHandler(handler);

        await utils.sendMessage('themeChange', 'someTheme', mockBrandColorPalettes);

        expect(handler).toHaveBeenCalledWith('someTheme', mockBrandColorPalettes);
      });
    });

    describe('Testing app.registerOnContextChangeHandler function', () => {
      it('app.registerOnContextChangeHandler should not allow calls before initialization', () => {
        // eslint-disable-next-line @typescript-eslint/no-empty-function
        expect(() => app.registerOnContextChangeHandler(() => {})).toThrowError(new Error(errorLibraryNotInitialized));
      });

      it('app.registerOnContextChangeHandler should allow deregistration before initialization', () => {
        expect(() => app.registerOnContextChangeHandler(null as unknown as app.contextHandler)).not.toThrowError();
      });

      it('app.registerOnContextChangeHandler should send a registerHandler message for the contextChange event', async () => {
        await utils.initializeWithContext(FrameContexts.content);

        // eslint-disable-next-line @typescript-eslint/no-empty-function
        app.registerOnContextChangeHandler(() => {});

        const registerHandlerMessages = utils.messages.filter((message) => message.func === 'registerHandler');
        expect(registerHandlerMessages.length).toBe(1);
        expect(registerHandlerMessages[0].args).toEqual(['contextChange']);
      });

      it('app.registerOnContextChangeHandler should not send a registerHandler message when deregistering', async () => {
        await utils.initializeWithContext(FrameContexts.content);

        app.registerOnContextChangeHandler(null as unknown as app.contextHandler);

        expect(utils.findMessageByFunc('registerHandler')).toBeNull();
      });

      Object.values(FrameContexts).forEach((context) => {
        it(`app.registerOnContextChangeHandler should successfully register a context change handler from ${context} context`, async () => {
          await utils.initializeWithContext(context);
          const changedContext = createChangedContext(context);
          let newContext: app.Context | undefined;
          app.registerOnContextChangeHandler((updatedContext) => {
            newContext = updatedContext;
          });
          await utils.sendMessage('contextChange', changedContext);
          expect(newContext).toEqual(changedContext);
        });
      });

      it('app.registerOnContextChangeHandler should replace a previously registered handler', async () => {
        await utils.initializeWithContext(FrameContexts.content);
        const changedContext = createChangedContext(FrameContexts.content);

        const handlerOne = jest.fn();
        app.registerOnContextChangeHandler(handlerOne);
        const handlerTwo = jest.fn();
        app.registerOnContextChangeHandler(handlerTwo);

        await utils.sendMessage('contextChange', changedContext);

        expect(handlerTwo).toHaveBeenCalledWith(changedContext);
        expect(handlerOne).not.toHaveBeenCalled();
      });

      it('app.registerOnContextChangeHandler should not invoke a deregistered handler', async () => {
        await utils.initializeWithContext(FrameContexts.content);

        const handler = jest.fn();
        app.registerOnContextChangeHandler(handler);
        app.registerOnContextChangeHandler(null as unknown as app.contextHandler);

        await utils.sendMessage('contextChange', createChangedContext(FrameContexts.content));

        expect(handler).not.toHaveBeenCalled();
      });
    });

    it('should listen to frame messages for a frameless window', () => {
      utils.initializeAsFrameless(['https://www.example.com']);

      expect(utils.processMessage).not.toBeNull();
      expect(utils.messages.length).toBe(1);
    });

    it('should not listen to frame messages for a frameless window if valid origins are not passed', () => {
      utils.initializeAsFrameless();

      expect(utils.processMessage).toBeNull();
      expect(utils.messages.length).toBe(1);
    });

    it('should call navigateBack automatically when no back button handler is registered', async () => {
      await utils.initializeWithContext('content');

      await utils.sendMessage('backButtonPress');

      const navigateBackMessage = utils.findMessageByFunc('navigateBack');
      expect(navigateBackMessage).not.toBeNull();
    });

    describe('Testing app.openLink function', () => {
      const contexts = [FrameContexts.content, FrameContexts.sidePanel, FrameContexts.task];
      it('app.openLink should not allow calls before initialization', async () => {
        await expect(app.openLink('dummyLink')).rejects.toThrowError(new Error(errorLibraryNotInitialized));
      });
      for (const context in contexts) {
        describe(`app.openLink in ${contexts[context]} context `, () => {
          it(`app.openLink should successfully send a request from ${context[context]}`, async () => {
            await utils.initializeWithContext(contexts[context]);
            const request = 'dummyDeepLink';

            // send message request
            const promise = app.openLink(request);

            // find message request in jest
            const message = utils.findMessageByFunc('executeDeepLink');

            // check message is sending correct data
            expect(message).not.toBeUndefined();
            expect(message.args).toContain(request);

            // simulate response
            const data = {
              success: true,
            };

            await utils.respondToMessage(message, data.success);
            await expect(promise).resolves.not.toThrow();
          });

          it(`app.openLink should invoke error callback from ${context[context]}`, async () => {
            await utils.initializeWithContext(contexts[context]);
            const request = 'dummyDeepLink';

            // send message request
            const promise = app.openLink(request);

            // find message request in jest
            const message = utils.findMessageByFunc('executeDeepLink');

            // check message is sending correct data
            expect(message).not.toBeUndefined();
            expect(message.args).toContain(request);

            // simulate response
            const data = {
              success: false,
              error: mockErrorMessage,
            };
            await utils.respondToMessage(message, data.success, data.error);
            await expect(promise).rejects.toThrowError(mockErrorMessage);
          });
        });
      }
    });
    describe('Testing app.lifecycle subcapability', () => {
      describe('Testing app.lifecycle.registerBeforeSuspendOrTerminateHandler function', () => {
        it('should not allow calls before initialization', () => {
          expect(() => app.lifecycle.registerBeforeSuspendOrTerminateHandler(async () => {})).toThrowError(
            new Error(errorLibraryNotInitialized),
          );
        });

        Object.values(FrameContexts).forEach((context) => {
          it(`app.lifecycle.registerBeforeSuspendOrTerminateHandler should successfully register a beforSuspendOrTerminate handler and readyToUnload should be called. context: ${context}`, async () => {
            await utils.initializeWithContext(context);

            app.lifecycle.registerBeforeSuspendOrTerminateHandler(async () => {});

            await utils.sendMessage('beforeUnload');

            let readyToUnloadMessage = utils.findMessageByFunc('readyToUnload');
            expect(readyToUnloadMessage).not.toBeNull();
          });
        });
      });
      describe('Testing app.lifecycle.registerOnResumeHandler function', () => {
        it('should not allow calls before initialization', () => {
          expect(() =>
            app.lifecycle.registerOnResumeHandler(async () => {
              return false;
            }),
          ).toThrowError(new Error(errorLibraryNotInitialized));
        });

        Object.values(FrameContexts).forEach((context) => {
          it(`app.lifecycle.registerOnResumeHandler should successfully register handler. context: ${context}`, async () => {
            await utils.initializeWithContext(context);

            let handlerInvoked = false;
            app.lifecycle.registerOnResumeHandler(() => {
              handlerInvoked = true;
            });
            await utils.sendMessage('load', loadContext);
            expect(handlerInvoked).toBe(true);
          });
        });
      });
    });
  });

  describe('Frameless - Testing app capbility', () => {
    let utils: Utils = new Utils();
    beforeEach(() => {
      utils = new Utils();
      utils.mockWindow.parent = undefined;
      utils.messages = [];
      utils.setRespondWithTimestamp(false);
      app._initialize(utils.mockWindow);
      GlobalVars.isFramelessWindow = false;
    });
    afterEach(() => {
      app._uninitialize();
      GlobalVars.isFramelessWindow = false;
    });

    describe('Testing app.isInitialized function', () => {
      it('app.isInitialized should return false when not initialized', () => {
        expect(app.isInitialized()).toBe(false);
      });

      it('app.isInitialized should return false after initialized but before initialization completed, and true once initialization completes', async () => {
        expect.assertions(2);

        const initPromise = app.initialize();
        expect(app.isInitialized()).toBe(false);

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToFramelessMessage({
          data: {
            id: initMessage.id,
            args: [],
          },
        } as DOMMessageEvent);

        await initPromise;

        expect(app.isInitialized()).toBe(true);
      });
    });

    describe('Testing app.getFrameContext function', () => {
      Object.values(FrameContexts).forEach((context) => {
        it(`app.getFrameContext should return ${context} context`, async () => {
          await utils.initializeWithContext(context);
          expect(app.getFrameContext()).toBe(context);
        });
      });
    });

    describe('Testing app.initialize function', () => {
      it('app.initialize should successfully initialize', () => {
        app.initialize();

        expect(utils.messages.length).toBe(1);

        const initMessage = utils.findMessageByFunc('initialize');
        expect(initMessage).not.toBeNull();
        expect(initMessage.id).toBe(0);
        expect(initMessage.func).toBe('initialize');
        expect(initMessage.args.length).toEqual(3);
        expect(initMessage.args[0]).toEqual(version);
        expect(initMessage.args[1]).toEqual(latestRuntimeApiVersion);
        expect(initMessage.timestamp).not.toBeNull();
      });

      it('app.initialize should allow multiple initialize calls', () => {
        for (let i = 0; i < 100; i++) {
          app.initialize();
        }

        // Still only one message actually sent, the extra calls just no-op'ed
        expect(utils.messages.length).toBe(1);
      });

      it('app.initialize should invoke all callbacks once initialization completes', async () => {
        let firstCallbackInvoked = false;
        app.initialize().then(() => {
          firstCallbackInvoked = true;
        });

        let secondCallbackInvoked = false;
        const initPromise = app.initialize().then(() => {
          secondCallbackInvoked = true;
        });

        expect(utils.messages.length).toBe(1);

        expect(firstCallbackInvoked).toBe(false);
        expect(secondCallbackInvoked).toBe(false);

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToFramelessMessage({
          data: {
            id: initMessage.id,
            args: [],
          },
        } as DOMMessageEvent);
        await initPromise;

        expect(firstCallbackInvoked).toBe(true);
        expect(secondCallbackInvoked).toBe(true);
      });

      it('app.initialize should invoke callback immediately if initialization has already completed', async () => {
        const initPromise = app.initialize();

        expect(utils.messages.length).toBe(1);

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToFramelessMessage({
          data: {
            id: initMessage.id,
            args: [],
          },
        } as DOMMessageEvent);
        await initPromise;

        let callbackInvoked = false;
        await app.initialize().then(() => {
          callbackInvoked = true;
        });

        expect(callbackInvoked).toBe(true);
      });

      it('app.initialize should use teams runtime config if no runtime config is given', async () => {
        const initPromise = app.initialize();
        const initMessage = utils.findMessageByFunc('initialize');

        const highestSupportedVersion = '1.6.0';
        await utils.respondToFramelessMessage({
          data: {
            id: initMessage.id,
            args: [FrameContexts.content, HostClientType.web, highestSupportedVersion],
          },
        } as DOMMessageEvent);
        await initPromise;

        expect(runtime).toEqual(
          generateVersionBasedTeamsRuntimeConfig(
            highestSupportedVersion,
            versionAndPlatformAgnosticTeamsRuntimeConfig,
            mapTeamsVersionToSupportedCapabilities,
          ),
        );
      });

      it('app.initialize should use teams runtime config if an empty runtime config is given', async () => {
        const initPromise = app.initialize();

        const highestSupportedVersion = '1.6.0';
        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToFramelessMessage({
          data: {
            id: initMessage.id,
            args: [FrameContexts.content, HostClientType.web, '', highestSupportedVersion],
          },
        } as DOMMessageEvent);
        await initPromise;

        expect(runtime).toEqual(
          generateVersionBasedTeamsRuntimeConfig(
            highestSupportedVersion,
            versionAndPlatformAgnosticTeamsRuntimeConfig,
            mapTeamsVersionToSupportedCapabilities,
          ),
        );
      });

      it('app.initialize should use teams runtime config if a JSON parsing error is thrown by a given runtime config', async () => {
        const initPromise = app.initialize();

        const highestSupportedVersion = '1.6.0';
        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToFramelessMessage({
          data: {
            id: initMessage.id,
            args: [FrameContexts.content, HostClientType.web, 'nonJSONStr', highestSupportedVersion],
          },
        } as DOMMessageEvent);
        await initPromise;

        expect(runtime).toEqual(
          generateVersionBasedTeamsRuntimeConfig(
            highestSupportedVersion,
            versionAndPlatformAgnosticTeamsRuntimeConfig,
            mapTeamsVersionToSupportedCapabilities,
          ),
        );
      });

      it('app.initialize should throw an error if the given runtime config causes a non parsing related error', async () => {
        const promise = app.initialize();

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToFramelessMessage({
          data: {
            id: initMessage.id,
            args: [FrameContexts.content, HostClientType.web, null],
          },
        } as DOMMessageEvent);
        await expect(promise).rejects.toThrowError('Received runtime config is invalid');
      });

      it('app.initialize should not use the teams config as a default if another proper config is given', async () => {
        const initPromise = app.initialize();

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToFramelessMessage({
          data: {
            id: initMessage.id,
            args: [FrameContexts.content, HostClientType.web, '{"apiVersion":1, "supports":{"mail":{}}}'],
          },
        } as DOMMessageEvent);
        await initPromise;

        expect(runtime).not.toEqual(versionAndPlatformAgnosticTeamsRuntimeConfig);
        expect(runtime).toEqual({ apiVersion: latestRuntimeApiVersion, supports: { mail: {} } });
      });

      it('app.initialize should assign clientSupportedSDKVersion correctly when a proper runtime config is given', async () => {
        const initPromise = app.initialize();

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToFramelessMessage({
          data: {
            id: initMessage.id,
            args: [FrameContexts.content, HostClientType.web, '{"apiVersion":1, "supports":{"mail":{}}}', '1.0.0'],
          },
        } as DOMMessageEvent);
        await initPromise;

        expect(runtime).toEqual({ apiVersion: latestRuntimeApiVersion, supports: { mail: {} } });
        expect(GlobalVars.clientSupportedSDKVersion).toBe('1.0.0');
      });

      it('app.initialize should initialize with clientSupportedSDKVersion and runtimeConfig arguments flipped', async () => {
        const initPromise = app.initialize();

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToFramelessMessage({
          data: {
            id: initMessage.id,
            args: [FrameContexts.content, HostClientType.web, '1.0.0', '{"apiVersion":1, "supports":{"mail":{}}}'],
          },
        } as DOMMessageEvent);
        await initPromise;

        expect(runtime).toEqual({ apiVersion: latestRuntimeApiVersion, supports: { mail: {} } });
        expect(GlobalVars.clientSupportedSDKVersion).toBe('1.0.0');
      });

      it('app.initialize should initialize with teams config when an invalid runtimeConfig is given, with arguments flipped', async () => {
        const initPromise = app.initialize();

        const highestSupportedVersion = '1.6.0';
        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToFramelessMessage({
          data: {
            id: initMessage.id,
            args: [FrameContexts.content, HostClientType.web, highestSupportedVersion, 'nonJSONStr'],
          },
        } as DOMMessageEvent);
        await initPromise;

        expect(runtime).toEqual(
          generateVersionBasedTeamsRuntimeConfig(
            highestSupportedVersion,
            versionAndPlatformAgnosticTeamsRuntimeConfig,
            mapTeamsVersionToSupportedCapabilities,
          ),
        );
      });

      Object.values(HostClientType).forEach((hostClientType) => {
        it(`app.initialize should assign hostClientType correctly when ${hostClientType} is given`, async () => {
          const initPromise = app.initialize();

          const initMessage = utils.findMessageByFunc('initialize');
          await utils.respondToFramelessMessage({
            data: {
              id: initMessage.id,
              args: [FrameContexts.content, hostClientType, '', '1.6.0'],
            },
          } as DOMMessageEvent);
          await initPromise;

          expect(GlobalVars.hostClientType).toBe(hostClientType);
        });
      });

      it('app.initialize should call menus.initialize', async () => {
        const spy = jest.spyOn(menus, 'initialize');

        const initPromise = app.initialize();
        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToFramelessMessage({
          data: {
            id: initMessage.id,
            args: [],
          },
        } as DOMMessageEvent);
        await initPromise;

        expect(spy).toHaveBeenCalled();
      });

      it('app.initialize should call pages.config.initialize', async () => {
        const spy = jest.spyOn(pages.config, 'initialize');

        const initPromise = app.initialize();
        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToFramelessMessage({
          data: {
            id: initMessage.id,
            args: [],
          },
        } as DOMMessageEvent);
        await initPromise;

        expect(spy).toHaveBeenCalled();
      });

      it('app.initialize should call dialog.initialize', async () => {
        const spy = jest.spyOn(dialog, 'initialize');

        const initPromise = app.initialize();
        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToFramelessMessage({
          data: {
            id: initMessage.id,
            args: [],
          },
        } as DOMMessageEvent);
        await initPromise;

        expect(spy).toHaveBeenCalled();
      });

      it('app.initialize should assign additionalValidOrigins when supplied', async () => {
        const validOrigin = 'https://www.mydomain.com';
        const initPromise = app.initialize([validOrigin]);

        const initMessage = utils.findMessageByFunc('initialize');
        utils.respondToFramelessMessage({
          data: {
            id: initMessage!!.id,
            args: [],
          },
        } as DOMMessageEvent);
        await initPromise;

        expect(GlobalVars.additionalValidOrigins.length).toBe(1);
        expect(GlobalVars.additionalValidOrigins[0]).toBe(validOrigin);
      });

      it('app.initialize should not assign additionalValidOrigins when scheme is not supplied', async () => {
        const validOrigin = 'uri@test.com';
        const initPromise = app.initialize([validOrigin]);

        const initMessage = utils.findMessageByFunc('initialize');
        utils.respondToFramelessMessage({
          data: {
            id: initMessage!!.id,
            args: [],
          },
        } as DOMMessageEvent);
        await initPromise;

        expect(GlobalVars.additionalValidOrigins.length).toBe(0);
      });

      it('app.initialize should assign additionalValidOrigins with custom protocol when supplied', async () => {
        const validOrigin = 'mycustomprotocol://';
        const initPromise = app.initialize([validOrigin]);

        const initMessage = utils.findMessageByFunc('initialize');
        utils.respondToFramelessMessage({
          data: {
            id: initMessage!!.id,
            args: [],
          },
        } as DOMMessageEvent);
        await initPromise;

        expect(GlobalVars.additionalValidOrigins.length).toBe(1);
        expect(GlobalVars.additionalValidOrigins[0]).toBe(validOrigin);
      });

      it('app.initialize should assign additionalValidOrigins only store URLs with valid schema', async () => {
        const validOrigins = ['protocol-untrusted://', 'postgresql+test://', '+bad-protocol://', '__non-existing'];
        const initPromise = app.initialize(validOrigins);

        const initMessage = utils.findMessageByFunc('initialize');
        await utils.respondToMessage(initMessage!!, FrameContexts.content);
        await initPromise;

        expect(GlobalVars.additionalValidOrigins.length).toBe(2);
        expect(GlobalVars.additionalValidOrigins).toEqual(
          expect.arrayContaining(['protocol-untrusted://', 'postgresql+test://']),
        );
      });

      it('app.initialize should allow response from custom protocols when needed', async () => {
        const validOrigin = 'customprotocol://';
        utils.validOrigin = validOrigin;
        const initPromise = app.initialize([validOrigin]);
        const initMessage = utils.findMessageByFunc('initialize');
        utils.respondToFramelessMessage({
          data: {
            id: initMessage!!.id,
            args: [],
          },
        } as DOMMessageEvent);
        expect(initPromise).resolves.toBeFalsy();
      });
    });

    describe('Testing app.getContext function', () => {
      it('app.getContext should not allow calls before initialization', async () => {
        await expect(app.getContext()).rejects.toThrowError(new Error(errorLibraryNotInitialized));
      });

      Object.values(FrameContexts).forEach((context) => {
        it(`app.getContext should successfully get frame context in ${context} context`, async () => {
          await utils.initializeWithContext(context);

          const contextPromise = app.getContext();

          const getContextMessage = utils.findMessageByFunc('getContext');
          expect(getContextMessage).not.toBeNull();

          await utils.respondToFramelessMessage({
            data: {
              id: getContextMessage.id,
              args: [{}],
            },
          } as DOMMessageEvent);
          const actualContext = await contextPromise;

          expect(actualContext.page.frameContext).toBe(context);
        });

        it(`app.getContext should successfully get frame context when returned from client from ${context} context`, async () => {
          await utils.initializeWithContext(context);

          const contextPromise = app.getContext();

          const getContextMessage = utils.findMessageByFunc('getContext');
          expect(getContextMessage).not.toBeNull();
          await utils.respondToFramelessMessage({
            data: {
              id: getContextMessage.id,
              args: [{ frameContext: context }],
            },
          } as DOMMessageEvent);
          const actualContext = await contextPromise;

          expect(actualContext.page.frameContext).toBe(context);
        });

        it(`app.getContext should successfully get frame context in ${context} with fallback logic if not returned from client`, async () => {
          await utils.initializeWithContext(context);

          const contextPromise = app.getContext();

          const getContextMessage = utils.findMessageByFunc('getContext');
          expect(getContextMessage).not.toBeNull();

          await utils.respondToFramelessMessage({
            data: {
              id: getContextMessage.id,
              args: [{}],
            },
          } as DOMMessageEvent);
          const actualContext = await contextPromise;

          expect(actualContext.page.frameContext).toBe(context);
        });

        it(`app.getContext should successfully get context with ${context} context`, async () => {
          await utils.initializeWithContext(context);

          const contextPromise = app.getContext();

          const getContextMessage = utils.findMessageByFunc('getContext');
          expect(getContextMessage).not.toBeNull();

          const contextBridge: Context = {
            teamId: 'someTeamId',
            teamName: 'someTeamName',
            channelId: 'someChannelId',
            channelName: 'someChannelName',
            entityId: 'someEntityId',
            subEntityId: 'someSubEntityId',
            locale: 'someLocale',
            upn: 'someUpn',
            tid: 'someTid',
            theme: 'someTheme',
            brandColorPalettes: mockBrandColorPalettes,
            isFullScreen: true,
            teamType: TeamType.Staff,
            teamSiteUrl: 'someSiteUrl',
            teamSiteDomain: 'someTeamSiteDomain',
            teamSitePath: 'someTeamSitePath',
            mySiteDomain: 'myDomain',
            mySitePath: 'mySitePath',
            channelRelativeUrl: 'someChannelRelativeUrl',
            sessionId: 'someSessionId',
            userTeamRole: UserTeamRole.Admin,
            chatId: 'someChatId',
            loginHint: 'someLoginHint',
            userPrincipalName: 'someUserPrincipalName',
            userObjectId: 'someUserObjectId',
            isTeamArchived: false,
            hostClientType: HostClientType.web,
            sharepoint: {},
            tenantSKU: 'someTenantSKU',
            userLicenseType: 'someUserLicenseType',
            parentMessageId: 'someParentMessageId',
            ringId: 'someRingId',
            appSessionId: 'appSessionId',
            meetingId: 'dummyMeetingId',
            appIconPosition: 5,
            channelType: ChannelType.Shared,
            defaultOneNoteSectionId: 'someDefaultOneNoteSectionId',
            hostName: HostName.orange,
            hostTeamGroupId: 'someHostGroupId',
            hostTeamTenantId: 'someHostTenantId',
            isCallingAllowed: true,
            sourceOrigin: 'www.origin.com',
            teamTemplateId: 'someTeamTemplateId',
            userClickTime: 2222,
            userClickTimeV2: 3333,
            userFileOpenPreference: FileOpenPreference.Inline,
            isMultiWindow: true,
            frameContext: context,
            appLaunchId: 'appLaunchId',
            userDisplayName: 'someTestUser',
            teamSiteId: 'someSiteId',
          };

          const expectedContext: app.Context = {
            app: {
              locale: 'someLocale',
              sessionId: 'appSessionId',
              theme: 'someTheme',
              brandColorPalettes: mockBrandColorPalettes,
              iconPositionVertical: 5,
              osLocaleInfo: undefined,
              parentMessageId: 'someParentMessageId',
              userClickTime: 2222,
              userClickTimeV2: 3333,
              userFileOpenPreference: FileOpenPreference.Inline,
              host: {
                name: HostName.orange,
                clientType: HostClientType.web,
                sessionId: 'someSessionId',
                ringId: 'someRingId',
              },
              appLaunchId: 'appLaunchId',
            },
            page: {
              id: 'someEntityId',
              frameContext: context,
              subPageId: 'someSubEntityId',
              isFullScreen: true,
              isMultiWindow: true,
              sourceOrigin: 'www.origin.com',
            },
            user: {
              id: 'someUserObjectId',
              displayName: 'someTestUser',
              isCallingAllowed: true,
              isPSTNCallingAllowed: undefined,
              licenseType: 'someUserLicenseType',
              loginHint: 'someLoginHint',
              userPrincipalName: 'someUserPrincipalName',
              tenant: { id: 'someTid', teamsSku: 'someTenantSKU' },
            },
            channel: {
              id: 'someChannelId',
              displayName: 'someChannelName',
              relativeUrl: 'someChannelRelativeUrl',
              membershipType: ChannelType.Shared,
              defaultOneNoteSectionId: 'someDefaultOneNoteSectionId',
              ownerGroupId: 'someHostGroupId',
              ownerTenantId: 'someHostTenantId',
            },
            chat: { id: 'someChatId' },
            meeting: { id: 'dummyMeetingId' },
            sharepoint: {},
            team: {
              internalId: 'someTeamId',
              displayName: 'someTeamName',
              type: 4,
              groupId: undefined,
              templateId: 'someTeamTemplateId',
              isArchived: false,
              userRole: 0,
            },
            sharePointSite: {
              teamSiteUrl: 'someSiteUrl',
              teamSiteDomain: 'someTeamSiteDomain',
              teamSitePath: 'someTeamSitePath',
              teamSiteId: 'someSiteId',
              mySitePath: 'mySitePath',
              mySiteDomain: 'myDomain',
            },
            dialogParameters: {},
          };

          await utils.respondToFramelessMessage({
            data: {
              id: getContextMessage.id,
              args: [contextBridge],
            },
          } as DOMMessageEvent);
          const actualContext = await contextPromise;

          expect(actualContext).toEqual(expectedContext);
          expect(actualContext.page.frameContext).toBe(context);
          expect(actualContext.meeting.id).toBe('dummyMeetingId');
        });
      });
    });

    describe('Testing app.notifyAppLoaded function', () => {
      it('app.notifyAppLoaded should not allow calls before initialization', () => {
        expect(() => app.notifyAppLoaded()).toThrowError(new Error(errorLibraryNotInitialized));
      });

      Object.values(FrameContexts).forEach((context) => {
        it(`app.notifyAppLoaded should successfully notify app is loaded with no error from ${context} context`, async () => {
          await utils.initializeWithContext(context);
          app.notifyAppLoaded();
          const message = utils.findMessageByFunc(app.Messages.AppLoaded);
          expect(message).not.toBeNull();
          expect(message.args.length).toBe(1);
          expect(message.args[0]).toEqual(version);
        });
      });
    });

    describe('Testing app.notifySuccess function', () => {
      it('app.notifySuccess should not allow calls before initialization', async () => {
        expect(GlobalVars.initializeCompleted).toBe(false);
        expect(GlobalVars.initializePromise).toBeUndefined();

        await expect(app.notifySuccess()).rejects.toThrowError(new Error(errorLibraryNotInitialized));
      });

      it('app.notifySuccess should allow calls after initialization called, but before it finished', async () => {
        expect.assertions(2);

        const initPromise = app.initialize();
        const initMessage = utils.findMessageByFunc('initialize');
        if (!initMessage) {
          return;
        }

        // Send notify success before response from host
        app.notifySuccess();
        let message = utils.findMessageByFunc('appInitialization.success');
        expect(message).toBeNull();

        // Respond from host and then search message
        await utils.respondToMessage(initMessage, 'content');
        await initPromise;
        message = utils.findMessageByFunc('appInitialization.success');
        expect(message).not.toBeNull();
      });

      it('app.notifySuccess should resolve without response from host if default runtime', async () => {
        expect.assertions(1);
        await utils.initializeWithContext('context');

        // Add app success message
        const result = await app.notifySuccess();
        expect(result.hasFinishedSuccessfully).toBe('unknown');
      });

      it('app.notifySuccess should resolve as soon as the host answers back', async () => {
        expect.assertions(3);
        await utils.initializeWithContext('context');
        if (!ensureInitialized(runtime)) {
          return;
        }
        applyRuntimeConfig({
          ...runtime,
          supports: {
            ...runtime.supports,
            app: {
              notifySuccessResponse: true,
            },
          },
        });

        // Test that the promise hasn't resolved before host answers back
        let hasPromisedResolved = false;
        const notifySuccessPromise = app.notifySuccess().then((v) => {
          hasPromisedResolved = true;
          return v;
        });
        expect(hasPromisedResolved).toBe(false);

        // Test the promise resolves successfully after host answers back
        const notifySuccessMessage = utils.findMessageByFunc('appInitialization.success');
        if (!notifySuccessMessage) {
          return;
        }
        await utils.respondToMessage(notifySuccessMessage);
        const result = await notifySuccessPromise;
        expect(hasPromisedResolved).toBe(true);
        expect(result.hasFinishedSuccessfully).toBe(true);
      });

      Object.values(FrameContexts).forEach((context) => {
        it(`app.notifySuccess should successfully notify success with no error from ${context} context`, async () => {
          await utils.initializeWithContext(context);
          app.notifySuccess();
          const message = utils.findMessageByFunc(app.Messages.Success);
          expect(message).not.toBeNull();
          expect(message?.args?.length).toBe(1);
          expect((message?.args ?? [])[0]).toEqual(version);
        });
      });
    });

    describe('Testing app.notifyFailure function', () => {
      it('app.notifyFailure should not allow calls before initialization', () => {
        expect(() =>
          app.notifyFailure({
            reason: app.FailedReason.AuthFailed,
            message: 'Failed message',
          }),
        ).toThrowError(new Error(errorLibraryNotInitialized));
      });

      Object.values(FrameContexts).forEach((context) => {
        it(`app.notifyFailure should call notify failure correctly with ${context} context`, async () => {
          await utils.initializeWithContext(context);

          app.notifyFailure({
            reason: app.FailedReason.AuthFailed,
            message: 'Failed message',
          });
          const message = utils.findMessageByFunc(app.Messages.Failure);
          expect(message).not.toBeNull();
          expect(message.args.length).toBe(3);
          expect(message.args[0]).toEqual(app.FailedReason.AuthFailed);
          expect(message.args[1]).toEqual('Failed message');
          expect(message.args[2]).toBeNull();
        });

        it(`app.notifyFailure should call notify expected failure correctly with ${context} context`, async () => {
          await utils.initializeWithContext(context);

          app.notifyExpectedFailure({
            reason: app.ExpectedFailureReason.PermissionError,
            message: 'Failed message',
          });
          const message = utils.findMessageByFunc(app.Messages.ExpectedFailure);
          expect(message).not.toBeNull();
          expect(message.args.length).toBe(2);
          expect(message.args[0]).toEqual(app.ExpectedFailureReason.PermissionError);
          expect(message.args[1]).toEqual('Failed message');
        });
      });
    });

    describe('Testing hostToAppPerformanceMetricsHandler', () => {
      it('app.registerHostToAppPerformanceMetricsHandler registered function should get called when api SDK call has timestamp', async () => {
        await utils.initializeWithContext('content');
        utils.setRespondWithTimestamp(true);

        const handler = jest.fn();
        app.registerHostToAppPerformanceMetricsHandler(handler);

        // Call an sdk function such as getcontext
        app.getContext();
        const getContextMessage = utils.findMessageByFunc('getContext');
        if (!getContextMessage) {
          fail('Get context message was never created');
        }
        await utils.respondToMessage(getContextMessage, {});
        expect(handler).toBeCalled();
      });

      it('app.registerHostToAppPerformanceMetricsHandler registered function should not get called when api SDK call does not have timestamp', async () => {
        await utils.initializeWithContext('content');

        const handler = jest.fn();
        app.registerHostToAppPerformanceMetricsHandler(handler);

        // Call an sdk function such as getcontext
        app.getContext();
        const getContextMessage = utils.findMessageByFunc('getContext');
        if (!getContextMessage) {
          fail('Get context message was never created');
        }
        await utils.respondToMessage(getContextMessage, {});
        expect(handler).not.toBeCalled();
      });

      it('app.registerHostToAppPerformanceMetricsHandler registered function should not get called when api SDK call response has no info', async () => {
        await utils.initializeWithContext('content');

        const handler = jest.fn();
        app.registerHostToAppPerformanceMetricsHandler(handler);

        // Call an sdk function such as getcontext
        app.getContext();
        await utils.respondToMessage({ uuid: new UUID(), func: 'weirdFunc' }, {});
        expect(handler).not.toBeCalled();
      });

      it('app.registerHostToAppPerformanceMetricsHandler should replace previously registered handler', async () => {
        await utils.initializeWithContext('content');
        utils.setRespondWithTimestamp(true);

        const handlerOne = jest.fn();
        app.registerHostToAppPerformanceMetricsHandler(handlerOne);
        const handlerTwo = jest.fn();
        app.registerHostToAppPerformanceMetricsHandler(handlerTwo);

        // Call an sdk function such as getcontext
        app.getContext();
        const getContextMessage = utils.findMessageByFunc('getContext');
        if (!getContextMessage) {
          fail('Get context message was never created');
        }
        await utils.respondToMessage(getContextMessage, {});
        expect(handlerTwo).toBeCalled();
        expect(handlerOne).not.toBeCalled();
      });
    });

    describe('Testing app.registerOnThemeChangeHandler function', () => {
      it('app.registerOnThemeChangeHandler should not allow calls before initialization', () => {
        // eslint-disable-next-line @typescript-eslint/no-empty-function
        expect(() => app.registerOnThemeChangeHandler(() => {})).toThrowError(new Error(errorLibraryNotInitialized));
      });

      Object.values(FrameContexts).forEach((context) => {
        it(`app.registerOnThemeChangeHandler should successfully register a theme change handler from ${context} context`, async () => {
          await utils.initializeWithContext(context);
          let newTheme: string;
          app.registerOnThemeChangeHandler((theme) => {
            newTheme = theme;
          });
          await utils.respondToFramelessMessage({
            data: {
              func: 'themeChange',
              args: ['someTheme'],
            },
          } as DOMMessageEvent);
          expect(newTheme).toBe('someTheme');
        });
      });

      it('app.registerOnThemeChangeHandler should provide brand color palettes in frameless contexts', async () => {
        await utils.initializeWithContext(FrameContexts.content);
        const handler = jest.fn();
        app.registerOnThemeChangeHandler(handler);

        await utils.respondToFramelessMessage({
          data: {
            func: 'themeChange',
            args: ['someTheme', mockBrandColorPalettes],
          },
        } as DOMMessageEvent);

        expect(handler).toHaveBeenCalledWith('someTheme', mockBrandColorPalettes);
      });
    });

    describe('Testing app.registerOnContextChangeHandler function', () => {
      it('app.registerOnContextChangeHandler should not allow calls before initialization', () => {
        // eslint-disable-next-line @typescript-eslint/no-empty-function
        expect(() => app.registerOnContextChangeHandler(() => {})).toThrowError(new Error(errorLibraryNotInitialized));
      });

      it('app.registerOnContextChangeHandler should send a registerHandler message for the contextChange event', async () => {
        await utils.initializeWithContext(FrameContexts.content);

        // eslint-disable-next-line @typescript-eslint/no-empty-function
        app.registerOnContextChangeHandler(() => {});

        const registerHandlerMessages = utils.messages.filter((message) => message.func === 'registerHandler');
        expect(registerHandlerMessages.length).toBe(1);
        expect(registerHandlerMessages[0].args).toEqual(['contextChange']);
      });

      Object.values(FrameContexts).forEach((context) => {
        it(`app.registerOnContextChangeHandler should successfully register a context change handler from ${context} context`, async () => {
          await utils.initializeWithContext(context);
          const changedContext = createChangedContext(context);
          let newContext: app.Context | undefined;
          app.registerOnContextChangeHandler((updatedContext) => {
            newContext = updatedContext;
          });
          await utils.respondToFramelessMessage({
            data: {
              func: 'contextChange',
              args: [changedContext],
            },
          } as DOMMessageEvent);
          expect(newContext).toEqual(changedContext);
        });
      });

      it('app.registerOnContextChangeHandler should replace a previously registered handler', async () => {
        await utils.initializeWithContext(FrameContexts.content);
        const changedContext = createChangedContext(FrameContexts.content);

        const handlerOne = jest.fn();
        app.registerOnContextChangeHandler(handlerOne);
        const handlerTwo = jest.fn();
        app.registerOnContextChangeHandler(handlerTwo);

        await utils.respondToFramelessMessage({
          data: {
            func: 'contextChange',
            args: [changedContext],
          },
        } as DOMMessageEvent);

        expect(handlerTwo).toHaveBeenCalledWith(changedContext);
        expect(handlerOne).not.toHaveBeenCalled();
      });
    });

    it('should call navigateBack automatically when no back button handler is registered', async () => {
      await utils.initializeWithContext('content');

      await utils.respondToFramelessMessage({
        data: {
          func: 'backButtonPress',
          args: ['navigateBack'],
        },
      } as DOMMessageEvent);

      const navigateBackMessage = utils.findMessageByFunc('navigateBack');
      expect(navigateBackMessage).not.toBeNull();
    });

    describe('Testing app.openLink function', () => {
      const contexts = [FrameContexts.content, FrameContexts.sidePanel, FrameContexts.task];
      it('app.openLink should not allow calls before initialization', async () => {
        await expect(app.openLink('dummyLink')).rejects.toThrowError(new Error(errorLibraryNotInitialized));
      });
      for (const context in contexts) {
        describe(`app.openLink in ${contexts[context]} context `, () => {
          it(`app.openLink should successfully send a request from ${context[context]}`, async () => {
            await utils.initializeWithContext(contexts[context]);
            const request = 'dummyDeepLink';

            // send message request
            const promise = app.openLink(request);

            // find message request in jest
            const message = utils.findMessageByFunc('executeDeepLink');

            // check message is sending correct data
            expect(message).not.toBeUndefined();
            expect(message.args).toContain(request);

            // simulate response
            const data = {
              success: true,
            };

            await utils.respondToFramelessMessage({
              data: {
                id: message.id,
                args: [data.success],
              },
            } as DOMMessageEvent);
            await expect(promise).resolves.not.toThrow();
          });

          it(`app.openLink should invoke error callback from ${context[context]}`, async () => {
            await utils.initializeWithContext(contexts[context]);
            const request = 'dummyDeepLink';

            // send message request
            const promise = app.openLink(request);

            // find message request in jest
            const message = utils.findMessageByFunc('executeDeepLink');

            // check message is sending correct data
            expect(message).not.toBeUndefined();
            expect(message.args).toContain(request);

            // simulate response
            const data = {
              success: false,
              error: mockErrorMessage,
            };
            await utils.respondToFramelessMessage({
              data: {
                id: message.id,
                args: [data.success, data.error],
              },
            } as DOMMessageEvent);
            await expect(promise).rejects.toThrowError(mockErrorMessage);
          });
        });
      }
    });
    describe('Testing app.lifecycle subcapability', () => {
      describe('Testing app.lifecycle.registerBeforeSuspendOrTerminateHandler function', () => {
        it('should not allow calls before initialization', () => {
          expect(() => app.lifecycle.registerBeforeSuspendOrTerminateHandler(async () => {})).toThrowError(
            new Error(errorLibraryNotInitialized),
          );
        });

        Object.values(FrameContexts).forEach((context) => {
          it(`app.lifecycle.registerBeforeSuspendOrTerminateHandler should successfully register a beforSuspendOrTerminate handler and readyToUnload should be called. context: ${context}`, async () => {
            await utils.initializeWithContext(context);

            app.lifecycle.registerBeforeSuspendOrTerminateHandler(async () => {});
            await utils.respondToFramelessMessage({
              data: {
                func: 'beforeUnload',
              },
            } as DOMMessageEvent);

            let readyToUnloadMessage = utils.findMessageByFunc('readyToUnload');
            expect(readyToUnloadMessage).not.toBeNull();
          });
        });
      });
      describe('Testing app.lifecycle.registerOnResumeHandler function', () => {
        it('should not allow calls before initialization', () => {
          expect(() =>
            app.lifecycle.registerOnResumeHandler(() => {
              return false;
            }),
          ).toThrowError(new Error(errorLibraryNotInitialized));
        });

        Object.values(FrameContexts).forEach((context) => {
          it(`app.lifecycle.registerOnResumeHandler should successfully register handler. context: ${context}`, async () => {
            await utils.initializeWithContext(context);

            let handlerInvoked = false;
            app.lifecycle.registerOnResumeHandler(() => {
              handlerInvoked = true;
            });
            await utils.respondToFramelessMessage({
              data: {
                func: 'load',
                args: [loadContext],
              },
            } as DOMMessageEvent);
            expect(handlerInvoked).toBe(true);
          });
        });
      });
    });
  });
});
