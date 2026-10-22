// 一键打包 APK：
//   0) 拷贝前端资源到 www/（capacitor.config.ts 的 webDir 指向它）
//   1) 若 android/ 平台不存在，自动 cap add android
//   2) cap sync
//   3) Gradle 构建 APK
//
// 用法：
//   npm run build:apk          → debug APK（首次推荐）
//   npm run build:apk:release  → release APK（需要 keystore）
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
const ANDROID_DIR = path.join(ROOT, 'android');
const capCli = path.join(ROOT, 'node_modules', '.bin', 'cap');

const buildType = (process.argv.includes('release') || process.env.APK_TYPE === 'release') ? 'release' : 'debug';

// 需要拷贝到 www/ 的顶层条目（白名单）
const INCLUDE = new Set([
    'index.html',
    'css',
    'js',
    'assets',
    'plugins',
    'emoji-system.js',
    'sso-auto-login.js',
    'sw.js',
    'manifest.json',
    'ig-demo.html',
]);

const SIZE_LIMIT = 5 * 1024 * 1024;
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

function run(cmd, label) {
    console.log(`\n== ${label} ==`);
    execSync(cmd, { stdio: 'inherit', cwd: ROOT });
}

// --- 步骤 0：拷贝前端资源到 www/ ---
console.log('\n[1/4] 准备前端资源到 www/ ...');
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

// --- 步骤 1：确保 android 平台已添加 ---
console.log('\n[2/4] 检查 android 平台 ...');
if (!fs.existsSync(ANDROID_DIR)) {
    console.log('  android/ 不存在，执行 cap add android ...');
    run(`"${capCli}" add android`, '添加 Android 平台');
} else {
    console.log('  android/ 已存在，跳过添加');
}

// --- 步骤 2：同步 ---
console.log('\n[3/4] cap sync ...');
run(`"${capCli}" sync`, '同步 web 资源到 android 平台');

// --- 步骤 3：构建 ---
// 用 gradlew 直接跑 assemble，避开 `cap build` 在 debug 类型下
// 仍错误地要求 signing 配置的 CLI bug（Capacitor 7 已知问题）。
const gradlew = process.platform === 'win32'
    ? path.join(ANDROID_DIR, 'gradlew.bat')
    : path.join(ANDROID_DIR, 'gradlew');
const gradleTask = buildType === 'release' ? 'assembleRelease' : 'assembleDebug';

const apkRelPath = buildType === 'release'
    ? 'android/app/build/outputs/apk/release/app-release.apk'
    : 'android/app/build/outputs/apk/debug/app-debug.apk';

console.log(`\n[4/4] 构建 ${buildType} APK ...`);
run(`"${gradlew}" -p "${ANDROID_DIR}" ${gradleTask}`, `构建 ${buildType} APK`);

if (!fs.existsSync(apkRelPath)) {
    throw new Error(`APK 未找到: ${apkRelPath}`);
}
const sizeMB = (fs.statSync(apkRelPath).size / 1024 / 1024).toFixed(2);
console.log(`\n完成。APK 位置: ${apkRelPath}  (${sizeMB} MB)`);
