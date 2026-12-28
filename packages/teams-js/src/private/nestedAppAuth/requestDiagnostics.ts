/**
 * Optional request-scoped diagnostics carried on an existing NestedAppAuthResponse.
 *
 * The host authentication SDK supplies observed facts. TeamsJS transports the
 * serialized envelope without interpreting, enriching, or collecting this object.
 * Missing values mean unknown, not false or zero.
 *
 * @beta
 * @hidden
 * @internal
 * Limited to Microsoft-internal use
 */
export interface RequestDiagnostics {
  /** Explicit version for the grouped format; legacy flat diagnostics use absent/version 1. */
  schemaVersion: 2;
  /** Authentication SDK whose operation is described, not the bridge or host application. */
  sdk?: {
    name?: string;
    version?: string;
  };
  /** Immediate host application, distinct from the embedded caller. */
  host?: {
    name?: string;
    version?: string;
    clientId?: string;
  };
  /** Observed environment and activity for this SDK operation only. */
  executionContext?: {
    platform?: string;
    osVersion?: string;
    brokerUsed?: boolean;
    networkUsed?: boolean;
    cacheHit?: boolean;
    fallbackOccurred?: boolean;
  };
  /** SDK-local durations in milliseconds; overlapping durations must not be summed. */
  executionTime?: {
    requestDurationMs?: number;
    queuedDurationMs?: number;
    brokerDurationMs?: number;
    networkDurationMs?: number;
  };
  /** SDK-specific evidence; transport support does not authorize telemetry collection. */
  extensions?: {
    msalJs?: {
      platformAttempted?: boolean;
      webAttempted?: boolean;
      platformTransport?: 'dom' | 'extension';
      completedBy?: 'platform' | 'web' | 'cache';
    };
    [namespace: string]: { [key: string]: JsonValue | undefined } | undefined;
  };
  bridgeVersion?: string;
  errorCategory?: string;
  errorCode?: string;
}

/**
 * JSON-compatible extension data; unknown namespaces are not interpreted by TeamsJS.
 *
 * @beta
 * @hidden
 * @internal
 * Limited to Microsoft-internal use
 */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
