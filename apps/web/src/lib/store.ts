import { create } from 'zustand';
import type { Channel, Row, ServerEntry, Title } from '@janala/core';

export interface Progress {
  pos: number;
  dur: number;
  at: number;
  label?: string;
}

interface State {
  ready: boolean;
  servers: ServerEntry[];
  catalog: Title[];
  rows: Row[];
  channels: Channel[];
  scan: { active: boolean; server?: string; items: number };
  isp?: string;
  discovery?: { active: boolean; done: number; total: number; found: number };
  nativeUpdate?: { url: string; kind: 'android' | 'pc' };
  uiUpdateReady?: boolean;
  progress: Record<string, Progress>;
  toast?: { text: string; kind?: 'ok' | 'err'; id: number };
}

export const useStore = create<State>(() => ({
  ready: false,
  servers: [],
  catalog: [],
  rows: [],
  channels: [],
  scan: { active: false, items: 0 },
  progress: {},
}));

export function toast(text: string, kind: 'ok' | 'err' = 'ok') {
  const id = Date.now();
  useStore.setState({ toast: { text, kind, id } });
  setTimeout(() => {
    if (useStore.getState().toast?.id === id) useStore.setState({ toast: undefined });
  }, 3500);
}
