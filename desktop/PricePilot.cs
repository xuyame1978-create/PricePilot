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
    readonly string appRoot = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(typeof(Workbench).Assembly.Location), "..", ".."));
    readonly WebView2 view = new WebView2();
    readonly Label status = new Label();
    readonly Panel content = new Panel();
    readonly DesktopOverview overview = new DesktopOverview();
    readonly DesktopNavigation navigation;
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024 };
    readonly System.Windows.Forms.Timer activationTimer = new System.Windows.Forms.Timer();
    Process service;
    bool closing;

    public Workbench(EventWaitHandle activate)
    {
        Text = "PricePilot 价有据";
        string executable = typeof(Workbench).Assembly.Location;
        string iconFile = Path.Combine(Path.GetDirectoryName(executable), "PricePilot.ico");
        Icon = File.Exists(iconFile) ? new Icon(iconFile) : Icon.ExtractAssociatedIcon(executable);
        StartPosition = FormStartPosition.CenterScreen;
        Font = new Font("Microsoft YaHei UI",10);
        AutoScaleDimensions = new SizeF(96,96);
        AutoScaleMode = AutoScaleMode.Dpi;
        MinimumSize = new Size(800, 530);
        var area = Screen.FromPoint(Cursor.Position).WorkingArea;
        Size = new Size(Math.Min(1360, area.Width), Math.Min(930, area.Height));
        BackColor = WorkbenchColors.Canvas;
        view.Dock = DockStyle.Fill;
        view.DefaultBackgroundColor = BackColor;
        navigation = new DesktopNavigation(Icon);
        navigation.Visible = false;
        navigation.Command += SendCommand;
        overview.Command += SendCommand;
        overview.FiltersChanged += (store,period) => Send(new { command="filters",store,period });
        overview.Visible = false;
        content.Dock = DockStyle.Fill;
        status.Dock = DockStyle.Fill;
        status.TextAlign = ContentAlignment.MiddleCenter;
        status.Text = "正在打开本机定价工作台…";
        content.Controls.Add(view);
        content.Controls.Add(overview);
        content.Controls.Add(status);
        Controls.Add(content);
        Controls.Add(navigation);
        status.BringToFront();
        Shown += async (sender, args) => await OpenAsync();
        activationTimer.Interval = 180;
        activationTimer.Tick += (sender, args) =>
        {
            if (!activate.WaitOne(0)) return;
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Show();
            Activate();
            if (!overview.Visible) view.Focus();
        };
        activationTimer.Start();
    }

    void Send(object message)
    {
        if (!closing && view.CoreWebView2 != null) view.CoreWebView2.PostWebMessageAsJson(json.Serialize(message));
    }

    void SendCommand(string command,string value)
    {
        Send(new { command,value });
    }

    void ApplyWorkspace(object sender,CoreWebView2WebMessageReceivedEventArgs args)
    {
        Uri source;
        if (closing || !Uri.TryCreate(args.Source,UriKind.Absolute,out source) || source.GetLeftPart(UriPartial.Authority)!=Origin)
            return;
        var state=json.Deserialize<WorkspaceState>(args.WebMessageAsJson);
        if (state == null || string.IsNullOrEmpty(state.nav)) return;
        bool showOverview=state.page=="overview" && state.overview!=null && !state.dialog;
        navigation.Visible=true;
        navigation.Enabled=!state.dialog;
        navigation.SelectPage(state.page=="price-api"?state.page:state.nav);
        if(showOverview) overview.Display(state.overview);
        overview.Visible=showOverview;
        view.Visible=!showOverview;
        status.Hide();
        if (showOverview) overview.BringToFront();
        else view.BringToFront();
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
        if (!File.Exists(Path.Combine(appRoot, "server.js")))
            throw new IOException("缺少 server.js，请从仓库目录重新安装桌面入口。");
        string bundledNode = Path.Combine(appRoot, "runtime", "node.exe");
        var start = new ProcessStartInfo(File.Exists(bundledNode) ? bundledNode : "node.exe", "server.js");
        start.WorkingDirectory = appRoot;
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

    // Load the installed interface even if a browser workspace already owns the local data service.
    void LoadDesktopAsset(object sender,CoreWebView2WebResourceRequestedEventArgs args)
    {
        var uri = new Uri(args.Request.Uri);
        if (args.Request.Method != "GET" || uri.GetLeftPart(UriPartial.Authority) != Origin) return;
        string file = uri.AbsolutePath == "/" ? "index.html" : uri.AbsolutePath.Substring(1);
        if (file != "index.html" && file != "pricepilot.svg" && !System.Text.RegularExpressions.Regex.IsMatch(file,@"^[a-z-]+\.(js|css)$")) return;
        string path = Path.Combine(appRoot,"web",file);
        if (!File.Exists(path)) return;
        string type = file == "pricepilot.svg" ? "image/svg+xml" : file.EndsWith(".js") ? "text/javascript" : file.EndsWith(".css") ? "text/css" : "text/html";
        args.Response = view.CoreWebView2.Environment.CreateWebResourceResponse(new MemoryStream(File.ReadAllBytes(path)),200,"OK",
            "Content-Type: "+type+"; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");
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
            view.CoreWebView2.Settings.IsStatusBarEnabled = false;
            foreach (var type in new[]{CoreWebView2WebResourceContext.Document,CoreWebView2WebResourceContext.Script,CoreWebView2WebResourceContext.Stylesheet})
                view.CoreWebView2.AddWebResourceRequestedFilter(Origin+"/*",type);
            view.CoreWebView2.WebResourceRequested += LoadDesktopAsset;
            using (var script = new StreamReader(typeof(Workbench).Assembly.GetManifestResourceStream("PricePilot.DesktopBridge")))
                await view.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(script.ReadToEnd());
            if (closing) return;
            view.CoreWebView2.WebMessageReceived += ApplyWorkspace;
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
                if (args.IsSuccess) { status.Hide(); if (!overview.Visible) { view.BringToFront(); view.Focus(); } }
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
