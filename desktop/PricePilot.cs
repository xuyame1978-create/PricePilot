using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("PricePilot 价有据")]
[assembly: AssemblyProduct("PricePilot 价有据")]

internal static class Program
{
    [STAThread]
    static void Main()
    {
        bool first;
        using (var mutex = new Mutex(true, @"Local\PricePilot.Workbench.Desktop", out first))
        using (var activate = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\PricePilot.Workbench.Activate"))
        {
            if (!first) { activate.Set(); return; }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new Workbench(activate));
        }
    }
}

internal sealed class Workbench : Form
{
    const string Origin = "http://127.0.0.1:8320";
    readonly WebView2 view = new WebView2();
    readonly Label status = new Label();
    readonly System.Windows.Forms.Timer activationTimer = new System.Windows.Forms.Timer();
    Process service;
    bool closing;

    public Workbench(EventWaitHandle activate)
    {
        Text = "PricePilot 价有据";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        MinimumSize = new Size(620, 480);
        var area = Screen.FromPoint(Cursor.Position).WorkingArea;
        Size = new Size(Math.Min(1360, area.Width), Math.Min(930, area.Height));
        BackColor = Color.FromArgb(250, 248, 243);
        view.Bounds = ClientRectangle;
        view.DefaultBackgroundColor = BackColor;
        status.Dock = DockStyle.Fill;
        status.TextAlign = ContentAlignment.MiddleCenter;
        status.Text = "正在打开本机定价工作台…";
        Controls.Add(view);
        Controls.Add(status);
        status.BringToFront();
        ClientSizeChanged += (sender, args) => ResizeWorkbench();
        Shown += async (sender, args) => await OpenAsync();
        activationTimer.Interval = 180;
        activationTimer.Tick += (sender, args) =>
        {
            if (!activate.WaitOne(0)) return;
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            ResizeWorkbench();
            Show();
            Activate();
            view.Focus();
        };
        activationTimer.Start();
    }

    void ResizeWorkbench()
    {
        if (!closing && WindowState != FormWindowState.Minimized && ClientSize.Width > 0 && ClientSize.Height > 0)
            view.Bounds = ClientRectangle;
    }

    static async Task<bool> IsReadyAsync()
    {
        var request = (HttpWebRequest)WebRequest.Create(Origin + "/api/health");
        request.Proxy = null;
        using (var timeout = new CancellationTokenSource(1000))
        using (timeout.Token.Register(request.Abort))
        {
            try
            {
                using (var response = await request.GetResponseAsync())
                using (var reader = new StreamReader(response.GetResponseStream()))
                {
                    var result = new JavaScriptSerializer().Deserialize<Health>(await reader.ReadToEndAsync());
                    return result != null && result.app == "PricePilot" && result.version == 1;
                }
            }
            catch (WebException) { return false; }
            catch (ArgumentException) { return false; }
            catch (InvalidOperationException) { return false; }
        }
    }

    sealed class Health { public string app { get; set; } public int version { get; set; } }

    async Task StartServiceAsync()
    {
        if (await IsReadyAsync() || closing) return;
        string root = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "..", ".."));
        if (!File.Exists(Path.Combine(root, "server.js")))
            throw new IOException("缺少 server.js，请从仓库目录重新安装桌面入口。");
        string bundledNode = Path.Combine(root, "runtime", "node.exe");
        var start = new ProcessStartInfo(File.Exists(bundledNode) ? bundledNode : "node.exe", "server.js");
        start.WorkingDirectory = root;
        start.UseShellExecute = false;
        start.CreateNoWindow = true;
        start.EnvironmentVariables["PRICEPILOT_PORT"] = "8320";
        service = Process.Start(start);
        for (int i = 0; i < 40 && !closing; i++)
        {
            if (await IsReadyAsync()) return;
            if (closing || service.HasExited) break;
            await Task.Delay(150);
        }
        if (!closing) throw new IOException("本机服务启动失败，请检查 8320 端口是否被其他程序占用。");
    }

    async Task OpenAsync()
    {
        try
        {
            await StartServiceAsync();
            if (closing) return;
            string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                          "PricePilot", "WebView2");
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            if (closing) return;
            await view.EnsureCoreWebView2Async(environment);
            if (closing) return;
            view.CoreWebView2.NavigationStarting += (sender, args) =>
            {
                Uri uri;
                args.Cancel = !Uri.TryCreate(args.Uri, UriKind.Absolute, out uri)
                           || uri.GetLeftPart(UriPartial.Authority) != Origin;
            };
            view.CoreWebView2.NewWindowRequested += (sender, args) =>
            {
                args.Handled = true;
                Uri source;
                if (args.IsUserInitiated && Uri.TryCreate(args.Uri, UriKind.Absolute, out source)
                    && (source.Scheme == Uri.UriSchemeHttps || source.Scheme == Uri.UriSchemeHttp))
                {
                    try { Process.Start(new ProcessStartInfo(source.AbsoluteUri) { UseShellExecute = true }); }
                    catch (System.ComponentModel.Win32Exception) { MessageBox.Show(this, source.AbsoluteUri, "报道来源"); }
                }
            };
            view.CoreWebView2.NavigationCompleted += (sender, args) =>
            {
                if (args.IsSuccess) { status.Hide(); ResizeWorkbench(); view.BringToFront(); view.Focus(); }
                else if (!closing) { status.Text = "工作台无法打开，请关闭窗口后重试。"; status.Show(); }
            };
            view.Source = new Uri(Origin);
        }
        catch (Exception ex)
        {
            if (closing) return;
            MessageBox.Show(this, "请确认已安装 Node.js 和 Microsoft Edge WebView2 运行时。\n\n" + ex.Message,
                            Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        closing = true;
        activationTimer.Dispose();
        view.Dispose();
        if (service != null)
        {
            try { if (!service.HasExited) service.Kill(); }
            catch (InvalidOperationException) { }
            finally { service.Dispose(); }
        }
        base.OnFormClosed(e);
    }
}
