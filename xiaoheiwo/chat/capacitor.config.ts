import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
    appId: 'cn.xiaoheiwo.chat',
    appName: '小黑窝聊天室',
    webDir: 'www',
    backgroundColor: '#F5F5F5',
    server: {
        androidScheme: 'https',
        iosScheme: 'https'
    },
    android: {
        allowMixedContent: false
    }
};

export default config;
