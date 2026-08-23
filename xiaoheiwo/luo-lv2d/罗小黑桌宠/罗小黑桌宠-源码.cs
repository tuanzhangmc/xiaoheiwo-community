// #WinForms+WebView2桌宠
// 边框透明置顶
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Web.Script.Serialization;

namespace LuoXiaoHeiPet
{
    static class Program
    {
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern bool SetProcessDPIAware();

        [STAThread]
        static void Main()
        {
            try { SetProcessDPIAware(); } catch (Exception) { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new PetForm());
        }
    }

    class PetForm : Form
    {
        WebView2 wv2;
        NotifyIcon tray;
        ContextMenuStrip menu;
        ToolStripMenuItem miTop;
        HttpServer server;
        bool topMost = true;
        bool realExit = false;
        bool dragActive = false;
        int dragStartX, dragStartY, dragStartLocX, dragStartLocY;
        string logPath;
        int readyState = 0; // 启动页面加载

        public PetForm()
        {
            string exeDir = Path.GetDirectoryName(Application.ExecutablePath);
            logPath = Path.Combine(exeDir, "pet.log");
            Log("APP START");

            Text = "罗小黑桌宠";
            FormBorderStyle = FormBorderStyle.None;
            // 关键：不能使用 TransparencyKey（分层窗口会导致 WebView2 渲染错位且鼠标失效）
            // 透明由 WebView2 原生 alpha + WS_EX_NOREDIRECTIONBITMAP 实现
            BackColor = Color.Black;
            TopMost = true;
            StartPosition = FormStartPosition.Manual;
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            // 小屏保护：默认 240x480，若工作区放不下则等比缩小，保证窗口完整落在工作区内（四周各留 8px）
            int baseW = 240, baseH = 480;
            float sf = Math.Min(1f, Math.Max(1f, (float)(wa.Width - 16)) / baseW);
            sf = Math.Min(sf, Math.Max(1f, (float)(wa.Height - 16)) / baseH);
            int winW = (int)Math.Round(baseW * sf);
            int winH = (int)Math.Round(baseH * sf);
            Location = new Point(wa.Right - winW - 40, wa.Bottom - winH - 40);
            ClientSize = new Size(winW, winH);
            ShowInTaskbar = true;
            Icon = LoadIcon();

            server = new HttpServer(exeDir);
            server.Start();
            Log("HTTP OK " + server.BaseUrl);

            InitTray();
            InitWebView();
        }

        protected override CreateParams CreateParams
        {
            get
            {
                var cp = base.CreateParams;
                // WS_EX_NOREDIRECTIONBITMAP：WebView2 原生透明（alpha=0）必需，窗口创建时生效
                cp.ExStyle |= 0x00200000;
                return cp;
            }
        }

        void Log(string msg)
        {
            try { File.AppendAllText(logPath, DateTime.Now.ToString("HH:mm:ss") + " " + msg + "\r\n"); } catch (Exception) { }
        }

        // 加载lxh.ico作为
        Icon LoadIcon()
        {
            try
            {
                string dir = Path.GetDirectoryName(Application.ExecutablePath);
                string ico = Path.Combine(dir, "lxh.ico");
                if (File.Exists(ico)) return new Icon(ico);
            }
            catch (Exception) { }
            return MakeIcon();
        }

        // 简易黑猫图标
        static Icon MakeIcon()
        {
            var bmp = new Bitmap(32, 32);
            using (var g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.Transparent);
                // 猫耳
                var earL = new PointF[] { new PointF(3, 6), new PointF(11, 3), new PointF(9, 13) };
                var earR = new PointF[] { new PointF(29, 6), new PointF(21, 3), new PointF(23, 13) };
                using (var brush = new SolidBrush(Color.FromArgb(40, 44, 52)))
                {
                    g.FillPolygon(brush, earL);
                    g.FillPolygon(brush, earR);
                    // 脸
                    g.FillEllipse(brush, 5, 6, 22, 22);
                }
                // 眼睛
                using (var brush = new SolidBrush(Color.White))
                {
                    g.FillEllipse(brush, 11, 14, 4, 5);
                    g.FillEllipse(brush, 18, 14, 4, 5);
                }
                using (var brush = new SolidBrush(Color.FromArgb(90, 160, 90)))
                {
                    g.FillEllipse(brush, 12, 15, 2.2f, 3);
                    g.FillEllipse(brush, 19, 15, 2.2f, 3);
                }
            }
            IntPtr h = bmp.GetHicon();
            return Icon.FromHandle(h);
        }

