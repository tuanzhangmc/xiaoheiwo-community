// 一键打包 APK：
//   1) 拷贝前端资源到 www/（capacitor.config.ts 的 webDir 指向它）
//   2) cap sync 生成/更新 android 平台
//   3) Gradle 构建 release APK
// 使用：npm run build:apk
//
// 排除项（不进 APK）：
//   - 服务端 Node 文件 (websocket-server.js / node_modules / package*.json 等)
//   - android/ ios/ www/ 自身（Capacitor 平台产物）
//   - .git 及隐藏文件
//   - 巨型 zip / bak 等（避免用户插件市场的下载缓存被打包）
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const WWW = path.join(ROOT, 'www');
const capCli = path.join(ROOT, 'node_modules', '.bin', 'cap');

// 需要拷贝到 www/ 的顶层条目（白名单，避免把服务端代码/缓存塞进 APK）
const INCLUDE = new Set([
    'index.html',
    'css',
    'js',
    'assets',
    'plugins',          // 用户插件目录：只拷 ct/ml pack 和 manifest，见 SIZE_LIMIT
    'emoji-system.js',
    'sso-auto-login.js',
    'sw.js',
    'manifest.json',
    'ig-demo.html',     // 图片墙演示页（可选，体积很小）
]);

// 单个文件大于 5MB 的直接跳过（用户插件市场下载缓存常在这里）
const SIZE_LIMIT = 5 * 1024 * 1024;
// 扩展名黑名单
const EXT_BLACKLIST = new Set(['.zip', '.bak', '.log', '.tmp']);

function isExcludedFile(filePath) {
    const base = path.basename(filePath);
    if (base === '.git' || base === 'node_modules') return true;
    if (EXT_BLACKLIST.has(path.extname(base).toLowerCase())) return true;
    try {
        if (fs.statSync(filePath).size > SIZE_LIMIT) return true;
    } catch (e) {}
    return false;
}

function copyRecursive(srcDir, dstDir) {
    if (!fs.existsSync(dstDir)) fs.mkdirSync(dstDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
        const srcPath = path.join(srcDir, entry.name);
        const dstPath = path.join(dstDir, entry.name);
        if (isExcludedFile(srcPath)) {
            console.log(`  跳过: ${path.relative(ROOT, srcPath)}`);
            continue;
        }
        if (entry.isDirectory()) {
            copyRecursive(srcPath, dstPath);
        } else if (entry.isFile()) {
            fs.copyFileSync(srcPath, dstPath);
        }
    }
}

console.log('[0/2] 准备前端资源到 www/ ...');
if (fs.existsSync(WWW)) {
    fs.rmSync(WWW, { recursive: true, force: true });
}
fs.mkdirSync(WWW, { recursive: true });

for (const name of INCLUDE) {
    const srcPath = path.join(ROOT, name);
    const dstPath = path.join(WWW, name);
    if (!fs.existsSync(srcPath)) {
        console.warn(`  未找到，跳过: ${name}`);
        continue;
    }
    if (fs.statSync(srcPath).isDirectory()) {
        copyRecursive(srcPath, dstPath);
    } else {
        fs.copyFileSync(srcPath, dstPath);
    }
}
console.log(`  已写入 ${fs.readdirSync(WWW).length} 个顶层条目到 www/`);

console.log('[1/2] 同步 web 资源到 Capacitor 平台 ...');
execSync(`"${capCli}" sync`, { stdio: 'inherit', cwd: ROOT });

console.log('[2/2] 构建 release APK ...');
execSync(`"${capCli}" build android -- --type=release`, { stdio: 'inherit', cwd: ROOT });

console.log('\n完成。APK 位置: android/app/build/outputs/apk/release/app-release.apk');
