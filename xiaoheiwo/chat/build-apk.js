// 一键打包 APK：先同步 web 资源到 android 平台，再触发 Gradle release 构建
// 使用：npm run build:apk
const { execSync } = require('child_process');
const path = require('path');

const capCli = path.join(process.cwd(), 'node_modules', '.bin', 'cap');

console.log('[1/2] 同步 web 资源到 Capacitor 平台 ...');
execSync(`"${capCli}" sync`, { stdio: 'inherit', cwd: process.cwd() });

console.log('[2/2] 构建 release APK ...');
execSync(`"${capCli}" build android -- --type=release`, { stdio: 'inherit', cwd: process.cwd() });

console.log('\n完成。APK 位置: android/app/build/outputs/apk/release/app-release.apk');
