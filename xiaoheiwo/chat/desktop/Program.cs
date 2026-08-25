// 小黑窝聊天室 · 桌面客户端
// 基于 WebView2 的轻量外壳：加载聊天室网页，自动切换主/备地址
// 主地址不可达时自动改连本机地址，保证开发与发布都能使用

using System;
using System.Drawing;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace XiaoheiwoChatDesktop
{
    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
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

            Load += async (sender, e) =>
            {
                try
                {
                    await _web.EnsureCoreWebView2Async();
                    _web.CoreWebView2.Settings.IsStatusBarEnabled = false;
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
