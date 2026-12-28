# Optional NAA request diagnostics

The hidden `nestedAppAuthBridge.RequestDiagnostics` type describes optional,
request-scoped diagnostics on the existing serialized `NestedAppAuthResponse`.
It does not introduce a token-acquisition method, additional message type, or
TeamsJS telemetry collection.

The grouped format uses `schemaVersion: 2`:

- `sdk`: authentication SDK name/version, not TeamsJS or the host application.
- `host`: immediate host name/version/client ID.
- `executionContext`: OS, broker/network participation, own-cache satisfaction,
  and observed fallback.
- `executionTime`: request, queue, broker, and network durations in milliseconds.
- `extensions`: SDK-specific JSON evidence, including optional `msalJs` routing.

The [type definition](./requestDiagnostics.ts) is for hosts opting into this
format. It is not a transport whitelist. Existing flat diagnostics, absent
diagnostics, and future namespaces remain valid opaque envelope data.

## Host obligations

Attach diagnostics to the same response and original NAA request ID on success
or failure. Preserve token/account/error fields. Missing evidence is unknown,
not false or zero; never reuse diagnostics across requests. If diagnostics are
unavailable, return authentication normally without them.

OneAuth reports shared broker/network evidence and omits `extensions.msalJs`.
Native execution alone does not establish broker use. For MSAL.js,
`platformAttempted` and `webAttempted` require actual dispatch.
`platformTransport` is `dom` or `extension` and requires a platform attempt,
not provider discovery. `completedBy` is success-only and requires corresponding
attempt/cache evidence. It is not TeamsJS, WKWebView, or WebView2 transport identity.

Broker and network participation do not establish fallback ordering. `cacheHit`
means the SDK satisfied the request from its own cache; `fallbackOccurred` means
a failed route was followed by an attempt through a different route, not a retry.
Durations may overlap and must not be summed. Do not include tokens, account
identifiers, URLs, free-form error messages, or arbitrary request payloads in diagnostics.

## Transport and compatibility

Both the integrated bridge and standalone bridge forward the original serialized
response. They do not normalize versions, default values, attach SDK identity,
infer execution paths, or flatten extensions.

Request telemetry such as `tokenParams.telemetry.scenarioTag` is also forwarded
unchanged when present. The calling authentication SDK is responsible for host
capability gating; the bridge does not add telemetry to legacy requests or
advertise a host capability on the host's behalf.

Legacy clients may ignore v2 diagnostics while handling authentication normally.
Hosts must validate their supported client matrix before rollout. Backend
diagnostics production and host-side `nestedAppAuth.execute` response assembly
are separate integration work, not implemented by this transport change.
