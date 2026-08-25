// 小黑窝聊天室 · 桌面客户端
// 基于 WebView2 的轻量外壳：加载聊天室网页，自动切换主/备地址
// 主地址不可达时自动改连本机地址，保证开发与发布都能使用

using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace XiaoheiwoChatDesktop
{
    internal static class Program
    {
        // 数据工作目录（用户数据、缓存、WebView2 存储均保存在此）
        // 优先 %APPDATA%\小黑窝聊天室，不可写时降级到 %LOCALAPPDATA%\小黑窝聊天室
        public static string DataDir;
        public static string WebView2DataDir;

        public static void EnsureDataDir()
        {
            if (DataDir != null) return;
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "小黑窝聊天室");
            try
            {
                Directory.CreateDirectory(dir);
            }
            catch
            {
                dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "小黑窝聊天室");
                Directory.CreateDirectory(dir);
            }
            DataDir = dir;
            WebView2DataDir = Path.Combine(DataDir, "WebView2");
            Directory.CreateDirectory(WebView2DataDir);
        }

        [STAThread]
        private static void Main(string[] args)
        {
            EnsureDataDir();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm(args));
        }
    }

    internal class MainForm : Form
    {
        private readonly WebView2 _web;
        private readonly string[] _urls;
        private int _index;
        private bool _switched;
        private bool _exiting;
        private NotifyIcon _tray;

        public MainForm(string[] args)
        {
            Text = "小黑窝聊天室";
            Width = 1100;
            Height = 760;
            MinimumSize = new Size(820, 560);
            StartPosition = FormStartPosition.CenterScreen;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { /* 无图标时忽略 */ }

            _web = new WebView2 { Dock = DockStyle.Fill };
            Controls.Add(_web);

            // 主地址：线上域名；备用地址：本机 Apache（自动切换）
            string primary = "https://xiaoheiwo.cn/xiaoheiwo/chat/";
            string fallback = "http://localhost/xiaoheiwo/chat/";
            // 支持命令行参数自定义地址：小黑窝聊天室.exe "http://192.168.x.x/xiaoheiwo/chat/"
            if (args.Length > 0 && Uri.TryCreate(args[0], UriKind.Absolute, out Uri custom))
                primary = custom.ToString();
            _urls = new[] { primary, fallback };
            _index = 0;

            // 系统托盘：点击关闭按钮时转入后台运行
            _tray = new NotifyIcon
            {
                Icon = Icon ?? SystemIcons.Application,
                Text = "小黑窝聊天室",
                Visible = true
            };
            _tray.DoubleClick += (s, e) => ShowWindow();
            var menu = new ContextMenuStrip();
            menu.Items.Add("打开小黑窝聊天室", null, (s, e) => ShowWindow());
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("退出", null, (s, e) =>
            {
                _exiting = true;
                _tray.Visible = false;
                Application.Exit();
            });
            _tray.ContextMenuStrip = menu;

            FormClosing += OnFormClosing;
            Disposed += (s, e) => { _tray.Visible = false; _tray.Dispose(); };

            Load += async (sender, e) =>
            {
                try
                {
                    // 数据目录已在 Main 中解析创建，指定给 WebView2 环境，聊天室本地数据持久保存
                    var env = await CoreWebView2Environment.CreateAsync(null, Program.WebView2DataDir);
                    await _web.EnsureCoreWebView2Async(env);
                    _web.CoreWebView2.Settings.IsStatusBarEnabled = false;
                    // 禁用浏览器默认右键菜单（返回/刷新等）；网页内自定义右键事件不受影响
                    _web.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
                    _web.CoreWebView2.NewWindowRequested += OnNewWindow;
                    _web.NavigationCompleted += OnNavigated;
                    _web.CoreWebView2.Navigate(_urls[_index]);
                }
                catch (Exception ex)
                {
                    MessageBox.Show("初始化失败：" + ex.Message + "\n\n请确认系统已安装 WebView2 运行时（Win10/11 一般自带）。",
                        "小黑窝聊天室", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            };
        }

        // 重新显示主窗口
        private void ShowWindow()
        {
            Show();
            WindowState = FormWindowState.Normal;
            Activate();
        }

        // 点击关闭按钮：转入后台运行，不退出
        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            if (_exiting) return;
            e.Cancel = true;
            Hide();
            _tray.ShowBalloonTip(2000, "小黑窝聊天室", "聊天室仍在后台运行，点击托盘图标可重新打开。", ToolTipIcon.Info);
        }

        // 网页内新窗口请求改为当前窗口打开
        private void OnNewWindow(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            _web.CoreWebView2.Navigate(e.Uri);
        }

        // 导航完成后：主地址失败则自动切换到备用地址（仅切换一次）
        private void OnNavigated(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (e.IsSuccess && (int)e.HttpStatusCode < 400) return;
            if (_index < _urls.Length - 1 && !_switched)
            {
                _switched = true;
                _index++;
                _web.CoreWebView2.Navigate(_urls[_index]);
            }
        }
    }
}
