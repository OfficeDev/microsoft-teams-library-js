/**
 * APIs for checking and requesting host consent to access devices on the user's local network.
 *
 * @remarks
 * The TeamsJS permission value remains `localNetworkAccess`. The
 * {@link https://wicg.github.io/local-network-access/#permissions | Local Network Access proposal}
 * defines separate browser permission and Permissions Policy names: `local-network` for local
 * network devices and `loopback-network` for services on the user's own device. Under this split,
 * a local network grant does not grant loopback access. Support varies by host and browser version;
 * do not assume the split is available in every host or browser.
 *
 * Host API support, the app's manifest permission declaration, host consent, iframe Permissions
 * Policy delegation, and browser permission are separate requirements. {@link isSupported} checks
 * only host API support. Declare the required permission in the app manifest; host consent does
 * not replace the declaration or the browser's permission checks. The host must also allow the
 * required browser feature for the app's iframe through Permissions Policy.
 *
 * After obtaining host consent, the app performs the browser operation itself, such as `fetch`,
 * and handles any failure. A `true` result from these APIs is not proof that the operation will
 * succeed. The browser may request permission if needed or reuse an existing decision; these APIs
 * do not guarantee a browser prompt.
 *
 * @beta
 * @module
 */

import { sendAndHandleSdkError } from '../internal/communication';
import { ensureInitialized } from '../internal/internalAPIs';
import { ApiName, ApiVersionNumber, getApiVersionTag } from '../internal/telemetry';
import { errorNotSupportedOnPlatform, FrameContexts } from './constants';
import { DevicePermission } from './interfaces';
import { runtime } from './runtime';

/**
 * v2 APIs telemetry file: All APIs in this capability file should send API version v2 only.
 */
const localNetworkAccessTelemetryVersionNumber: ApiVersionNumber = ApiVersionNumber.V_2;

/**
 * Checks whether the app has host consent to access devices on the user's local network.
 *
 * @returns A promise that resolves to `true` if the host reports local network access consent,
 * or `false` otherwise. This does not check browser permission or iframe Permissions Policy.
 * @throws {@link errorNotSupportedOnPlatform} if the host does not support local network access permission.
 *
 * @beta
 */
export function hasPermission(): Promise<boolean> {
  ensureInitialized(runtime, FrameContexts.content, FrameContexts.task);
  if (!isSupported()) {
    throw errorNotSupportedOnPlatform;
  }

  return sendAndHandleSdkError(
    getApiVersionTag(localNetworkAccessTelemetryVersionNumber, ApiName.LocalNetworkAccess_HasPermission),
    'permissions.has',
    DevicePermission.LocalNetworkAccess,
  );
}

/**
 * Requests host consent to access devices on the user's local network.
 *
 * @returns A promise that resolves to `true` if the host reports local network access consent,
 * or `false` otherwise. This does not guarantee browser permission, iframe Permissions Policy
 * delegation, or that a subsequent browser operation will succeed.
 * @throws {@link errorNotSupportedOnPlatform} if the host does not support local network access permission.
 *
 * @beta
 */
export function requestPermission(): Promise<boolean> {
  ensureInitialized(runtime, FrameContexts.content, FrameContexts.task);
  if (!isSupported()) {
    throw errorNotSupportedOnPlatform;
  }

  return sendAndHandleSdkError(
    getApiVersionTag(localNetworkAccessTelemetryVersionNumber, ApiName.LocalNetworkAccess_RequestPermission),
    'permissions.request',
    DevicePermission.LocalNetworkAccess,
  );
}

/**
 * Checks whether the host supports local network access permission.
 *
 * @returns `true` if the host advertises local network access permission API support, or `false`
 * otherwise. This does not check the app manifest, host consent, browser permission, or iframe
 * Permissions Policy.
 * @throws Error if {@linkcode app.initialize} has not successfully completed.
 *
 * @beta
 */
export function isSupported(): boolean {
  return ensureInitialized(runtime) && !!runtime.supports.permissions?.localNetworkAccess;
}
