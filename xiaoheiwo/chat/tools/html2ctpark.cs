/*
 * HTML 转 CTPARK 插件工具（C# 版）
 * 将 HTML 文件转换为小黑聊天室的 .ctpark 单文件插件格式
 * 由 tools/html2ctpark.py 用 C# 还原，功能与脚本版相同
 * 编译（.NET Framework，Windows 自带运行时）：
 *   csc /target:winexe /codepage:65001 /win32manifest:app.manifest
 *       /reference:System.Windows.Forms.dll /reference:System.Drawing.dll
 *       /reference:System.Web.Extensions.dll html2ctpark.cs
 * 或使用 dotnet（.NET 8+，本仓库附带 html2ctpark-net8.csproj）。
 */
using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;
#if NET8_0_OR_GREATER
using System.Text.Json;
#else
using System.Web.Script.Serialization;
#endif

namespace Html2Ctpark
{
    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try
            {
                Application.Run(new MainForm());
            }
            catch (Exception ex)
            {
                MessageBox.Show("启动失败: " + ex.GetType().Name + ": " + ex.Message +
                    "\n\n请确认系统已安装 .NET Framework 4.x", "错误",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }

    /* 概念说明 */
    internal static class ConceptHelp
    {
        public const string Text =
            "【插件结构概念说明】\r\n\r\n" +
            "一个 .ctpark 插件由以下部分组成：\r\n\r\n" +
            "1. 基本信息\r\n" +
            "   - 插件 ID：唯一标识，英文+连字符，如 my-plugin\r\n" +
            "   - 插件名称：显示给用户的中文名\r\n" +
            "   - 版本号：如 1.0.0\r\n" +
            "   - 作者 / 描述：可选\r\n\r\n" +
            "2. UI 入口配置（决定按钮出现在哪里、长什么样）\r\n" +
            "   - 入口类型(entry)：button=按钮 / panel=插件中心列表项\r\n" +
            "   - 挂载位置(mount)：按钮放在界面的哪个位置（见下）\r\n" +
            "   - 显示文字(label)：按钮上的文字\r\n" +
            "   - 图标(icon)：Font Awesome 图标 class\r\n" +
            "   - 动作函数(action)：点击按钮时执行的 JS 函数名\r\n\r\n" +
            "3. 挂载位置图解：\r\n" +
            "   ┌──────────────────────────────────────────┐\r\n" +
            "   │  [导航栏]                    [按钮]← toolbar   │\r\n" +
            "   ├──────────┬───────────────────────┬───────┤\r\n" +
            "   │ sidebar  │                       │       │\r\n" +
            "   │ [按钮]   │                       │       │\r\n" +
            "   │ [按钮]   │     聊天消息区        │       │\r\n" +
            "   │          │                       │       │\r\n" +
            "   │          ├───────────────────────┤       │\r\n" +
            "   │          │ [输入框] [按钮]← input-toolbar │\r\n" +
            "   │          │                       │  [悬浮] ← floating\r\n" +
            "   └──────────┴───────────────────────┴───────┘\r\n\r\n" +
            "   - toolbar:       导航栏右侧（适合常用功能）\r\n" +
            "   - sidebar:       左侧边栏（适合分类列表）\r\n" +
            "   - floating:      右下角悬浮球（可拖动，适合主入口）\r\n" +
            "   - input-toolbar: 消息输入栏旁（适合消息相关功能）\r\n" +
            "   - panel:         插件中心列表（不创建按钮）\r\n" +
            "   - context-menu:  右键菜单项\r\n\r\n" +
            "4. 权限声明\r\n" +
            "   声明插件需要用到的能力，未声明的权限对应的 ctx API 不可用。";
    }

    /* HTML 提取 */
    internal static class HtmlTools
    {
        // 提取 <style> 内容，多个用空行连接
        public static string ExtractCss(string html)
        {
            var parts = new List<string>();
            MatchCollection ms = Regex.Matches(html, @"<style\b[^>]*>(.*?)</style>",
                RegexOptions.Singleline | RegexOptions.IgnoreCase);
            foreach (Match m in ms)
            {
                string d = m.Groups[1].Value.Trim();
                if (d.Length > 0) parts.Add(d);
            }
            return string.Join("\n\n", parts.ToArray());
        }

        // 提取不含 src 属性的 <script> 内容
        public static string ExtractJs(string html)
        {
            var parts = new List<string>();
            MatchCollection ms = Regex.Matches(html, @"<script\b(?![^>]*\bsrc\s*=)[^>]*>(.*?)</script>",
                RegexOptions.Singleline | RegexOptions.IgnoreCase);
            foreach (Match m in ms)
            {
                string d = m.Groups[1].Value.Trim();
                if (d.Length > 0) parts.Add(d);
            }
            return string.Join("\n\n", parts.ToArray());
        }

        // 提取 <body> 内容并移除其中的 script/style
        public static string ExtractBody(string html)
        {
            Match m = Regex.Match(html, @"<body[^>]*>(.*?)</body>",
                RegexOptions.Singleline | RegexOptions.IgnoreCase);
            string bodyHtml = m.Success ? m.Groups[1].Value.Trim() : "";
            bodyHtml = Regex.Replace(bodyHtml, @"<script\b[^>]*>.*?</script>", "",
                RegexOptions.Singleline | RegexOptions.IgnoreCase);
            bodyHtml = Regex.Replace(bodyHtml, @"<style\b[^>]*>.*?</style>", "",
                RegexOptions.Singleline | RegexOptions.IgnoreCase);
            return bodyHtml.Trim();
        }

        // 将名称转换为合法的插件 ID
        public static string SanitizeId(string name)
        {
            string s = Regex.Replace(name.ToLower().Trim(), @"[^\w\s-]", "");
            s = Regex.Replace(s, @"[\s_]+", "-");
            s = s.Trim('-');
            return s.Length > 0 ? s : "my-plugin";
        }
    }

    /* JSON 构建（ensure_ascii=False 等价） */
    internal static class JsonBuilder
    {
        public static string Escape(string s)
        {
            if (s == null) return "";
            var sb = new StringBuilder();
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    default:
                        if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4"));
                        else sb.Append(c);
                        break;
                }
            }
            return sb.ToString();
        }