        void InitTray()
        {
            menu = new ContextMenuStrip();
            miTop = new ToolStripMenuItem("置顶显示", null, (s, e) => ToggleTop());
            miTop.Checked = true;
            menu.Items.Add(miTop);
            menu.Items.Add("打开网页版页面", null, (s, e) =>
            {
                try
                {
                    System.Diagnostics.Process.Start("http://localhost/xiaoheiwo/luo-lv2d/pages/live2d-new.html");
                }
                catch (Exception) { }
            });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("退出", null, (s, e) => { realExit = true; Close(); });

            tray = new NotifyIcon();
            tray.Icon = LoadIcon();
            tray.Text = "罗小黑桌宠";
            tray.Visible = true;
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += (s, e) => { Show(); Activate(); TopMost = topMost; };
        }

        void ToggleTop()
        {
            topMost = !topMost;
            TopMost = topMost;
            miTop.Checked = topMost;
        }

        void InitWebView()
        {
            try
            {
                string exeDir = Path.GetDirectoryName(Application.ExecutablePath);
                string userData = Path.Combine(exeDir, ".pet-cache");

                var envTask = CoreWebView2Environment.CreateAsync(null, userData);
                envTask.ContinueWith(t =>
                {
                    if (t.IsFaulted) { Log("ENV FAIL " + t.Exception); readyState = 3; return; }
                    var env = t.Result;
                    wv2 = new WebView2();
                    wv2.Dock = DockStyle.Fill;
                    wv2.DefaultBackgroundColor = Color.Transparent;
                    Controls.Add(wv2);
                    wv2.BringToFront();

                    var initTask = wv2.EnsureCoreWebView2Async(env);
                    initTask.ContinueWith(t2 =>
                    {
                        try
                        {
                            if (t2.IsFaulted) { Log("WV2 FAIL " + t2.Exception); readyState = 3; return; }
                            // 透明背景CoreWebView2
                            wv2.DefaultBackgroundColor = Color.Transparent;
                            wv2.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
                            wv2.CoreWebView2.Settings.AreDevToolsEnabled = true;
                            wv2.CoreWebView2.WebMessageReceived += OnMsg;
                            wv2.CoreWebView2.Navigate(server.BaseUrl + "pet");
                            Log("NAVIGATE " + server.BaseUrl + "pet");
                        }
                        catch (Exception ex) { Log("WV2 INIT ERR " + ex); readyState = 3; }
                    }, TaskScheduler.FromCurrentSynchronizationContext());
                }, TaskScheduler.FromCurrentSynchronizationContext());
            }
            catch (Exception ex) { Log("WV2 ERR " + ex); readyState = 3; }
        }

