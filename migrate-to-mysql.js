#!/usr/bin/env node
// 小黑窝 · 妖灵社区 —— JSON 数据迁移到 MySQL
// 用法: node migrate-to-mysql.js
// 说明: 把现有 JSON 文件（聊天室/论坛/同人/插件市场/SSO/聊天历史）写入 MySQL。
//       只迁移本地存在的文件；服务器上独有数据（如 yaoling-data）在服务器上执行本脚本即可。

const db = require('./db.js');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname);
const FILES = [
  'xiaoheiwo/chat/data/users.json',
  'xiaoheiwo/chat/data/rooms.json',
  'xiaoheiwo/chat/data/forum.json',
  'xiaoheiwo/chat/plugins/market-meta.json',
  'xiaoheiwo/fan/data/works.json',
  'xiaoheiwo/fan/data/comments.json',
  'xiaoheiwo/fan/data/interactions.json',
  'xiaoheiwo/fan/data/tags.json',
  'xiaoheiwo/fan/data/relations.json',
  'xiaoheiwo/fan/data/users.json'
];

// SSO 通行证数据位于 htdocs 上一级的 yaoling-data
const SSO_FILES = ['yaoling-users.json', 'yaoling-tokens.json', 'yaoling-sites.json'];

(async () => {
  await db.init();
  if (!db.isEnabled()) {
    console.error('MySQL 不可用，迁移终止（请检查 db.config.json 或环境变量）');
    process.exit(1);
  }
  let ok = 0, skip = 0;
  for (const rel of FILES) {
    const fp = path.join(ROOT, rel);
    if (!fs.existsSync(fp)) {
      console.log('跳过（本地不存在）:', rel);
      skip++;
      continue;
    }
    try {
      const data = JSON.parse(fs.readFileSync(fp, 'utf-8'));
      await db.saveNow(fp, data);
      console.log('已迁移:', rel);
      ok++;
    } catch (e) {
      console.error('迁移失败:', rel, e.message);
    }
  }
  // SSO 通行证数据
  const ssoDir = path.resolve(ROOT, '..', 'yaoling-data');
  for (const name of SSO_FILES) {
    const fp = path.join(ssoDir, name);
    if (!fs.existsSync(fp)) {
      console.log('跳过（本地不存在）:', name);
      skip++;
      continue;
    }
    try {
      const data = JSON.parse(fs.readFileSync(fp, 'utf-8'));
      await db.saveNow(fp, data);
      console.log('已迁移:', name);
      ok++;
    } catch (e) {
      console.error('迁移失败:', name, e.message);
    }
  }
  // 聊天历史（messages_*.json）
  const histDir = path.join(ROOT, 'xiaoheiwo', 'chat', 'old_data');
  if (fs.existsSync(histDir)) {
    for (const f of fs.readdirSync(histDir)) {
      if (!/^messages_.+\.json$/.test(f)) continue;
      const fp = path.join(histDir, f);
      try {
        const data = JSON.parse(fs.readFileSync(fp, 'utf-8'));
        await db.saveNow(fp, data);
        console.log('已迁移: chat/old_data/' + f);
        ok++;
      } catch (e) {
        console.error('历史迁移失败:', f, e.message);
      }
    }
  }
  await db.shutdown();
  console.log('迁移完成：' + ok + ' 个成功，' + skip + ' 个跳过');
})();
