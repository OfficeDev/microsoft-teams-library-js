import { loopbackNetworkAccess } from '@microsoft/teams-js';
import React from 'react';

import { ApiWithoutInput } from './utils';
import { ModuleWrapper } from './utils/ModuleWrapper';

const CheckLoopbackNetworkAccessCapability = (): React.ReactElement =>
  ApiWithoutInput({
    name: 'checkLoopbackNetworkAccessCapability',
    title: 'Check Loopback Network Host Support',
    onClick: async () =>
      `Host ${loopbackNetworkAccess.isSupported() ? 'supports' : 'does not support'} loopbackNetworkAccess`,
  });

const HasLoopbackNetworkAccessPermission = (): React.ReactElement =>
  ApiWithoutInput({
    name: 'hasLoopbackNetworkAccessPermission',
    title: 'Check Loopback Network Host Consent',
    onClick: async () => JSON.stringify(await loopbackNetworkAccess.hasPermission()),
  });

const RequestLoopbackNetworkAccessPermission = (): React.ReactElement =>
  ApiWithoutInput({
    name: 'requestLoopbackNetworkAccessPermission',
    title: 'Request Loopback Network Host Consent',
    onClick: async () => JSON.stringify(await loopbackNetworkAccess.requestPermission()),
  });

const LoopbackNetworkAccessAPIs: React.FC = () => (
  <ModuleWrapper title="Loopback Network Access">
    <p style={{ gridColumn: '1 / -1', maxWidth: '70ch' }}>
      These controls report host support and host consent only. Consent is independent of local-network consent and does
      not prove browser permission or network reachability. Unsupported hosts report an error for consent calls.
    </p>
    <CheckLoopbackNetworkAccessCapability />
    <HasLoopbackNetworkAccessPermission />
    <RequestLoopbackNetworkAccessPermission />
  </ModuleWrapper>
);

export default LoopbackNetworkAccessAPIs;
