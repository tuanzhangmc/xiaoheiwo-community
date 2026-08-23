"""
HTML 转 CTPARK 插件工具
将 HTML 文件转换为小黑聊天室的 .ctpark 单文件插件格式
"""

import tkinter as tk
from tkinter import ttk, filedialog, messagebox, scrolledtext
import json
import re
import os
from html.parser import HTMLParser


# 概念说明（供小白参考）
CONCEPT_HELP = """【插件结构概念说明】

一个 .ctpark 插件由以下部分组成：

1. 基本信息
   - 插件 ID：唯一标识，英文+连字符，如 my-plugin
   - 插件名称：显示给用户的中文名
   - 版本号：如 1.0.0
   - 作者 / 描述：可选

2. UI 入口配置（决定按钮出现在哪里、长什么样）
   - 入口类型(entry)：button=按钮 / panel=插件中心列表项
   - 挂载位置(mount)：按钮放在界面的哪个位置（见下）
   - 显示文字(label)：按钮上的文字
   - 图标(icon)：Font Awesome 图标 class
   - 动作函数(action)：点击按钮时执行的 JS 函数名

3. 挂载位置图解：
   ┌──────────────────────────────────────────┐
   │  [导航栏]                    [按钮]← toolbar   │
   ├──────────┬───────────────────────┬───────┤
   │ sidebar  │                       │       │
   │ [按钮]   │                       │       │
   │ [按钮]   │     聊天消息区        │       │
   │          │                       │       │
   │          ├───────────────────────┤       │
   │          │ [输入框] [按钮]← input-toolbar │
   │          │                       │  [悬浮] ← floating
   └──────────┴───────────────────────┴───────┘

   - toolbar:       导航栏右侧（适合常用功能）
   - sidebar:       左侧边栏（适合分类列表）
   - floating:      右下角悬浮球（可拖动，适合主入口）
   - input-toolbar: 消息输入栏旁（适合消息相关功能）
   - panel:         插件中心列表（不创建按钮）
   - context-menu:  右键菜单项

4. 权限声明
   声明插件需要用到的能力，未声明的权限对应的 ctx API 不可用。
"""

MOUNT_DESCRIPTIONS = {
    'toolbar': '导航栏右侧（顶部蓝条上的图标按钮，适合常用功能）',
    'sidebar': '左侧边栏（垂直排列，显示图标+文字）',
    'floating': '右下角悬浮球（可拖动，适合作为插件主入口）',
    'panel': '插件中心列表项（不创建独立按钮，在插件中心显示）',
    'context-menu': '右键菜单项（用户右键消息时出现）',
    'input-toolbar': '消息输入框旁边（适合消息相关功能）',
}

ENTRY_DESCRIPTIONS = {
    'button': '按钮形式：创建一个可点击的按钮',
    'panel': '面板形式：在插件中心显示为列表项，不创建按钮',
}


class HTMLCodeExtractor(HTMLParser):
    """从 HTML 中提取 style 和 script 内容"""

    def __init__(self):
        super().__init__()
        self.css_parts = []
        self.js_parts = []
        self._in_style = False
        self._in_script = False

    def handle_starttag(self, tag, attrs):
        if tag == 'style':
            self._in_style = True
        elif tag == 'script' and 'src' not in dict(attrs):
            self._in_script = True

    def handle_endtag(self, tag):
        if tag == 'style':
            self._in_style = False
        elif tag == 'script':
            self._in_script = False

    def handle_data(self, data):
        if self._in_style and data.strip():
            self.css_parts.append(data.strip())
        elif self._in_script and data.strip():
            self.js_parts.append(data.strip())


def extract_from_html(html_content):
    """从 HTML 内容中提取 CSS、JS 和 Body HTML"""
    parser = HTMLCodeExtractor()
    try:
        parser.feed(html_content)
    except Exception:
        pass

    css = '\n\n'.join(parser.css_parts)

    body_match = re.search(r'<body[^>]*>(.*?)</body>', html_content, re.DOTALL | re.IGNORECASE)
    body_html = body_match.group(1).strip() if body_match else ''

    # 移除 body 中的 script 和 style 标签
    body_html = re.sub(r'<script\b[^>]*>.*?</script>', '', body_html, flags=re.DOTALL | re.IGNORECASE)
    body_html = re.sub(r'<style\b[^>]*>.*?</style>', '', body_html, flags=re.DOTALL | re.IGNORECASE)
    body_html = body_html.strip()

    js = '\n\n'.join(parser.js_parts)

    return css, js, body_html


