export const APP_VERSION: string = (import.meta.env.VITE_APP_VERSION as string) || 'dev';
export const UPDATE_BASE = 'https://zubro-tv.vercel.app';

export function vnum(v?: string): number {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v ?? '');
  return m ? Number(m[1]) * 1e8 + Number(m[2]) * 1e5 + Number(m[3]) : 0;
}

export interface VersionInfo {
  version: string;
  minHub: number;
  minNative: number;
  hub: { level: number; url: string };
  android: { level: number; url: string };
  notes?: string;
}
