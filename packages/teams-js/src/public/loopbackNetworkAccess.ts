/**
 * APIs for checking and requesting host consent to access localhost and loopback destinations.
 *
 * @remarks
 * Loopback permission is independent of local network permission. The TeamsJS wire value is
 * `loopbackNetworkAccess`, not the browser's `loopback-network` Permissions-Policy directive.
 * Host consent does not itself grant browser access or start a network operation. Browser permission
 * and host Permissions-Policy requirements still apply to subsequent network operations.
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
const loopbackNetworkAccessTelemetryVersionNumber: ApiVersionNumber = ApiVersionNumber.V_2;

/**
 * Checks whether the app has host consent to access localhost and loopback destinations.
 *
 * @returns A promise that resolves to `true` if the host has granted loopback network access
 * permission, or `false` otherwise.
 * @throws {@link errorNotSupportedOnPlatform} if the host does not support loopback network access permission.
 *
 * @beta
 */
export function hasPermission(): Promise<boolean> {
  ensureInitialized(runtime, FrameContexts.content, FrameContexts.task);
  if (!isSupported()) {
    throw errorNotSupportedOnPlatform;
  }

  return sendAndHandleSdkError(
    getApiVersionTag(loopbackNetworkAccessTelemetryVersionNumber, ApiName.LoopbackNetworkAccess_HasPermission),
    'permissions.has',
    DevicePermission.LoopbackNetworkAccess,
  );
}

/**
 * Requests host consent to access localhost and loopback destinations.
 *
 * @remarks
 * This does not request local network permission, grant browser access, or start a network operation.
 *
 * @returns A promise that resolves to `true` if the host granted loopback network access
 * permission, or `false` otherwise.
 * @throws {@link errorNotSupportedOnPlatform} if the host does not support loopback network access permission.
 *
 * @beta
 */
export function requestPermission(): Promise<boolean> {
  ensureInitialized(runtime, FrameContexts.content, FrameContexts.task);
  if (!isSupported()) {
    throw errorNotSupportedOnPlatform;
  }

  return sendAndHandleSdkError(
    getApiVersionTag(loopbackNetworkAccessTelemetryVersionNumber, ApiName.LoopbackNetworkAccess_RequestPermission),
    'permissions.request',
    DevicePermission.LoopbackNetworkAccess,
  );
}

/**
 * Checks whether the host advertises loopback network access permission support.
 *
 * @returns `true` if the host advertises loopback network access permission support, or `false` otherwise.
 * General permission support or local network permission support alone is not sufficient.
 * @throws Error if {@linkcode app.initialize} has not successfully completed.
 *
 * @beta
 */
export function isSupported(): boolean {
  return ensureInitialized(runtime) && !!runtime.supports.permissions?.loopbackNetworkAccess;
}