def sanitize_id(name):
    """将名称转换为合法的插件 ID"""
    s = re.sub(r'[^\w\s-]', '', name.lower().strip())
    s = re.sub(r'[\s_]+', '-', s)
    return s.strip('-') or 'my-plugin'


class Html2CtparkApp:
    def __init__(self, root):
        self.root = root
        self.root.title("HTML 转 CTPARK 插件工具 v2")
        self.root.geometry("1200x800")
        self.root.minsize(1000, 650)

        self._build_ui()

    def _build_ui(self):
        # 顶部工具栏
        toolbar = ttk.Frame(self.root, padding="8 6")
        toolbar.pack(fill=tk.X)

        ttk.Button(toolbar, text="📂 导入 HTML", command=self.import_html).pack(side=tk.LEFT, padx=4)
        ttk.Button(toolbar, text="💾 导出 .ctpark", command=self.export_ctpark).pack(side=tk.LEFT, padx=4)
        ttk.Button(toolbar, text="📋 导入已有 .ctpark", command=self.import_ctpark).pack(side=tk.LEFT, padx=4)
        ttk.Separator(toolbar, orient=tk.VERTICAL).pack(side=tk.LEFT, fill=tk.Y, padx=8)
        ttk.Button(toolbar, text="👁 可视化预览", command=self.show_visual_preview).pack(side=tk.LEFT, padx=4)
        ttk.Button(toolbar, text="🔍 预览 JSON", command=self.preview_json).pack(side=tk.LEFT, padx=4)
        ttk.Button(toolbar, text="❓ 概念帮助", command=self.show_help).pack(side=tk.LEFT, padx=4)

        # 主区域：左右分栏
        main_paned = ttk.PanedWindow(self.root, orient=tk.HORIZONTAL)
        main_paned.pack(fill=tk.BOTH, expand=True, padx=8, pady=(0, 8))

        left_frame = ttk.Frame(main_paned)
        main_paned.add(left_frame, weight=1)

        right_frame = ttk.Frame(main_paned)
        main_paned.add(right_frame, weight=2)

        # ========== 左侧 ==========
        # 用 Canvas+Scrollbar 让左侧可滚动
        left_canvas = tk.Canvas(left_frame, highlightthickness=0)
        left_scroll = ttk.Scrollbar(left_frame, orient=tk.VERTICAL, command=left_canvas.yview)
        left_inner = ttk.Frame(left_canvas)

        left_inner.bind(
            "<Configure>",
            lambda e: left_canvas.configure(scrollregion=left_canvas.bbox("all"))
        )
        left_canvas.create_window((0, 0), window=left_inner, anchor="nw")
        left_canvas.configure(yscrollcommand=left_scroll.set)

        left_canvas.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        left_scroll.pack(side=tk.RIGHT, fill=tk.Y)

        # 鼠标滚轮支持
        def _on_mousewheel(event):
            left_canvas.yview_scroll(int(-1 * (event.delta / 120)), "units")
        left_canvas.bind_all("<MouseWheel>", _on_mousewheel)
        left_canvas.bind('<Enter>', lambda e: left_canvas.bind_all('<MouseWheel>', _on_mousewheel))
        left_canvas.bind('<Leave>', lambda e: left_canvas.unbind_all('<MouseWheel>'))

        # --- 基本信息 ---
        info_frame = ttk.LabelFrame(left_inner, text="📝 基本信息（必填）", padding="10")
        info_frame.pack(fill=tk.X, pady=(0, 8))

        self.entries = {}
        fields = [
            ('id', '插件 ID', 'my-plugin', '英文+连字符，唯一标识，如 hello-world'),
            ('name', '插件名称', '我的插件', '显示给用户的中文名称'),
            ('version', '版本号', '1.0.0', '语义化版本号，如 1.0.0'),
            ('author', '作者', '', '你的名字（可选）'),
            ('description', '描述', '这是一个插件', '一句话介绍插件功能（可选）'),
        ]

        for i, (key, label, default, hint) in enumerate(fields):
            ttk.Label(info_frame, text=label + ":", font=('', 9, 'bold')).grid(
                row=i * 2, column=0, sticky=tk.W, pady=(3, 0), padx=(0, 8))
            entry = ttk.Entry(info_frame)
            entry.insert(0, default)
            entry.grid(row=i * 2, column=1, sticky=tk.EW, pady=(3, 0))
            self.entries[key] = entry
            ttk.Label(info_frame, text=hint, foreground="#888", font=('', 8)).grid(
                row=i * 2 + 1, column=1, sticky=tk.W, pady=(0, 4))

        info_frame.columnconfigure(1, weight=1)

        # --- UI 入口配置 ---
        ui_frame = ttk.LabelFrame(left_inner, text="🎯 UI 入口配置（按钮放在哪、长什么样）", padding="10")
        ui_frame.pack(fill=tk.X, pady=(0, 8))

        self.ui_vars = {}

        # 入口类型
        ttk.Label(ui_frame, text="入口类型:", font=('', 9, 'bold')).grid(
            row=0, column=0, sticky=tk.W, pady=(3, 0), padx=(0, 8))
        entry_type = ttk.Combobox(ui_frame, values=["button", "panel"], state="readonly", width=18)
        entry_type.set("button")
        entry_type.grid(row=0, column=1, sticky=tk.EW, pady=(3, 0))
        self.ui_vars['entry'] = entry_type
        self.entry_desc_label = ttk.Label(ui_frame, text=ENTRY_DESCRIPTIONS['button'],
                                          foreground="#0066cc", font=('', 8), wraplength=280, justify=tk.LEFT)
        self.entry_desc_label.grid(row=1, column=1, sticky=tk.W, pady=(0, 4))
        entry_type.bind('<<ComboboxSelected>>', lambda e: self.entry_desc_label.config(
            text=ENTRY_DESCRIPTIONS.get(entry_type.get(), '')))

        # 挂载位置
        ttk.Label(ui_frame, text="挂载位置:", font=('', 9, 'bold')).grid(
            row=2, column=0, sticky=tk.W, pady=(3, 0), padx=(0, 8))
        mount = ttk.Combobox(ui_frame, values=[
            "floating", "toolbar", "sidebar", "input-toolbar", "panel", "context-menu"
        ], state="readonly", width=18)
        mount.set("floating")
        mount.grid(row=2, column=1, sticky=tk.EW, pady=(3, 0))
        self.ui_vars['mount'] = mount
        self.mount_desc_label = ttk.Label(ui_frame, text=MOUNT_DESCRIPTIONS['floating'],
                                          foreground="#0066cc", font=('', 8), wraplength=280, justify=tk.LEFT)
        self.mount_desc_label.grid(row=3, column=1, sticky=tk.W, pady=(0, 4))
        mount.bind('<<ComboboxSelected>>', lambda e: self.mount_desc_label.config(
            text=MOUNT_DESCRIPTIONS.get(mount.get(), '')))

        # 显示文字
        ttk.Label(ui_frame, text="显示文字:", font=('', 9, 'bold')).grid(
            row=4, column=0, sticky=tk.W, pady=(3, 0), padx=(0, 8))
        label = ttk.Entry(ui_frame)
        label.insert(0, "我的插件")
        label.grid(row=4, column=1, sticky=tk.EW, pady=(3, 0))
        self.ui_vars['label'] = label
        ttk.Label(ui_frame, text="按钮上显示的文字（toolbar/floating 只显示图标）",
                  foreground="#888", font=('', 8)).grid(row=5, column=1, sticky=tk.W, pady=(0, 4))

        # 图标
        ttk.Label(ui_frame, text="图标 class:", font=('', 9, 'bold')).grid(
            row=6, column=0, sticky=tk.W, pady=(3, 0), padx=(0, 8))
        icon = ttk.Entry(ui_frame)
        icon.insert(0, "fas fa-puzzle-piece")
        icon.grid(row=6, column=1, sticky=tk.EW, pady=(3, 0))
        self.ui_vars['icon'] = icon
        ttk.Label(ui_frame, text="Font Awesome 图标类名，如 fas fa-clock（访问 fontawesome.com 查找）",
                  foreground="#888", font=('', 8)).grid(row=7, column=1, sticky=tk.W, pady=(0, 4))

        # 动作函数
        ttk.Label(ui_frame, text="动作函数名:", font=('', 9, 'bold')).grid(
            row=8, column=0, sticky=tk.W, pady=(3, 0), padx=(0, 8))
        action = ttk.Entry(ui_frame)
        action.insert(0, "openMyPlugin")
        action.grid(row=8, column=1, sticky=tk.EW, pady=(3, 0))
        self.ui_vars['action'] = action
        ttk.Label(ui_frame, text="点击按钮时执行的 JS 函数名，必须在 JS 中定义为 window.函数名",
                  foreground="#888", font=('', 8)).grid(row=9, column=1, sticky=tk.W, pady=(0, 4))

        # 同步 action 到 JS 模板的提示
        sync_btn = ttk.Button(ui_frame, text="🔄 同步函数名到 JS 模板", command=self.sync_action_to_js)
        sync_btn.grid(row=10, column=1, sticky=tk.W, pady=(4, 0))

        ui_frame.columnconfigure(1, weight=1)

        # --- 权限配置 ---
        perm_frame = ttk.LabelFrame(left_inner, text="🔐 权限声明（需要用到的能力）", padding="10")
        perm_frame.pack(fill=tk.X, pady=(0, 8))

        self.perm_vars = {}
        perms = [
            ('storage', '本地存储', '读写 localStorage（保存设置/数据）'),
            ('clipboard', '剪贴板', '读写系统剪贴板'),
            ('audio', '音频播放', '播放提示音等'),
            ('theme', '主题信息', '获取/监听深色浅色主题'),
            ('interplugin', '插件间通信', '与其他插件互发消息'),
            ('timers', '定时器', '使用 setTimeout/setInterval（自动清理）'),
            ('dom', 'DOM 操作', '获取挂载点容器'),
            ('network', '网络请求', '使用 ctx.fetch 发起 HTTP 请求'),
        ]

        for i, (key, label, hint) in enumerate(perms):
            var = tk.BooleanVar(value=False)
            chk = ttk.Checkbutton(perm_frame, text=label, variable=var)
            chk.grid(row=i, column=0, sticky=tk.W, padx=4, pady=1)
            ttk.Label(perm_frame, text=hint, foreground="#888", font=('', 8)).grid(
                row=i, column=1, sticky=tk.W, padx=4, pady=1)
            self.perm_vars[key] = var

        perm_frame.columnconfigure(1, weight=1)

        # ========== 右侧：代码编辑 ==========
        code_notebook = ttk.Notebook(right_frame)
        code_notebook.pack(fill=tk.BOTH, expand=True)

        # JS（放第一个，最重要）
        js_frame = ttk.Frame(code_notebook)
        code_notebook.add(js_frame, text="⚡ JavaScript（插件逻辑）")
        js_template = '''/* ============================================================
 * {name} 插件主脚本
 * ============================================================ */

/**
 * 插件入口函数（点击按钮时执行）
 * 函数名必须与 UI 配置的 action 一致！
 * @param {Object} ctx 插件上下文，提供各种 API
 */
window.openMyPlugin = function(ctx) {{
    // 方式一：打开全屏模态框（遮罩整个页面）
    // ctx.openModal(buildDom());

    // 方式二：打开悬浮小卡片窗（可拖动，不遮罩页面）
    ctx.openFloatingCard({{
        title: '{name}',
        width: 320,
        height: 240,
        content: '<p style="text-align:center;padding:20px;">Hello World！</p>',
        closable: true
    }});

    // 方式三：只弹一个提示
    // ctx.showToast('插件已加载！', 'success');

    // 方式四：发送一条聊天消息
    // ctx.sendMessage('这是插件发的消息');
}};
'''
        name_default = '我的插件'
        self.js_text = self._make_code_editor(js_frame, js_template.format(name=name_default))

        # CSS
        css_frame = ttk.Frame(code_notebook)
        code_notebook.add(css_frame, text="🎨 CSS（样式）")
        self.css_text = self._make_code_editor(css_frame, "/* 插件样式，建议加前缀避免冲突 */\n.my-plugin-box {\n    padding: 12px;\n}\n")

        # HTML (body)
        html_frame = ttk.Frame(code_notebook)
        code_notebook.add(html_frame, text="📄 HTML（参考）")
        self.html_text = self._make_code_editor(html_frame,
            "<!-- HTML 内容仅作参考，实际 UI 通常在 JS 中动态创建 -->\n")

        # 底部状态栏
        self.status_var = tk.StringVar(value="就绪 — 填写左侧信息，在右侧编写代码，然后导出")
        status_bar = ttk.Label(self.root, textvariable=self.status_var, anchor=tk.W,
                               relief=tk.SUNKEN, padding="6 2")
        status_bar.pack(fill=tk.X, side=tk.BOTTOM)

    def _make_code_editor(self, parent, default_text):
        frame = ttk.Frame(parent)
        frame.pack(fill=tk.BOTH, expand=True)

        tb = ttk.Frame(frame)
        tb.pack(fill=tk.X, padx=4, pady=2)

        def copy_all():
            self.root.clipboard_clear()
            self.root.clipboard_append(text.get("1.0", tk.END))
            self._set_status("已复制全部内容")

        ttk.Button(tb, text="📋 复制全部", command=copy_all).pack(side=tk.RIGHT, padx=2)

        def clear_all():
            if messagebox.askyesno("确认", "确定清空全部内容？"):
                text.delete("1.0", tk.END)

        ttk.Button(tb, text="🗑 清空", command=clear_all).pack(side=tk.RIGHT, padx=2)

        text = scrolledtext.ScrolledText(
            frame, wrap=tk.NONE, font=("Consolas", 10), undo=True)
        text.pack(fill=tk.BOTH, expand=True, padx=4, pady=(0, 4))
        text.insert("1.0", default_text)
        return text

    def _set_status(self, msg):
        self.status_var.set(msg)
        self.root.after(3000, lambda: self.status_var.set("就绪"))

    def sync_action_to_js(self):
        """把 action 函数名同步到 JS 模板，避免命名不匹配"""
        action_name = self.ui_vars['action'].get().strip()
        if not action_name:
            messagebox.showwarning("提示", "请先填写动作函数名")
            return

        js = self.js_text.get("1.0", tk.END).strip()
        # 查找 window.xxx = function 模式并替换
        pattern = r'window\.\w+\s*=\s*function'
        if re.search(pattern, js):
            new_js = re.sub(pattern, f'window.{action_name} = function', js, count=1)
            self.js_text.delete("1.0", tk.END)
            self.js_text.insert("1.0", new_js)
            self._set_status(f"已同步函数名: {action_name}")
            messagebox.showinfo("同步成功", f"JS 入口函数已更新为: window.{action_name}")
        else:
            # 在开头插入
            insert_code = f"window.{action_name} = function(ctx) {{\n    // 在这里写你的代码\n    ctx.showToast('Hello!', 'success');\n}};\n\n"
            self.js_text.insert("1.0", insert_code)
            self._set_status(f"已插入函数: {action_name}")
            messagebox.showinfo("已插入", f"JS 中未找到入口函数，已在开头插入: window.{action_name}")

    def show_help(self):
        win = tk.Toplevel(self.root)
        win.title("概念帮助")
        win.geometry("650x600")

        text = scrolledtext.ScrolledText(win, wrap=tk.WORD, font=('微软雅黑', 10), padx=12, pady=12)
        text.pack(fill=tk.BOTH, expand=True)
        text.insert("1.0", CONCEPT_HELP)
        text.configure(state=tk.DISABLED)

    def show_visual_preview(self):
        """可视化预览：模拟聊天室界面，显示按钮位置"""
        win = tk.Toplevel(self.root)
        win.title("可视化预览 — 按钮位置展示")
        win.geometry("900x650")
        win.configure(bg='#f0f0f0')

        mount = self.ui_vars['mount'].get()
        label = self.ui_vars['label'].get() or '插件'
        icon = self.ui_vars['icon'].get() or 'fas fa-puzzle-piece'
        name = self.entries['name'].get() or '我的插件'

        # 说明栏
        desc = MOUNT_DESCRIPTIONS.get(mount, '')
        info = ttk.Frame(win, padding=8)
        info.pack(fill=tk.X)
        ttk.Label(info, text=f"📌 当前挂载位置: {mount}", font=('', 11, 'bold')).pack(anchor=tk.W)
        ttk.Label(info, text=desc, foreground="#0066cc").pack(anchor=tk.W)

        # 模拟界面容器
        mock = tk.Frame(win, bg='#ffffff', bd=1, relief=tk.SOLID)
        mock.pack(fill=tk.BOTH, expand=True, padx=12, pady=(0, 12))

        # 导航栏
        navbar = tk.Frame(mock, bg='#4a90d9', height=50)
        navbar.pack(fill=tk.X)
        tk.Label(navbar, text="💬 小黑聊天室", bg='#4a90d9', fg='white',
                 font=('', 12, 'bold')).pack(side=tk.LEFT, padx=12, pady=12)
        tk.Label(navbar, text="👤 用户", bg='#4a90d9', fg='white').pack(side=tk.RIGHT, padx=8)
        tk.Label(navbar, text="⚙️", bg='#4a90d9', fg='white', font=('', 14)).pack(side=tk.RIGHT, padx=8)

        # toolbar 按钮放这里
        if mount == 'toolbar':
            btn = tk.Button(navbar, text=f"🎯 {label}", bg='rgba(255,255,255,0.2)',
                            fg='white', relief=tk.FLAT, font=('', 10),
                            highlightthickness=2, highlightbackground='#ffeb3b')
            btn.pack(side=tk.RIGHT, padx=4, pady=8)
            tk.Label(navbar, text="← 你的按钮在这里", bg='#4a90d9', fg='#ffeb3b',
                     font=('', 9, 'bold')).pack(side=tk.RIGHT)

        # 主体区域
        body = tk.Frame(mock, bg='#ffffff')
        body.pack(fill=tk.BOTH, expand=True)

        # 左侧边栏
        sidebar = tk.Frame(body, bg='#f8f9fa', width=180)
        sidebar.pack(side=tk.LEFT, fill=tk.Y)
        sidebar.pack_propagate(False)
        tk.Label(sidebar, text="在线用户", bg='#f8f9fa', font=('', 9, 'bold')).pack(anchor=tk.W, padx=12, pady=(10, 5))
        for u in ['用户A', '用户B', '用户C']:
            tk.Label(sidebar, text="● " + u, bg='#f8f9fa', fg='#666').pack(anchor=tk.W, padx=12)

        # sidebar 按钮放这里
        if mount == 'sidebar':
            sep = tk.Frame(sidebar, height=1, bg='#ddd')
            sep.pack(fill=tk.X, padx=8, pady=8)
            btn = tk.Button(sidebar, text=f"🎯 {label}", bg='#e3f2fd', fg='#4a90d9',
                            relief=tk.FLAT, font=('', 10),
                            highlightthickness=2, highlightbackground='#ffeb3b')
            btn.pack(fill=tk.X, padx=8, pady=2)
            tk.Label(sidebar, text="↑ 你的按钮", bg='#f8f9fa', fg='#ffeb3b',
                     font=('', 8, 'bold')).pack(anchor=tk.W, padx=12)

        # 聊天区
        chat = tk.Frame(body, bg='#ffffff')
        chat.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        for msg in ['[用户A]: 你好！', '[用户B]: 今天天气不错', '[用户A]: 是啊']:
            tk.Label(chat, text=msg, bg='#ffffff', fg='#333', anchor=tk.W).pack(anchor=tk.W, padx=16, pady=2)

        # 输入栏
        input_bar = tk.Frame(chat, bg='#f0f0f0', height=44)
        input_bar.pack(fill=tk.X, side=tk.BOTTOM)
        tk.Label(input_bar, text="输入消息...", bg='white', relief=tk.FLAT,
                 font=('', 10)).pack(side=tk.LEFT, padx=8, pady=8)
        tk.Button(input_bar, text="发送", bg='#4a90d9', fg='white',
                  relief=tk.FLAT).pack(side=tk.RIGHT, padx=8, pady=6)

        # input-toolbar 按钮放这里
        if mount == 'input-toolbar':
            btn = tk.Button(input_bar, text=f"🎯", bg='#e3f2fd', fg='#4a90d9',
                            relief=tk.FLAT, font=('', 12),
                            highlightthickness=2, highlightbackground='#ffeb3b')
            btn.pack(side=tk.RIGHT, padx=4, pady=6)
            tk.Label(input_bar, text="↑你的按钮", bg='#f0f0f0', fg='#ffeb3b',
                     font=('', 8, 'bold')).pack(side=tk.RIGHT)

        # floating 悬浮球
        if mount == 'floating':
            floating = tk.Button(mock, text="🎯", bg='#4a90d9', fg='white',
                                 width=3, height=2, relief=tk.RAISED, font=('', 16),
                                 highlightthickness=3, highlightbackground='#ffeb3b',
                                 cursor='hand2')
            floating.place(relx=0.85, rely=0.78)
            tip = tk.Label(mock, text="← 你的悬浮球\n   (可拖动)", fg='#ffeb3b',
                           bg='#ffffff', font=('', 9, 'bold'))
            tip.place(relx=0.7, rely=0.72)

            # 让悬浮球可拖动（演示用）
            def _drag_start(e):
                floating._dx = e.x
                floating._dy = e.y
            def _drag_move(e):
                x = floating.winfo_x() + e.x - floating._dx
                y = floating.winfo_y() + e.y - floating._dy
                floating.place(x=x, y=y)
            floating.bind('<Button-1>', _drag_start)
            floating.bind('<B1-Motion>', _drag_move)

        # panel / context-menu 提示
        if mount == 'panel':
            tk.Label(mock, text="💡 你的插件会显示在「插件中心」列表中，不会创建独立按钮",
                     bg='#fff3cd', fg='#856404', font=('', 10), padx=12, pady=8).pack(side=tk.BOTTOM, fill=tk.X)
        elif mount == 'context-menu':
            tk.Label(mock, text="💡 你的插件会出现在消息右键菜单中，用户右键消息时可见",
                     bg='#fff3cd', fg='#856404', font=('', 10), padx=12, pady=8).pack(side=tk.BOTTOM, fill=tk.X)

        # 底部按钮
        bottom = ttk.Frame(win, padding=8)
        bottom.pack(fill=tk.X)
        ttk.Button(bottom, text="关闭", command=win.destroy).pack(side=tk.RIGHT)

    def import_html(self):
        file_path = filedialog.askopenfilename(
            title="选择 HTML 文件",
            filetypes=[("HTML 文件", "*.html *.htm"), ("所有文件", "*.*")]
        )
        if not file_path:
            return

        try:
            with open(file_path, 'r', encoding='utf-8') as f:
                content = f.read()

            css, js, body_html = extract_from_html(content)

            filename = os.path.splitext(os.path.basename(file_path))[0]
            self.entries['id'].delete(0, tk.END)
            self.entries['id'].insert(0, sanitize_id(filename))
            self.entries['name'].delete(0, tk.END)
            self.entries['name'].insert(0, filename)
            self.ui_vars['label'].delete(0, tk.END)
            self.ui_vars['label'].insert(0, filename)

            if body_html:
                self.html_text.delete("1.0", tk.END)
                self.html_text.insert("1.0", body_html)
            if css:
                self.css_text.delete("1.0", tk.END)
                self.css_text.insert("1.0", css)
            if js:
                self.js_text.delete("1.0", tk.END)
                self.js_text.insert("1.0", js)

            self._set_status(f"已导入: {os.path.basename(file_path)}")
            messagebox.showinfo("导入成功",
                                f"已提取：\n- HTML: {len(body_html)} 字\n- CSS: {len(css)} 字\n- JS: {len(js)} 字")
        except Exception as e:
            messagebox.showerror("导入失败", str(e))

    def import_ctpark(self):
        file_path = filedialog.askopenfilename(
            title="选择 .ctpark 文件",
            filetypes=[("CTPARK 插件", "*.ctpark"), ("JSON 文件", "*.json"), ("所有文件", "*.*")]
        )
        if not file_path:
            return

        try:
            with open(file_path, 'r', encoding='utf-8') as f:
                data = json.load(f)

            for key in ['id', 'name', 'version', 'author', 'description']:
                if key in data and self.entries.get(key):
                    self.entries[key].delete(0, tk.END)
                    self.entries[key].insert(0, str(data[key]))

            ui = data.get('ui', {})
            for key in ['entry', 'mount', 'label', 'icon', 'action']:
                if key in ui and self.ui_vars.get(key):
                    widget = self.ui_vars[key]
                    if isinstance(widget, ttk.Combobox):
                        widget.set(ui[key])
                    else:
                        widget.delete(0, tk.END)
                        widget.insert(0, ui[key])

            # 更新描述
            self.entry_desc_label.config(text=ENTRY_DESCRIPTIONS.get(self.ui_vars['entry'].get(), ''))
            self.mount_desc_label.config(text=MOUNT_DESCRIPTIONS.get(self.ui_vars['mount'].get(), ''))

            perms = data.get('permissions', [])
            for key, var in self.perm_vars.items():
                var.set(key in perms)

            if 'css' in data:
                self.css_text.delete("1.0", tk.END)
                self.css_text.insert("1.0", data['css'])
            if 'js' in data:
                self.js_text.delete("1.0", tk.END)
                self.js_text.insert("1.0", data['js'])

            self._set_status(f"已加载: {os.path.basename(file_path)}")
        except Exception as e:
            messagebox.showerror("加载失败", str(e))

    def _build_plugin_data(self):
        permissions = [k for k, v in self.perm_vars.items() if v.get()]

        ui = {}
        for key, widget in self.ui_vars.items():
            val = widget.get().strip() if hasattr(widget, 'get') else ''
            if val:
                ui[key] = val

        data = {
            'id': self.entries['id'].get().strip() or 'my-plugin',
            'name': self.entries['name'].get().strip() or '我的插件',
            'version': self.entries['version'].get().strip() or '1.0.0',
            'description': self.entries['description'].get().strip(),
            'author': self.entries['author'].get().strip(),
            'ui': ui if ui else None,
            'permissions': permissions,
            'css': self.css_text.get("1.0", tk.END).strip(),
            'js': self.js_text.get("1.0", tk.END).strip(),
        }
        return data

    def preview_json(self):
        data = self._build_plugin_data()
        json_str = json.dumps(data, indent=2, ensure_ascii=False)

        win = tk.Toplevel(self.root)
        win.title("JSON 预览")
        win.geometry("700x550")

        tb = ttk.Frame(win, padding=6)
        tb.pack(fill=tk.X)

        def copy_json():
            win.clipboard_clear()
            win.clipboard_append(text.get("1.0", tk.END))
            self._set_status("JSON 已复制")

        ttk.Button(tb, text="📋 复制全部", command=copy_json).pack(side=tk.RIGHT)

        text = scrolledtext.ScrolledText(win, wrap=tk.NONE, font=("Consolas", 10))
        text.pack(fill=tk.BOTH, expand=True, padx=6, pady=(0, 6))
        text.insert("1.0", json_str)

    def export_ctpark(self):
        data = self._build_plugin_data()

        if not data['id']:
            messagebox.showwarning("提示", "请填写插件 ID")
            return

        # 检查 action 与 JS 是否匹配
        action = data.get('ui', {}).get('action', '')
        js = data.get('js', '')
        if action and js:
            if f'window.{action}' not in js:
                if not messagebox.askyesno("警告",
                    f"JS 代码中未找到 window.{action} 函数定义！\n"
                    f"点击按钮时将无法执行。\n\n"
                    f"是否仍然导出？（建议点击「否」后使用「同步函数名到 JS 模板」按钮）"):
                    return

        if not data['js']:
            if not messagebox.askyesno("确认", "JS 代码为空，是否继续导出？"):
                return

        default_name = data['id'] + '.ctpark'
        file_path = filedialog.asksaveasfilename(
            title="导出 CTPARK 插件",
            defaultextension=".ctpark",
            initialfile=default_name,
            filetypes=[("CTPARK 插件", "*.ctpark"), ("JSON 文件", "*.json"), ("所有文件", "*.*")]
        )
        if not file_path:
            return

        try:
            json_str = json.dumps(data, indent=2, ensure_ascii=False)
            with open(file_path, 'w', encoding='utf-8') as f:
                f.write(json_str)
            self._set_status(f"已导出: {os.path.basename(file_path)}")
            messagebox.showinfo("导出成功",
                                f"插件已导出到：\n{file_path}\n\n大小: {len(json_str)} 字节\n\n"
                                f"安装方法：聊天室 → 插件中心 → 上传插件")
        except Exception as e:
            messagebox.showerror("导出失败", str(e))


def main():
    root = tk.Tk()
    try:
        style = ttk.Style()
        if 'vista' in style.theme_names():
            style.theme_use('vista')
        elif 'clam' in style.theme_names():
            style.theme_use('clam')
    except Exception:
        pass

    app = Html2CtparkApp(root)
    root.mainloop()


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        # 双击运行时报错时暂停，让用户能看到错误信息
        import traceback
        traceback.print_exc()
        try:
            from tkinter import messagebox as _mb
            _mb.showerror('启动失败', f'{type(e).__name__}: {e}\n\n请确认已安装 Python 3.7+')
        except Exception:
            pass
        input('\n按回车键退出...')