        void OnMsg(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            try
            {
                string json = e.TryGetWebMessageAsString();
                if (string.IsNullOrEmpty(json)) return;
                var ser = new JavaScriptSerializer();
                var obj = ser.Deserialize<System.Collections.Generic.Dictionary<string, object>>(json);
                string type = obj != null && obj.ContainsKey("type") ? Convert.ToString(obj["type"]) : "";
                if (type == "ready") { readyState = 2; Log("MODEL READY"); }
                else if (type == "error") { readyState = 3; Log("MODEL ERROR " + obj["msg"]); }
                else if (type == "jserr") { Log("JSERR " + obj["msg"]); }
                else if (type == "dragStart")
                {
                    dragActive = true;
                    dragStartX = Cursor.Position.X;
                    dragStartY = Cursor.Position.Y;
                    dragStartLocX = Location.X;
                    dragStartLocY = Location.Y;
                }
                else if (type == "dragMove" && dragActive)
                {
                    double dx = Convert.ToDouble(obj["dx"]);
                    double dy = Convert.ToDouble(obj["dy"]);
                    double scale = Convert.ToDouble(obj["scale"]);
                    if (scale <= 0) scale = 1;
                    Location = new Point(
                        dragStartLocX + (int)Math.Round(dx * scale),
                        dragStartLocY + (int)Math.Round(dy * scale));
                }
                else if (type == "dragEnd") { dragActive = false; }
                else if (type == "menu") { menu.Show(Cursor.Position); }
                else if (type == "exit") { realExit = true; Close(); }
            }
            catch (Exception ex) { Log("MSG ERR " + ex.Message); }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!realExit)
            {
                e.Cancel = true;
                Hide();
                return;
            }
            base.OnFormClosing(e);
        }

        protected override void Dispose(bool disposing)
        {
            try { if (tray != null) tray.Visible = false; } catch (Exception) { }
            base.Dispose(disposing);
        }
    }

    // 内置 HTTP 资源服务器：提供页面、lib 脚本与模型文件，桌宠不依赖 Apache
    class HttpServer
    {
        HttpListener ln;
        string exeDir;
        public int Port { get; private set; }
        public string BaseUrl { get { return "http://127.0.0.1:" + Port + "/"; } }

        public HttpServer(string exeDir) { this.exeDir = exeDir; }

        public void Start()
        {
            // 探测随机空闲
            var t = new TcpListener(IPAddress.Loopback, 0);
            t.Start();
            Port = ((IPEndPoint)t.LocalEndpoint).Port;
            t.Stop();

            ln = new HttpListener();
            ln.Prefixes.Add(BaseUrl);
            ln.Start();
            ln.BeginGetContext(OnCtx, null);
        }

        void OnCtx(IAsyncResult ar)
        {
            HttpListenerContext ctx = null;
            try
            {
                ctx = ln.EndGetContext(ar);
                Handle(ctx);
            }
            catch (Exception) { }
            finally
            {
                try { if (ln != null && ln.IsListening) ln.BeginGetContext(OnCtx, null); } catch (Exception) { }
            }
        }

        void Handle(HttpListenerContext ctx)
        {
            try
            {
                string path = Uri.UnescapeDataString(ctx.Request.Url.AbsolutePath);
                string file = null;
                string mime = "application/octet-stream";

                if (path == "/pet" || path == "/")
                {
                    file = Path.Combine(exeDir, "测试", "live2d-pet.html");
                    mime = "text/html; charset=utf-8";
                }
                else if (path.StartsWith("/lib/"))
                {
                    file = Path.Combine(exeDir, "lib", path.Substring(5).Replace('/', '\\'));
                    mime = MimeFor(path);
                }
                else if (path.StartsWith("/model/"))
                {
                    file = Path.Combine(exeDir, "罗小黑", path.Substring(7).Replace('/', '\\'));
                    mime = MimeFor(path);
                }

                if (file == null || !File.Exists(file))
                {
                    ctx.Response.StatusCode = 404;
                    ctx.Response.Close();
                    return;
                }

                // 防止目录穿越
                string full = Path.GetFullPath(file);
                string root = Path.GetFullPath(exeDir);
                if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                {
                    ctx.Response.StatusCode = 403;
                    ctx.Response.Close();
                    return;
                }

                byte[] data = File.ReadAllBytes(full);
                ctx.Response.ContentType = mime;
                ctx.Response.ContentLength64 = data.Length;
                ctx.Response.OutputStream.Write(data, 0, data.Length);
                ctx.Response.Close();
            }
            catch (Exception) { try { ctx.Response.StatusCode = 500; ctx.Response.Close(); } catch (Exception) { } }
        }

        static string MimeFor(string path)
        {
            string ext = Path.GetExtension(path).ToLowerInvariant();
            switch (ext)
            {
                case ".html": return "text/html; charset=utf-8";
                case ".js": return "application/javascript";
                case ".json": return "application/json";
                case ".png": return "image/png";
                case ".jpg": case ".jpeg": return "image/jpeg";
                case ".gif": return "image/gif";
                case ".svg": return "image/svg+xml";
                case ".moc3": case ".bin": return "application/octet-stream";
                case ".txt": return "text/plain";
                case ".ico": return "image/x-icon";
                case ".woff": return "font/woff";
                case ".woff2": return "font/woff2";
                case ".ttf": return "font/ttf";
                case ".mp3": return "audio/mpeg";
                case ".ogg": return "audio/ogg";
                default: return "application/octet-stream";
            }
        }

        public void Stop() { try { if (ln != null) ln.Stop(); } catch (Exception) { } }
    }
}