        // 与 Python 版字段顺序一致：id, name, version, description, author, ui, permissions, css, js
        public static string Build(string id, string name, string version, string description, string author,
            List<KeyValuePair<string, string>> ui, List<string> permissions, string css, string js)
        {
            var sb = new StringBuilder();
            sb.AppendLine("{");
            AppendPair(sb, 1, "id", id, true);
            AppendPair(sb, 1, "name", name, true);
            AppendPair(sb, 1, "version", version, true);
            AppendPair(sb, 1, "description", description, true);
            AppendPair(sb, 1, "author", author, true);

            // ui
            if (ui == null || ui.Count == 0)
            {
                sb.AppendLine("  \"ui\": null,");
            }
            else
            {
                sb.AppendLine("  \"ui\": {");
                for (int i = 0; i < ui.Count; i++)
                {
                    bool last = (i == ui.Count - 1);
                    sb.Append("    \"").Append(ui[i].Key).Append("\": \"")
                      .Append(Escape(ui[i].Value)).Append("\"");
                    sb.AppendLine(last ? "" : ",");
                }
                sb.AppendLine("  },");
            }

            // permissions
            sb.Append("  \"permissions\": [");
            for (int i = 0; i < permissions.Count; i++)
            {
                if (i > 0) sb.Append(", ");
                sb.Append("\"").Append(permissions[i]).Append("\"");
            }
            sb.AppendLine("],");

            AppendPair(sb, 1, "css", css, true);
            AppendPair(sb, 1, "js", js, false);

            sb.AppendLine("}");
            return sb.ToString();
        }

