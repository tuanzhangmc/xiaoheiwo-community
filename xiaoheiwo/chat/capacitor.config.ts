import type { CapacitorConfig } from '@capacitor/cli';

// 直接把 WebView 指向线上站点，避免本地资源路径与线上绝对路径 (/xiaoheiwo/chat/...)
// 在 capacitor://localhost/ 下失配的问题。APK 相当于装了壳的网站客户端。
const config: CapacitorConfig = {
    appId: 'cn.xiaoheiwo.chat',
    appName: '小黑窝聊天室',
    webDir: 'www',
    backgroundColor: '#F5F5F5',
    server: {
        url: 'https://xiaoheiwo.cn/xiaoheiwo/chat',
        androidScheme: 'https',
        iosScheme: 'https',
        cleartext: false
    },
    android: {
        allowMixedContent: false,
        backgroundColor: '#F5F5F5'
    }
};

export default config;
