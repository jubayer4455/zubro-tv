import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.zubrotv.app',
  appName: 'ZUBRO TV',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
    backgroundColor: '#07070a',
  },
  server: { androidScheme: 'http', cleartext: true },
  plugins: {
    CapacitorHttp: { enabled: true },
    CapacitorUpdater: { autoUpdate: false, appReadyTimeout: 15000, autoDeleteFailed: true, autoDeletePrevious: true, resetWhenUpdate: true },
  },
};

export default config;
