import React, { ReactElement } from 'react';

import { ApiWithTextInput } from './utils';

/**
 * This file contains links and BoxButtons for Browser APIs to test the behavior of link redirection
 */

const teamsTestTabURL = 'https://example.invalid/';

// Only web URLs: a javascript: or data: URL typed into the input would run script in this page.
const toWebUrl = (input: unknown): string => {
  if (typeof input !== 'string') {
    throw new Error('Input should be a string');
  }
  const { protocol } = new URL(input);
  if (protocol !== 'https:' && protocol !== 'http:') {
    throw new Error('Input should be an http or https URL');
  }
  return input;
};

const MoveToLink = (): ReactElement =>
  ApiWithTextInput<string>({
    name: 'moveToLink',
    title: 'Move to Link',
    onClick: {
      validateInput: (input) => {
        toWebUrl(input);
      },
      submit: async (input) => {
        window.location.href = toWebUrl(input);
        return Promise.resolve('Moved to new link');
      },
    },
    defaultInput: '"https://example.invalid"',
  });

const OpenLinkInNewWindow = (): ReactElement =>
  ApiWithTextInput<string>({
    name: 'openLinkInNewWindow',
    title: 'Open link in new window',
    onClick: {
      validateInput: (input) => {
        toWebUrl(input);
      },
      submit: async (input) => {
        window.open(toWebUrl(input));
        return Promise.resolve('Link opened');
      },
    },
    defaultInput: '"https://example.invalid"',
  });

const Links = (): ReactElement => (
  <>
    <h1>Links</h1>
    <a id="link_simple" href={teamsTestTabURL}>
      Simple Link
    </a>
    <br />
    <a id="link_target_blank" rel="noreferrer" href={teamsTestTabURL} target="_blank">
      Target Blank
    </a>
    <br />
    <a rel="noreferrer" href={teamsTestTabURL} target="_self">
      Target Self
    </a>
    <br />
    <a rel="noreferrer" href={teamsTestTabURL} target="_parent">
      Target Parent
    </a>
    <br />
    <a rel="noreferrer" href={teamsTestTabURL} target="_top">
      Target Top
    </a>
    <br />
    <a rel="noreferrer" href="https://example.invalid/" target="_blank">
      Target Blank Bing
    </a>
    <br />
    <MoveToLink />
    <OpenLinkInNewWindow />
  </>
);

export default Links;
