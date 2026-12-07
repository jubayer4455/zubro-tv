import { buildCatalog, buildRows, type Meta, type RawItem, type Row, type Title } from '@janala/core';

export interface WorkerReq {
  id: number;
  all: RawItem[];
  metas: [string, Meta][];
  opts: {
    trending: string[];
    continueKeys: string[];
    pin: string[];
    watched: string[];
  };
}

export interface WorkerRes {
  id: number;
  catalog: Title[];
  rows: Row[];
}

self.onmessage = (e: MessageEvent<WorkerReq>) => {
  const { id, all, metas, opts } = e.data;
  const known = new Map<string, Meta>(metas);
  const catalog = buildCatalog(all, known);
  const rows = buildRows(catalog, {
    trending: new Set(opts.trending),
    continueKeys: opts.continueKeys,
    pin: opts.pin,
    watched: opts.watched,
  });
  const res: WorkerRes = { id, catalog, rows };
  self.postMessage(res);
};