        private static void AppendPair(StringBuilder sb, int indent, string key, string value, bool withComma)
        {
            string pad = new string(' ', indent * 2);
            sb.Append(pad).Append("\"").Append(key).Append("\": \"")
              .Append(Escape(value)).Append("\"");
            sb.AppendLine(withComma ? "," : "");
        }
    }

    /* 颜色辅助 */
    internal static class ColorEx
    {
        public static Color Hex(string hex)
        {
            try
            {
                return Color.FromArgb(Convert.ToInt32(hex.TrimStart('#'), 16));
            }
            catch
            {
                return Color.Gray;
            }
        }
    }

    /* 主窗口 */
    internal class MainForm : Form
    {
        private static readonly string[] MountOptions = new string[]
        {
            "floating", "toolbar", "sidebar", "input-toolbar", "panel", "context-menu"
        };

        private static readonly Dictionary<string, string> MountDescriptions = new Dictionary<string, string>
        {
            { "toolbar", "导航栏右侧（顶部蓝条上的图标按钮，适合常用功能）" },
            { "sidebar", "左侧边栏（垂直排列，显示图标+文字）" },
            { "floating", "右下角悬浮球（可拖动，适合作为插件主入口）" },
            { "panel", "插件中心列表项（不创建独立按钮，在插件中心显示）" },
            { "context-menu", "右键菜单项（用户右键消息时出现）" },
            { "input-toolbar", "消息输入框旁边（适合消息相关功能）" }
        };

        private static readonly Dictionary<string, string> EntryDescriptions = new Dictionary<string, string>
        {
            { "button", "按钮形式：创建一个可点击的按钮" },
            { "panel", "面板形式：在插件中心显示为列表项，不创建按钮" }
        };

        // 权限列表（顺序与 Python 版一致）
        private static readonly string[][] Perms = new string[][]
        {
            new string[] { "storage", "本地存储", "读写 localStorage（保存设置/数据）" },
            new string[] { "clipboard", "剪贴板", "读写系统剪贴板" },
            new string[] { "audio", "音频播放", "播放提示音等" },
            new string[] { "theme", "主题信息", "获取/监听深色浅色主题" },
            new string[] { "interplugin", "插件间通信", "与其他插件互发消息" },
            new string[] { "timers", "定时器", "使用 setTimeout/setInterval（自动清理）" },
            new string[] { "dom", "DOM 操作", "获取挂载点容器" },
            new string[] { "network", "网络请求", "使用 ctx.fetch 发起 HTTP 请求" }
        };

        private readonly Dictionary<string, TextBox> _entries = new Dictionary<string, TextBox>();
        private readonly Dictionary<string, object> _uiVars = new Dictionary<string, object>(); // TextBox 或 ComboBox
        private readonly Dictionary<string, CheckBox> _permVars = new Dictionary<string, CheckBox>();

        private Label _entryDescLabel;
        private Label _mountDescLabel;
        private TextBox _jsText;
        private TextBox _cssText;
        private TextBox _htmlText;
        private Label _statusLabel;
        private Timer _statusTimer;

        private const string JsTemplate =
            "/* ============================================================\n" +
            " * {name} 插件主脚本\n" +
            " * ============================================================ */\n" +
            "\n" +
            "/**\n" +
            " * 插件入口函数（点击按钮时执行）\n" +
            " * 函数名必须与 UI 配置的 action 一致！\n" +
            " * @param {Object} ctx 插件上下文，提供各种 API\n" +
            " */\n" +
            "window.openMyPlugin = function(ctx) {\n" +
            "    // 方式一：打开全屏模态框（遮罩整个页面）\n" +
            "    // ctx.openModal(buildDom());\n" +
            "\n" +
            "    // 方式二：打开悬浮小卡片窗（可拖动，不遮罩页面）\n" +
            "    ctx.openFloatingCard({\n" +
            "        title: '{name}',\n" +
            "        width: 320,\n" +
            "        height: 240,\n" +
            "        content: '<p style=\"text-align:center;padding:20px;\">Hello World！</p>',\n" +
            "        closable: true\n" +
            "    });\n" +
            "\n" +
            "    // 方式三：只弹一个提示\n" +
            "    // ctx.showToast('插件已加载！', 'success');\n" +
            "\n" +
            "    // 方式四：发送一条聊天消息\n" +
            "    // ctx.sendMessage('这是插件发的消息');\n" +
            "};\n";

        public MainForm()
        {
            Text = "HTML 转 CTPARK 插件工具 v2";
            Size = new Size(1200, 800);
            MinimumSize = new Size(1000, 650);
            Font = new Font("Microsoft YaHei", 9F);
            StartPosition = FormStartPosition.CenterScreen;

            BuildUi();

            // 状态栏定时恢复
            _statusTimer = new Timer();
            _statusTimer.Interval = 3000;
            _statusTimer.Tick += delegate { _statusLabel.Text = "就绪"; _statusTimer.Stop(); };
        }

        private void BuildUi()
        {
            // 顶部工具栏
            var toolbar = new Panel();
            toolbar.Dock = DockStyle.Top;
            toolbar.Height = 44;
            toolbar.Padding = new Padding(8, 6, 8, 6);
            Controls.Add(toolbar);

            int x = 0;
            x = AddToolbarButton(toolbar, "📂 导入 HTML", x, delegate { ImportHtml(); });
            x = AddToolbarButton(toolbar, "💾 导出 .ctpark", x, delegate { ExportCtpark(); });
            x = AddToolbarButton(toolbar, "📋 导入已有 .ctpark", x, delegate { ImportCtpark(); });
            // 分隔线
            var sep = new Label();
            sep.Text = "|";
            sep.AutoSize = true;
            sep.ForeColor = Color.Silver;
            sep.Location = new Point(x + 8, 8);
            sep.Anchor = AnchorStyles.Left | AnchorStyles.Top;
            toolbar.Controls.Add(sep);
            x += 20;
            x = AddToolbarButton(toolbar, "👁 可视化预览", x, delegate { ShowVisualPreview(); });
            x = AddToolbarButton(toolbar, "🔍 预览 JSON", x, delegate { PreviewJson(); });
            x = AddToolbarButton(toolbar, "❓ 概念帮助", x, delegate { ShowHelp(); });

            // 状态栏
            var statusBar = new Panel();
            statusBar.Dock = DockStyle.Bottom;
            statusBar.Height = 28;
            statusBar.Padding = new Padding(6, 2, 6, 2);
            Controls.Add(statusBar);

            _statusLabel = new Label();
            _statusLabel.Dock = DockStyle.Fill;
            _statusLabel.Text = "就绪 — 填写左侧信息，在右侧编写代码，然后导出";
            _statusLabel.BorderStyle = BorderStyle.FixedSingle;
            _statusLabel.TextAlign = ContentAlignment.MiddleLeft;
            statusBar.Controls.Add(_statusLabel);

            // 主区域：左右分栏
            var split = new SplitContainer();
            split.Dock = DockStyle.Fill;
            // 延迟到窗口显示后再设置分栏（构造时控件宽度未定，.NET Framework 会抛 SplitterDistance 越界异常）
            Shown += delegate
            {
                split.Panel1MinSize = 320;
                split.Panel2MinSize = 400;
                int maxDist = split.Width - split.Panel2MinSize;
                split.SplitterDistance = Math.Max(split.Panel1MinSize, Math.Min(400, maxDist));
            };
            Controls.Add(split);
            split.BringToFront();

            BuildLeftPanel(split.Panel1);
            BuildRightPanel(split.Panel2);
        }

        private int AddToolbarButton(Panel parent, string text, int x, EventHandler onClick)
        {
            var btn = new Button();
            btn.Text = text;
            btn.AutoSize = false;
            btn.FlatStyle = FlatStyle.System;
            btn.Size = new Size(140, 30);
            btn.Location = new Point(x + 4, 5);
            btn.Anchor = AnchorStyles.Left | AnchorStyles.Top;
            btn.Click += onClick;
            parent.Controls.Add(btn);
            return x + 148;
        }

        private void BuildLeftPanel(Control panel)
        {
            var flow = new FlowLayoutPanel();
            flow.Dock = DockStyle.Fill;
            flow.FlowDirection = FlowDirection.TopDown;
            flow.WrapContents = false;
            flow.AutoScroll = true;
            flow.Padding = new Padding(8, 8, 8, 8);
            panel.Controls.Add(flow);

            // 基本信息
            var infoGroup = new GroupBox();
            infoGroup.Text = "📝 基本信息（必填）";
            infoGroup.Width = 370;
            infoGroup.Height = 210;
            infoGroup.Padding = new Padding(10, 6, 10, 6);
            infoGroup.AutoSize = true;
            infoGroup.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            flow.Controls.Add(infoGroup);

            var infoTable = new TableLayoutPanel();
            infoTable.Dock = DockStyle.Top;
            infoTable.AutoSize = true;
            infoTable.ColumnCount = 2;
            infoTable.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 90));
            infoTable.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));

            string[][] fields = new string[][]
            {
                new string[] { "id", "插件 ID", "my-plugin", "英文+连字符，唯一标识，如 hello-world" },
                new string[] { "name", "插件名称", "我的插件", "显示给用户的中文名称" },
                new string[] { "version", "版本号", "1.0.0", "语义化版本号，如 1.0.0" },
                new string[] { "author", "作者", "", "你的名字（可选）" },
                new string[] { "description", "描述", "这是一个插件", "一句话介绍插件功能（可选）" }
            };

            for (int i = 0; i < fields.Length; i++)
            {
                string key = fields[i][0];
                string label = fields[i][1];
                string def = fields[i][2];
                string hint = fields[i][3];

                int row = i * 2;
                var lb = new Label();
                lb.Text = label + ":";
                lb.Font = new Font(Font, FontStyle.Bold);
                lb.AutoSize = true;
                lb.Margin = new Padding(0, 3, 8, 0);
                infoTable.Controls.Add(lb, 0, row);

                var tb = new TextBox();
                tb.Text = def;
                tb.Dock = DockStyle.Fill;
                tb.Margin = new Padding(0, 3, 0, 0);
                infoTable.Controls.Add(tb, 1, row);
                _entries[key] = tb;

                var ht = new Label();
                ht.Text = hint;
                ht.ForeColor = Color.Gray;
                ht.AutoSize = true;
                ht.Margin = new Padding(0, 0, 0, 4);
                infoTable.Controls.Add(ht, 1, row + 1);
            }
            infoGroup.Controls.Add(infoTable);

            // UI 入口配置
            var uiGroup = new GroupBox();
            uiGroup.Text = "🎯 UI 入口配置（按钮放在哪、长什么样）";
            uiGroup.Width = 370;
            uiGroup.Padding = new Padding(10, 6, 10, 6);
            uiGroup.AutoSize = true;
            uiGroup.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            flow.Controls.Add(uiGroup);

            var uiTable = new TableLayoutPanel();
            uiTable.Dock = DockStyle.Top;
            uiTable.AutoSize = true;
            uiTable.ColumnCount = 2;
            uiTable.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 90));
            uiTable.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));

            // 入口类型
            uiTable.Controls.Add(MakeBoldLabel("入口类型:"), 0, 0);
            var entryCombo = new ComboBox();
            entryCombo.DropDownStyle = ComboBoxStyle.DropDownList;
            entryCombo.Items.AddRange(new object[] { "button", "panel" });
            entryCombo.SelectedItem = "button";
            entryCombo.Dock = DockStyle.Fill;
            entryCombo.Margin = new Padding(0, 3, 0, 0);
            entryCombo.SelectedIndexChanged += delegate
            {
                _entryDescLabel.Text = EntryDescriptions.ContainsKey(entryCombo.Text)
                    ? EntryDescriptions[entryCombo.Text] : "";
            };
            uiTable.Controls.Add(entryCombo, 1, 0);
            _uiVars["entry"] = entryCombo;

            _entryDescLabel = new Label();
            _entryDescLabel.Text = EntryDescriptions["button"];
            _entryDescLabel.ForeColor = Color.FromArgb(0, 102, 204);
            _entryDescLabel.AutoSize = true;
            _entryDescLabel.Margin = new Padding(0, 0, 0, 4);
            _entryDescLabel.MaximumSize = new Size(280, 40);
            uiTable.Controls.Add(_entryDescLabel, 1, 1);

            // 挂载位置
            uiTable.Controls.Add(MakeBoldLabel("挂载位置:"), 0, 2);
            var mountCombo = new ComboBox();
            mountCombo.DropDownStyle = ComboBoxStyle.DropDownList;
            mountCombo.Items.AddRange(MountOptions);
            mountCombo.SelectedItem = "floating";
            mountCombo.Dock = DockStyle.Fill;
            mountCombo.Margin = new Padding(0, 3, 0, 0);
            mountCombo.SelectedIndexChanged += delegate
            {
                _mountDescLabel.Text = MountDescriptions.ContainsKey(mountCombo.Text)
                    ? MountDescriptions[mountCombo.Text] : "";
            };
            uiTable.Controls.Add(mountCombo, 1, 2);
            _uiVars["mount"] = mountCombo;

            _mountDescLabel = new Label();
            _mountDescLabel.Text = MountDescriptions["floating"];
            _mountDescLabel.ForeColor = Color.FromArgb(0, 102, 204);
            _mountDescLabel.AutoSize = true;
            _mountDescLabel.Margin = new Padding(0, 0, 0, 4);
            _mountDescLabel.MaximumSize = new Size(280, 40);
            uiTable.Controls.Add(_mountDescLabel, 1, 3);

            // 显示文字
            uiTable.Controls.Add(MakeBoldLabel("显示文字:"), 0, 4);
            var labelTb = new TextBox();
            labelTb.Text = "我的插件";
            labelTb.Dock = DockStyle.Fill;
            labelTb.Margin = new Padding(0, 3, 0, 0);
            uiTable.Controls.Add(labelTb, 1, 4);
            _uiVars["label"] = labelTb;
            uiTable.Controls.Add(MakeHint("按钮上显示的文字（toolbar/floating 只显示图标）"), 1, 5);

            // 图标
            uiTable.Controls.Add(MakeBoldLabel("图标 class:"), 0, 6);
            var iconTb = new TextBox();
            iconTb.Text = "fas fa-puzzle-piece";
            iconTb.Dock = DockStyle.Fill;
            iconTb.Margin = new Padding(0, 3, 0, 0);
            uiTable.Controls.Add(iconTb, 1, 6);
            _uiVars["icon"] = iconTb;
            uiTable.Controls.Add(MakeHint("Font Awesome 图标类名，如 fas fa-clock（访问 fontawesome.com 查找）"), 1, 7);

            // 动作函数
            uiTable.Controls.Add(MakeBoldLabel("动作函数名:"), 0, 8);
            var actionTb = new TextBox();
            actionTb.Text = "openMyPlugin";
            actionTb.Dock = DockStyle.Fill;
            actionTb.Margin = new Padding(0, 3, 0, 0);
            uiTable.Controls.Add(actionTb, 1, 8);
            _uiVars["action"] = actionTb;
            uiTable.Controls.Add(MakeHint("点击按钮时执行的 JS 函数名，必须在 JS 中定义为 window.函数名"), 1, 9);

            // 同步按钮
            var syncBtn = new Button();
            syncBtn.Text = "🔄 同步函数名到 JS 模板";
            syncBtn.FlatStyle = FlatStyle.System;
            syncBtn.AutoSize = true;
            syncBtn.Margin = new Padding(0, 4, 0, 0);
            syncBtn.Click += delegate { SyncActionToJs(); };
            uiTable.Controls.Add(syncBtn, 1, 10);

            uiGroup.Controls.Add(uiTable);

            // 权限配置
            var permGroup = new GroupBox();
            permGroup.Text = "🔐 权限声明（需要用到的能力）";
            permGroup.Width = 370;
            permGroup.Padding = new Padding(10, 6, 10, 6);
            permGroup.AutoSize = true;
            permGroup.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            flow.Controls.Add(permGroup);

            var permTable = new TableLayoutPanel();
            permTable.Dock = DockStyle.Top;
            permTable.AutoSize = true;
            permTable.ColumnCount = 2;
            permTable.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 130));
            permTable.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));

            for (int i = 0; i < Perms.Length; i++)
            {
                var chk = new CheckBox();
                chk.Text = Perms[i][1];
                chk.AutoSize = true;
                chk.Margin = new Padding(4, 1, 4, 1);
                permTable.Controls.Add(chk, 0, i);
                _permVars[Perms[i][0]] = chk;

                var ht = new Label();
                ht.Text = Perms[i][2];
                ht.ForeColor = Color.Gray;
                ht.AutoSize = true;
                ht.Margin = new Padding(4, 1, 4, 1);
                permTable.Controls.Add(ht, 1, i);
            }
            permGroup.Controls.Add(permTable);
        }

        private Label MakeBoldLabel(string text)
        {
            var lb = new Label();
            lb.Text = text;
            lb.Font = new Font(Font, FontStyle.Bold);
            lb.AutoSize = true;
            lb.Margin = new Padding(0, 3, 8, 0);
            return lb;
        }

        private Label MakeHint(string text)
        {
            var lb = new Label();
            lb.Text = text;
            lb.ForeColor = Color.Gray;
            lb.AutoSize = true;
            lb.Margin = new Padding(0, 0, 0, 4);
            return lb;
        }

        private void BuildRightPanel(Control panel)
        {
            var notebook = new TabControl();
            notebook.Dock = DockStyle.Fill;
            panel.Controls.Add(notebook);

            // JS
            var jsPage = new TabPage("⚡ JavaScript（插件逻辑）");
            _jsText = MakeCodeEditor(jsPage, JsTemplate.Replace("{name}", "我的插件"));
            notebook.TabPages.Add(jsPage);

            // CSS
            var cssPage = new TabPage("🎨 CSS（样式）");
            _cssText = MakeCodeEditor(cssPage,
                "/* 插件样式，建议加前缀避免冲突 */\n.my-plugin-box {\n    padding: 12px;\n}\n");
            notebook.TabPages.Add(cssPage);

            // HTML
            var htmlPage = new TabPage("📄 HTML（参考）");
            _htmlText = MakeCodeEditor(htmlPage,
                "<!-- HTML 内容仅作参考，实际 UI 通常在 JS 中动态创建 -->\n");
            notebook.TabPages.Add(htmlPage);
        }

        private TextBox MakeCodeEditor(Control parent, string defaultText)
        {
            var frame = new Panel();
            frame.Dock = DockStyle.Fill;
            parent.Controls.Add(frame);

            var tb = new Panel();
            tb.Dock = DockStyle.Top;
            tb.Height = 34;
            tb.Padding = new Padding(4, 2, 4, 2);
            frame.Controls.Add(tb);

            var text = new TextBox();
            text.Dock = DockStyle.Fill;
            text.Multiline = true;
            text.ScrollBars = ScrollBars.Both;
            text.WordWrap = false;
            text.AcceptsTab = true;
            text.AcceptsReturn = true;
            text.Font = new Font("Consolas", 10F);
            text.Text = defaultText;
            frame.Controls.Add(text);

            var clearBtn = new Button();
            clearBtn.Text = "🗑 清空";
            clearBtn.FlatStyle = FlatStyle.System;
            clearBtn.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            clearBtn.Size = new Size(90, 26);
            clearBtn.Location = new Point(tb.Width - 100, 3);
            clearBtn.Click += delegate
            {
                DialogResult r = MessageBox.Show("确定清空全部内容？", "确认",
                    MessageBoxButtons.YesNo, MessageBoxIcon.Question);
                if (r == DialogResult.Yes) text.Text = "";
            };
            tb.Controls.Add(clearBtn);

            var copyBtn = new Button();
            copyBtn.Text = "📋 复制全部";
            copyBtn.FlatStyle = FlatStyle.System;
            copyBtn.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            copyBtn.Size = new Size(100, 26);
            copyBtn.Location = new Point(tb.Width - 206, 3);
            copyBtn.Click += delegate
            {
                Clipboard.SetText(text.Text);
                SetStatus("已复制全部内容");
            };
            tb.Controls.Add(copyBtn);

            text.BringToFront();
            return text;
        }

        private void SetStatus(string msg)
        {
            _statusLabel.Text = msg;
            _statusTimer.Stop();
            _statusTimer.Start();
        }

        /* 功能 */

        private void SyncActionToJs()
        {
            string actionName = GetUiValue("action").Trim();
            if (actionName.Length == 0)
            {
                MessageBox.Show("请先填写动作函数名", "提示");
                return;
            }

            string js = _jsText.Text.Trim();
            Regex pattern = new Regex(@"window\.\w+\s*=\s*function");
            if (pattern.IsMatch(js))
            {
                string newJs = pattern.Replace(js, "window." + actionName + " = function", 1);
                _jsText.Text = newJs;
                SetStatus("已同步函数名: " + actionName);
                MessageBox.Show("JS 入口函数已更新为: window." + actionName, "同步成功");
            }
            else
            {
                string insert = "window." + actionName +
                    " = function(ctx) {\n    // 在这里写你的代码\n    ctx.showToast('Hello!', 'success');\n};\n\n";
                _jsText.Text = insert + _jsText.Text;
                SetStatus("已插入函数: " + actionName);
                MessageBox.Show("JS 中未找到入口函数，已在开头插入: window." + actionName, "已插入");
            }
        }

        private void ShowHelp()
        {
            var win = new Form();
            win.Text = "概念帮助";
            win.Size = new Size(650, 600);
            win.StartPosition = FormStartPosition.CenterParent;
            win.Font = new Font("Microsoft YaHei", 10F);

            var text = new TextBox();
            text.Dock = DockStyle.Fill;
            text.Multiline = true;
            text.ReadOnly = true;
            text.ScrollBars = ScrollBars.Vertical;
            text.WordWrap = true;
            text.Text = ConceptHelp.Text;
            win.Controls.Add(text);
            win.ShowDialog(this);
        }

        private void ShowVisualPreview()
        {
            string mount = GetUiValue("mount");
            string label = GetUiValue("label");
            if (label.Length == 0) label = "插件";
            string icon = GetUiValue("icon");
            if (icon.Length == 0) icon = "fas fa-puzzle-piece";
            string name = GetEntryValue("name");
            if (name.Length == 0) name = "我的插件";

            using (var win = new VisualPreviewForm(mount, label, name))
            {
                win.ShowDialog(this);
            }
        }

        private void PreviewJson()
        {
            string jsonStr = JsonBuilder.Build(GetEntryValue("id"), GetEntryValue("name"),
                GetEntryValue("version"), GetEntryValue("description"), GetEntryValue("author"),
                GetUiList(), GetPermList(), _cssText.Text.Trim(), _jsText.Text.Trim());

            var win = new Form();
            win.Text = "JSON 预览";
            win.Size = new Size(700, 550);
            win.StartPosition = FormStartPosition.CenterParent;

            var tb = new Panel();
            tb.Dock = DockStyle.Top;
            tb.Height = 40;
            tb.Padding = new Padding(6, 6, 6, 0);
            win.Controls.Add(tb);

            var copyBtn = new Button();
            copyBtn.Text = "📋 复制全部";
            copyBtn.FlatStyle = FlatStyle.System;
            copyBtn.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            copyBtn.Size = new Size(100, 26);
            copyBtn.Location = new Point(tb.Width - 106, 6);
            copyBtn.Click += delegate
            {
                Clipboard.SetText(jsonStr);
                SetStatus("JSON 已复制");
            };
            tb.Controls.Add(copyBtn);

            var text = new TextBox();
            text.Dock = DockStyle.Fill;
            text.Multiline = true;
            text.ReadOnly = true;
            text.ScrollBars = ScrollBars.Both;
            text.WordWrap = false;
            text.Font = new Font("Consolas", 10F);
            text.Text = jsonStr;
            win.Controls.Add(text);

            win.ShowDialog(this);
        }

        private void ImportHtml()
        {
            var dlg = new OpenFileDialog();
            dlg.Title = "选择 HTML 文件";
            dlg.Filter = "HTML 文件|*.html;*.htm|所有文件|*.*";
            if (dlg.ShowDialog(this) != DialogResult.OK) return;

            try
            {
                string content = File.ReadAllText(dlg.FileName, Encoding.UTF8);

                string css = HtmlTools.ExtractCss(content);
                string js = HtmlTools.ExtractJs(content);
                string bodyHtml = HtmlTools.ExtractBody(content);

                string filename = Path.GetFileNameWithoutExtension(dlg.FileName);
                _entries["id"].Text = HtmlTools.SanitizeId(filename);
                _entries["name"].Text = filename;
                SetUiValue("label", filename);

                if (bodyHtml.Length > 0) _htmlText.Text = bodyHtml;
                if (css.Length > 0) _cssText.Text = css;
                if (js.Length > 0) _jsText.Text = js;

                SetStatus("已导入: " + Path.GetFileName(dlg.FileName));
                MessageBox.Show("已提取：\n- HTML: " + bodyHtml.Length + " 字\n- CSS: " +
                    css.Length + " 字\n- JS: " + js.Length + " 字", "导入成功");
            }
            catch (Exception ex)
            {
                MessageBox.Show(ex.Message, "导入失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private void ImportCtpark()
        {
            var dlg = new OpenFileDialog();
            dlg.Title = "选择 .ctpark 文件";
            dlg.Filter = "CTPARK 插件|*.ctpark|JSON 文件|*.json|所有文件|*.*";
            if (dlg.ShowDialog(this) != DialogResult.OK) return;

            try
            {
                string content = File.ReadAllText(dlg.FileName, Encoding.UTF8);
                var data = ParseJson(content);

                foreach (string key in new string[] { "id", "name", "version", "author", "description" })
                {
                    if (data.ContainsKey(key) && _entries.ContainsKey(key))
                    {
                        _entries[key].Text = data[key] == null ? "" : data[key].ToString();
                    }
                }

                if (data.ContainsKey("ui") && data["ui"] != null)
                {
                    var ui = data["ui"] as Dictionary<string, object>;
                    if (ui != null)
                    {
                        foreach (string key in new string[] { "entry", "mount", "label", "icon", "action" })
                        {
                            if (ui.ContainsKey(key) && _uiVars.ContainsKey(key) && ui[key] != null)
                            {
                                SetUiValue(key, ui[key].ToString());
                            }
                        }
                    }
                }

                // 更新描述
                _entryDescLabel.Text = EntryDescriptions.ContainsKey(GetUiValue("entry"))
                    ? EntryDescriptions[GetUiValue("entry")] : "";
                _mountDescLabel.Text = MountDescriptions.ContainsKey(GetUiValue("mount"))
                    ? MountDescriptions[GetUiValue("mount")] : "";

                var perms = new List<string>();
                if (data.ContainsKey("permissions") && data["permissions"] != null)
                {
                    perms = ToStringList(data["permissions"]);
                }
                foreach (string key in _permVars.Keys)
                {
                    _permVars[key].Checked = perms.Contains(key);
                }

                if (data.ContainsKey("css") && data["css"] != null) _cssText.Text = data["css"].ToString();
                if (data.ContainsKey("js") && data["js"] != null) _jsText.Text = data["js"].ToString();

                SetStatus("已加载: " + Path.GetFileName(dlg.FileName));
            }
            catch (Exception ex)
            {
                MessageBox.Show(ex.Message, "加载失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        // 解析 JSON 为 Dictionary<string, object>（跨平台：.NET Framework / .NET 8+）
        private static Dictionary<string, object> ParseJson(string content)
        {
#if NET8_0_OR_GREATER
            using (var doc = JsonDocument.Parse(content))
            {
                return (Dictionary<string, object>)ConvertJson(doc.RootElement);
            }
#else
            var ser = new JavaScriptSerializer();
            return ser.Deserialize<Dictionary<string, object>>(content);
#endif
        }

        // 将任意可枚举对象转为字符串列表（兼容 ArrayList 与 List<object>）
        private static List<string> ToStringList(object val)
        {
            var result = new List<string>();
            var enumerable = val as IEnumerable;
            if (enumerable != null)
            {
                foreach (object o in enumerable) result.Add(o.ToString());
            }
            return result;
        }

#if NET8_0_OR_GREATER
        private static object ConvertJson(JsonElement el)
        {
            switch (el.ValueKind)
            {
                case JsonValueKind.Object:
                    var dict = new Dictionary<string, object>();
                    foreach (var p in el.EnumerateObject())
                    {
                        dict[p.Name] = ConvertJson(p.Value);
                    }
                    return dict;
                case JsonValueKind.Array:
                    var list = new List<object>();
                    foreach (var item in el.EnumerateArray())
                    {
                        list.Add(ConvertJson(item));
                    }
                    return list;
                case JsonValueKind.String:
                    return el.GetString();
                case JsonValueKind.Number:
                    return el.GetDouble();
                case JsonValueKind.True:
                    return true;
                case JsonValueKind.False:
                    return false;
                default:
                    return null;
            }
        }
#endif

        // 收集非空的 UI 字段（保持顺序：entry, mount, label, icon, action）
        private List<KeyValuePair<string, string>> GetUiList()
        {
            var ui = new List<KeyValuePair<string, string>>();
            foreach (string key in new string[] { "entry", "mount", "label", "icon", "action" })
            {
                string val = GetUiValue(key).Trim();
                if (val.Length > 0) ui.Add(new KeyValuePair<string, string>(key, val));
            }
            return ui;
        }

        // 收集勾选的权限（保持顺序）
        private List<string> GetPermList()
        {
            var permissions = new List<string>();
            foreach (string key in _permVars.Keys)
            {
                if (_permVars[key].Checked) permissions.Add(key);
            }
            return permissions;
        }

        // 取默认值后的插件 ID
        private string GetIdOrDefault()
        {
            string id = _entries["id"].Text.Trim();
            if (id.Length == 0) id = "my-plugin";
            return id;
        }

        private void ExportCtpark()
        {
            string id = GetIdOrDefault();
            string name = _entries["name"].Text.Trim();
            if (name.Length == 0) name = "我的插件";
            string version = _entries["version"].Text.Trim();
            if (version.Length == 0) version = "1.0.0";
            string description = _entries["description"].Text.Trim();
            string author = _entries["author"].Text.Trim();
            string css = _cssText.Text.Trim();
            string js = _jsText.Text.Trim();

            var ui = GetUiList();
            var permissions = GetPermList();

            // 检查 action 与 JS 是否匹配
            string action = "";
            foreach (var kv in ui)
            {
                if (kv.Key == "action") action = kv.Value;
            }
            if (action.Length > 0 && js.Length > 0 && !js.Contains("window." + action))
            {
                DialogResult r = MessageBox.Show(
                    "JS 代码中未找到 window." + action + " 函数定义！\n" +
                    "点击按钮时将无法执行。\n\n" +
                    "是否仍然导出？（建议点击「否」后使用「同步函数名到 JS 模板」按钮）",
                    "警告", MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
                if (r != DialogResult.Yes) return;
            }

            if (js.Length == 0)
            {
                DialogResult r2 = MessageBox.Show("JS 代码为空，是否继续导出？", "确认",
                    MessageBoxButtons.YesNo, MessageBoxIcon.Question);
                if (r2 != DialogResult.Yes) return;
            }

            var dlg = new SaveFileDialog();
            dlg.Title = "导出 CTPARK 插件";
            dlg.DefaultExt = ".ctpark";
            dlg.FileName = id + ".ctpark";
            dlg.Filter = "CTPARK 插件|*.ctpark|JSON 文件|*.json|所有文件|*.*";
            if (dlg.ShowDialog(this) != DialogResult.OK) return;

            try
            {
                string jsonStr = JsonBuilder.Build(id, name, version, description, author,
                    ui, permissions, css, js);
                File.WriteAllText(dlg.FileName, jsonStr, new UTF8Encoding(false));
                SetStatus("已导出: " + Path.GetFileName(dlg.FileName));
                MessageBox.Show("插件已导出到：\n" + dlg.FileName + "\n\n大小: " +
                    jsonStr.Length + " 字节\n\n安装方法：聊天室 → 插件中心 → 上传插件", "导出成功");
            }
            catch (Exception ex)
            {
                MessageBox.Show(ex.Message, "导出失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private string GetEntryValue(string key)
        {
            if (_entries.ContainsKey(key)) return _entries[key].Text;
            return "";
        }

        private string GetUiValue(string key)
        {
            if (!_uiVars.ContainsKey(key)) return "";
            object o = _uiVars[key];
            if (o is TextBox) return ((TextBox)o).Text;
            if (o is ComboBox) return ((ComboBox)o).Text;
            return "";
        }

        private void SetUiValue(string key, string value)
        {
            if (!_uiVars.ContainsKey(key)) return;
            object o = _uiVars[key];
            if (o is TextBox) ((TextBox)o).Text = value;
            else if (o is ComboBox) ((ComboBox)o).Text = value;
        }
    }

    /* 可视化预览窗口 */
    internal class VisualPreviewForm : Form
    {
        private readonly string _mount;
        private readonly string _label;
        private readonly string _name;

        public VisualPreviewForm(string mount, string label, string name)
        {
            _mount = mount;
            _label = label;
            _name = name;

            Text = "可视化预览 — 按钮位置展示";
            Size = new Size(900, 650);
            StartPosition = FormStartPosition.CenterParent;
            BackColor = Color.FromArgb(240, 240, 240);
            Font = new Font("Microsoft YaHei", 9F);
            BuildUi();
        }

        private static readonly Dictionary<string, string> DescMap = new Dictionary<string, string>
        {
            { "toolbar", "导航栏右侧（顶部蓝条上的图标按钮，适合常用功能）" },
            { "sidebar", "左侧边栏（垂直排列，显示图标+文字）" },
            { "floating", "右下角悬浮球（可拖动，适合作为插件主入口）" },
            { "panel", "插件中心列表项（不创建独立按钮，在插件中心显示）" },
            { "context-menu", "右键菜单项（用户右键消息时出现）" },
            { "input-toolbar", "消息输入框旁边（适合消息相关功能）" }
        };

        private void BuildUi()
        {
            // 说明栏
            var info = new Panel();
            info.Dock = DockStyle.Top;
            info.Height = 60;
            info.Padding = new Padding(8, 6, 8, 0);
            Controls.Add(info);

            string desc = DescMap.ContainsKey(_mount) ? DescMap[_mount] : "";
            var title = new Label();
            title.Text = "📌 当前挂载位置: " + _mount;
            title.Font = new Font(Font.FontFamily, 11F, FontStyle.Bold);
            title.AutoSize = true;
            title.Location = new Point(8, 8);
            info.Controls.Add(title);

            var descLb = new Label();
            descLb.Text = desc;
            descLb.ForeColor = Color.FromArgb(0, 102, 204);
            descLb.AutoSize = true;
            descLb.Location = new Point(8, 34);
            info.Controls.Add(descLb);

            // 模拟界面容器
            var mock = new Panel();
            mock.Dock = DockStyle.Fill;
            mock.BackColor = Color.White;
            mock.BorderStyle = BorderStyle.FixedSingle;
            mock.Padding = new Padding(12, 0, 12, 12);
            Controls.Add(mock);

            // 底部按钮
            var bottom = new Panel();
            bottom.Dock = DockStyle.Bottom;
            bottom.Height = 40;
            bottom.Padding = new Padding(8, 4, 8, 4);
            Controls.Add(bottom);
            bottom.BringToFront();

            var closeBtn = new Button();
            closeBtn.Text = "关闭";
            closeBtn.FlatStyle = FlatStyle.System;
            closeBtn.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            closeBtn.Size = new Size(80, 28);
            closeBtn.Location = new Point(bottom.Width - 88, 6);
            closeBtn.Click += delegate { Close(); };
            bottom.Controls.Add(closeBtn);

            // 导航栏
            var navbar = new Panel();
            navbar.Dock = DockStyle.Top;
            navbar.Height = 50;
            navbar.BackColor = ColorEx.Hex("#4a90d9");
            mock.Controls.Add(navbar);

            var navTitle = new Label();
            navTitle.Text = "💬 小黑聊天室";
            navTitle.ForeColor = Color.White;
            navTitle.Font = new Font(Font.FontFamily, 12F, FontStyle.Bold);
            navTitle.AutoSize = true;
            navTitle.Location = new Point(12, 14);
            navbar.Controls.Add(navTitle);

            var settingsLb = new Label();
            settingsLb.Text = "⚙️";
            settingsLb.ForeColor = Color.White;
            settingsLb.Font = new Font(Font.FontFamily, 14F);
            settingsLb.AutoSize = true;
            settingsLb.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            settingsLb.Location = new Point(navbar.Width - 36, 12);
            navbar.Controls.Add(settingsLb);

            var userLb = new Label();
            userLb.Text = "👤 用户";
            userLb.ForeColor = Color.White;
            userLb.AutoSize = true;
            userLb.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            userLb.Location = new Point(navbar.Width - 96, 16);
            navbar.Controls.Add(userLb);

            // toolbar 按钮
            if (_mount == "toolbar")
            {
                var btn = MakeHighlightedButton("🎯 " + _label, Color.FromArgb(255, 255, 255, 51));
                btn.ForeColor = Color.White;
                btn.Anchor = AnchorStyles.Top | AnchorStyles.Right;
                btn.Size = new Size(120, 32);
                btn.Location = new Point(navbar.Width - 210, 9);
                navbar.Controls.Add(btn);

                var tip = new Label();
                tip.Text = "← 你的按钮在这里";
                tip.ForeColor = ColorEx.Hex("#ffeb3b");
                tip.Font = new Font(Font.FontFamily, 9F, FontStyle.Bold);
                tip.AutoSize = true;
                tip.Anchor = AnchorStyles.Top | AnchorStyles.Right;
                tip.Location = new Point(navbar.Width - 310, 17);
                navbar.Controls.Add(tip);
            }

            // 主体区域
            var body = new Panel();
            body.Dock = DockStyle.Fill;
            body.BackColor = Color.White;
            mock.Controls.Add(body);

            // 输入栏（先加，让聊天区在上面）
            var inputBar = new Panel();
            inputBar.Dock = DockStyle.Bottom;
            inputBar.Height = 44;
            inputBar.BackColor = ColorEx.Hex("#f0f0f0");
            body.Controls.Add(inputBar);

            var inputMock = new Label();
            inputMock.Text = "输入消息...";
            inputMock.BackColor = Color.White;
            inputMock.BorderStyle = BorderStyle.FixedSingle;
            inputMock.Font = new Font(Font.FontFamily, 10F);
            inputMock.AutoSize = false;
            inputMock.Size = new Size(300, 28);
            inputMock.Location = new Point(8, 8);
            inputBar.Controls.Add(inputMock);

            var sendBtn = new Button();
            sendBtn.Text = "发送";
            sendBtn.BackColor = ColorEx.Hex("#4a90d9");
            sendBtn.ForeColor = Color.White;
            sendBtn.FlatStyle = FlatStyle.Flat;
            sendBtn.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            sendBtn.Size = new Size(60, 28);
            sendBtn.Location = new Point(inputBar.Width - 72, 8);
            inputBar.Controls.Add(sendBtn);

            // input-toolbar 按钮
            if (_mount == "input-toolbar")
            {
                var btn = MakeHighlightedButton("🎯", ColorEx.Hex("#e3f2fd"));
                btn.ForeColor = ColorEx.Hex("#4a90d9");
                btn.Font = new Font(Font.FontFamily, 12F);
                btn.Anchor = AnchorStyles.Top | AnchorStyles.Right;
                btn.Size = new Size(40, 30);
                btn.Location = new Point(inputBar.Width - 140, 7);
                inputBar.Controls.Add(btn);

                var tip = new Label();
                tip.Text = "↑你的按钮";
                tip.ForeColor = ColorEx.Hex("#ffeb3b");
                tip.Font = new Font(Font.FontFamily, 8F, FontStyle.Bold);
                tip.AutoSize = true;
                tip.Anchor = AnchorStyles.Top | AnchorStyles.Right;
                tip.Location = new Point(inputBar.Width - 190, 14);
                inputBar.Controls.Add(tip);
            }

            // 左侧边栏
            var sidebar = new Panel();
            sidebar.Dock = DockStyle.Left;
            sidebar.Width = 180;
            sidebar.BackColor = ColorEx.Hex("#f8f9fa");
            body.Controls.Add(sidebar);

            var onlineTitle = new Label();
            onlineTitle.Text = "在线用户";
            onlineTitle.BackColor = ColorEx.Hex("#f8f9fa");
            onlineTitle.Font = new Font(Font.FontFamily, 9F, FontStyle.Bold);
            onlineTitle.AutoSize = true;
            onlineTitle.Location = new Point(12, 10);
            sidebar.Controls.Add(onlineTitle);

            int y = 34;
            foreach (string u in new string[] { "用户A", "用户B", "用户C" })
            {
                var uLb = new Label();
                uLb.Text = "● " + u;
                uLb.BackColor = ColorEx.Hex("#f8f9fa");
                uLb.ForeColor = Color.FromArgb(102, 102, 102);
                uLb.AutoSize = true;
                uLb.Location = new Point(12, y);
                sidebar.Controls.Add(uLb);
                y += 22;
            }

            // sidebar 按钮
            if (_mount == "sidebar")
            {
                var sep = new Panel();
                sep.BackColor = ColorEx.Hex("#dddddd");
                sep.Height = 1;
                sep.Dock = DockStyle.Top;
                sidebar.Controls.Add(sep);

                var btn = MakeHighlightedButton("🎯 " + _label, ColorEx.Hex("#e3f2fd"));
                btn.ForeColor = ColorEx.Hex("#4a90d9");
                btn.Dock = DockStyle.Top;
                btn.Height = 32;
                btn.Margin = new Padding(8, 2, 8, 2);
                sidebar.Controls.Add(btn);

                var tip = new Label();
                tip.Text = "↑ 你的按钮";
                tip.BackColor = ColorEx.Hex("#f8f9fa");
                tip.ForeColor = ColorEx.Hex("#ffeb3b");
                tip.Font = new Font(Font.FontFamily, 8F, FontStyle.Bold);
                tip.AutoSize = true;
                tip.Dock = DockStyle.Top;
                sidebar.Controls.Add(tip);
            }

            // 聊天区
            var chat = new Panel();
            chat.Dock = DockStyle.Fill;
            chat.BackColor = Color.White;
            body.Controls.Add(chat);
            body.Controls.SetChildIndex(chat, 0);

            int msgY = 8;
            foreach (string msg in new string[] { "[用户A]: 你好！", "[用户B]: 今天天气不错", "[用户A]: 是啊" })
            {
                var mLb = new Label();
                mLb.Text = msg;
                mLb.BackColor = Color.White;
                mLb.ForeColor = Color.FromArgb(51, 51, 51);
                mLb.AutoSize = true;
                mLb.Location = new Point(16, msgY);
                chat.Controls.Add(mLb);
                msgY += 24;
            }

            // floating 悬浮球
            if (_mount == "floating")
            {
                var floating = MakeHighlightedButton("🎯", ColorEx.Hex("#4a90d9"));
                floating.ForeColor = Color.White;
                floating.Font = new Font(Font.FontFamily, 16F);
                floating.Size = new Size(56, 44);
                floating.Cursor = Cursors.Hand;
                floating.Location = new Point(mock.Width - 110, mock.Height - 110);
                mock.Controls.Add(floating);
                floating.BringToFront();

                var tip = new Label();
                tip.Text = "← 你的悬浮球\n   (可拖动)";
                tip.ForeColor = ColorEx.Hex("#ffeb3b");
                tip.BackColor = Color.White;
                tip.Font = new Font(Font.FontFamily, 9F, FontStyle.Bold);
                tip.AutoSize = true;
                tip.Location = new Point(mock.Width - 250, mock.Height - 120);
                mock.Controls.Add(tip);
                tip.BringToFront();

                // 可拖动
                bool dragging = false;
                Point down = Point.Empty;
                floating.MouseDown += delegate(object s, MouseEventArgs e)
                {
                    if (e.Button == MouseButtons.Left)
                    {
                        dragging = true;
                        down = e.Location;
                    }
                };
                floating.MouseMove += delegate(object s, MouseEventArgs e)
                {
                    if (dragging)
                    {
                        floating.Left = floating.Left + e.X - down.X;
                        floating.Top = floating.Top + e.Y - down.Y;
                    }
                };
                floating.MouseUp += delegate(object s, MouseEventArgs e) { dragging = false; };
            }

            // panel / context-menu 提示
            if (_mount == "panel" || _mount == "context-menu")
            {
                string msgText = _mount == "panel"
                    ? "💡 你的插件会显示在「插件中心」列表中，不会创建独立按钮"
                    : "💡 你的插件会出现在消息右键菜单中，用户右键消息时可见";

                var notice = new Label();
                notice.Text = msgText;
                notice.BackColor = ColorEx.Hex("#fff3cd");
                notice.ForeColor = ColorEx.Hex("#856404");
                notice.Font = new Font(Font.FontFamily, 10F);
                notice.Dock = DockStyle.Bottom;
                notice.Height = 36;
                notice.TextAlign = ContentAlignment.MiddleLeft;
                notice.Padding = new Padding(12, 0, 0, 0);
                mock.Controls.Add(notice);
            }
        }

        private Button MakeHighlightedButton(string text, Color backColor)
        {
            var btn = new Button();
            btn.Text = text;
            btn.BackColor = backColor;
            btn.FlatStyle = FlatStyle.Flat;
            btn.FlatAppearance.BorderColor = ColorEx.Hex("#ffeb3b");
            btn.FlatAppearance.BorderSize = 2;
            return btn;
        }
    }
}
