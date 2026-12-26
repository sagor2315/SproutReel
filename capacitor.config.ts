import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sproutreel.kids',
  appName: 'SproutReel',
  webDir: 'dist',
  backgroundColor: '#F7F9FC',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    backgroundColor: '#F7F9FC',
    allowMixedContent: false,
  },
};

export default config;
