export * from './types';
export * from './http';
export * from './net';
export * from './parse';
export * from './html';
export * from './detect';
export * from './catalog';
export * from './search';
export type { Connector, Resolved } from './connectors/base';
export { parseAutoindex } from './connectors/autoindex';
export { childrenOf } from './connectors/h5ai';
export { parseCards, relativeTime } from './connectors/cms';
export { parseFlixCards } from './connectors/flixhub';
export { parseM3U } from './connectors/live';
export { mediaServerLogin } from './connectors/media-server';

import { autoindex } from './connectors/autoindex';
import type { Connector } from './connectors/base';
import { cms } from './connectors/cms';
import { flixhub } from './connectors/flixhub';
import { h5ai } from './connectors/h5ai';
import { livetv, m3u } from './connectors/live';
import { mediaServer } from './connectors/media-server';
import { softin } from './connectors/softin';
import type { ServerKind } from './types';

export const connectors: Partial<Record<ServerKind, Connector>> = {
  h5ai,
  autoindex,
  cms,
  flixhub,
  softin,
  livetv,
  m3u,
  emby: mediaServer('emby'),
  jellyfin: mediaServer('jellyfin'),
};

export function connectorFor(kind: ServerKind): Connector | undefined {
  return connectors[kind];
}

export const isLiveKind = (k: ServerKind) => k === 'livetv' || k === 'm3u';
export * from './stremio';
