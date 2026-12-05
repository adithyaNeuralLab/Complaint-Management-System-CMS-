using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace CampusCMS
{
    public class LauncherForm : Form
    {
        private readonly string baseDir;
        private readonly string nodeExe;
        private readonly string serverScript;
        private readonly string seedScript;
        private readonly string clientDir;
        private string port = "5000";
        private string mongoUri = "mongodb://localhost:27017/complaint_management";

        private Process serverProcess;
        private Label statusLabel;
        private Label urlLabel;
        private TextBox logBox;
        private Button openBtn;
        private Button restartBtn;
        private Button seedBtn;
        private NotifyIcon trayIcon;
        private volatile bool isClosing = false;
        private bool browserOpenedOnce = false;

        public LauncherForm()
        {
            baseDir = AppDomain.CurrentDomain.BaseDirectory;
            nodeExe = Path.Combine(baseDir, "runtime", "node.exe");
            serverScript = Path.Combine(baseDir, "app", "backend", "server.js");
            seedScript = Path.Combine(baseDir, "app", "backend", "seed.js");
            clientDir = Path.Combine(baseDir, "app", "client");

            LoadConfig();
            InitializeUi();
            StartServer();
        }

        private void LoadConfig()
        {
            string cfgPath = Path.Combine(baseDir, "app", "config.env");
            if (!File.Exists(cfgPath)) return;
            foreach (string rawLine in File.ReadAllLines(cfgPath))
            {
                string line = rawLine.Trim();
                if (string.IsNullOrEmpty(line) || line.StartsWith("#")) continue;
                int eq = line.IndexOf('=');
                if (eq <= 0) continue;
                string key = line.Substring(0, eq).Trim();
                string val = line.Substring(eq + 1).Trim();
                int parsedPort;
                if (key == "PORT" && int.TryParse(val, out parsedPort) && parsedPort >= 1 && parsedPort <= 65535)
                {
                    port = parsedPort.ToString();
                }
                if (key == "MONGODB_URI" && !string.IsNullOrEmpty(val)) mongoUri = val;
            }
        }

        private void InitializeUi()
        {
            Text = "Smart Complaint Management System (Campus CMS v3.0.1)";
            Size = new Size(700, 480);
            MinimumSize = new Size(620, 420);
            StartPosition = FormStartPosition.CenterScreen;
            Font = new Font("Segoe UI", 9.5f);

            var headerPanel = new Panel
            {
                Dock = DockStyle.Top,
                Height = 96,
                Padding = new Padding(16),
                BackColor = Color.FromArgb(24, 38, 66)
            };

            var titleLabel = new Label
            {
                Text = "Smart Complaint Management System",
                ForeColor = Color.White,
                Font = new Font("Segoe UI", 14f, FontStyle.Bold),
                AutoSize = true,
                Location = new Point(16, 14)
            };

            statusLabel = new Label
            {
                Text = "Status: Starting bundled server...",
                ForeColor = Color.FromArgb(191, 219, 254),
                Font = new Font("Segoe UI", 9.5f),
                AutoSize = true,
                Location = new Point(18, 44)
            };

            urlLabel = new Label
            {
                Text = "App URL: http://localhost:" + port,
                ForeColor = Color.FromArgb(147, 197, 253),
                Font = new Font("Segoe UI", 9f),
                AutoSize = true,
                Location = new Point(18, 66)
            };

            headerPanel.Controls.Add(titleLabel);
            headerPanel.Controls.Add(statusLabel);
            headerPanel.Controls.Add(urlLabel);

            var btnPanel = new FlowLayoutPanel
            {
                Dock = DockStyle.Top,
                Height = 52,
                Padding = new Padding(14, 10, 14, 8),
                FlowDirection = FlowDirection.LeftToRight
            };

            openBtn = new Button { Text = "Open in Browser", Width = 140, Height = 32, Enabled = false };
            openBtn.Click += (s, e) => OpenBrowser();

            seedBtn = new Button { Text = "Seed Sample Data", Width = 135, Height = 32 };
            seedBtn.Click += (s, e) => RunSeed();

            restartBtn = new Button { Text = "Restart Server", Width = 120, Height = 32 };
            restartBtn.Click += (s, e) => { StopServer(); StartServer(); };

            var folderBtn = new Button { Text = "Open Folder", Width = 110, Height = 32 };
            folderBtn.Click += (s, e) => Process.Start("explorer.exe", baseDir);

            var exitBtn = new Button { Text = "Stop & Exit", Width = 105, Height = 32 };
            exitBtn.Click += (s, e) => Close();

            btnPanel.Controls.AddRange(new Control[] { openBtn, seedBtn, restartBtn, folderBtn, exitBtn });

            logBox = new TextBox
            {
                Dock = DockStyle.Fill,
                Multiline = true,
                ReadOnly = true,
                ScrollBars = ScrollBars.Vertical,
                BackColor = Color.FromArgb(15, 23, 42),
                ForeColor = Color.FromArgb(226, 232, 240),
                Font = new Font("Consolas", 9.2f),
                BorderStyle = BorderStyle.FixedSingle
            };

            Controls.Add(logBox);
            Controls.Add(btnPanel);
            Controls.Add(headerPanel);

            trayIcon = new NotifyIcon
            {
                Icon = SystemIcons.Application,
                Text = "Campus CMS (Port " + port + ")",
                Visible = true
            };
            var trayMenu = new ContextMenuStrip();
            trayMenu.Items.Add("Open Web App", null, (s, e) => OpenBrowser());
            trayMenu.Items.Add("Show Control Window", null, (s, e) => { Show(); WindowState = FormWindowState.Normal; Activate(); });
            trayMenu.Items.Add("Stop & Exit", null, (s, e) => Close());
            trayIcon.ContextMenuStrip = trayMenu;
            trayIcon.DoubleClick += (s, e) => { Show(); WindowState = FormWindowState.Normal; Activate(); };

            FormClosing += (s, e) =>
            {
                isClosing = true;
                StopServer();
                if (trayIcon != null) { trayIcon.Visible = false; trayIcon.Dispose(); }
            };
        }

        private void AppendLog(string line)
        {
            if (isClosing || IsDisposed) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action<string>(AppendLog), line); } catch { }
                return;
            }
            logBox.AppendText(line + Environment.NewLine);
        }

        private void StartServer()
        {
            if (!File.Exists(nodeExe) || !File.Exists(serverScript))
            {
                AppendLog("[ERROR] Missing runtime or backend files in " + baseDir);
                statusLabel.Text = "Status: Installation files missing.";
                return;
            }

            AppendLog("Starting Campus CMS server on http://localhost:" + port + " ...");
            statusLabel.Text = "Status: Starting server on port " + port + "...";

            var psi = new ProcessStartInfo
            {
                FileName = nodeExe,
                Arguments = "\"" + serverScript + "\"",
                WorkingDirectory = Path.Combine(baseDir, "app", "backend"),
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            psi.EnvironmentVariables["PORT"] = port;
            psi.EnvironmentVariables["MONGODB_URI"] = mongoUri;
            psi.EnvironmentVariables["CLIENT_DIST_DIR"] = clientDir;

            serverProcess = new Process { StartInfo = psi, EnableRaisingEvents = true };
            serverProcess.OutputDataReceived += (s, e) => { if (e.Data != null) AppendLog("[SERVER] " + e.Data); };
            serverProcess.ErrorDataReceived += (s, e) => { if (e.Data != null) AppendLog("[WARN] " + e.Data); };
            serverProcess.Exited += (s, e) =>
            {
                if (!isClosing && !IsDisposed)
                {
                    try
                    {
                        BeginInvoke(new Action(() =>
                        {
                            statusLabel.Text = "Status: Server stopped.";
                            openBtn.Enabled = false;
                        }));
                    }
                    catch { }
                }
            };

            serverProcess.Start();
            serverProcess.BeginOutputReadLine();
            serverProcess.BeginErrorReadLine();

            var probeThread = new Thread(WaitForServerReady) { IsBackground = true };
            probeThread.Start();
        }

        private void WaitForServerReady()
        {
            string infoUrl = "http://localhost:" + port + "/api/info";
            for (int i = 0; i < 30; i++)
            {
                if (isClosing) return;
                try
                {
                    using (var wc = new WebClient())
                    {
                        string json = wc.DownloadString(infoUrl);
                        bool dbConnected = json.Contains("\"connected\"");
                        if (!isClosing && !IsDisposed)
                        {
                            BeginInvoke(new Action(() =>
                            {
                                statusLabel.Text = dbConnected
                                    ? "Status: Running (MongoDB Connected)"
                                    : "Status: Running (Demo Mode available — MongoDB offline)";
                                openBtn.Enabled = true;
                                if (!browserOpenedOnce)
                                {
                                    browserOpenedOnce = true;
                                    OpenBrowser();
                                }
                            }));
                        }
                        return;
                    }
                }
                catch
                {
                    Thread.Sleep(500);
                }
            }
        }

        private void OpenBrowser()
        {
            try
            {
                Process.Start("http://localhost:" + port);
            }
            catch (Exception ex)
            {
                AppendLog("[ERROR] Could not launch browser: " + ex.Message);
            }
        }

        private void RunSeed()
        {
            if (!File.Exists(seedScript)) return;
            AppendLog("Running database seeder...");
            ThreadPool.QueueUserWorkItem(_ =>
            {
                try
                {
                    var psi = new ProcessStartInfo
                    {
                        FileName = nodeExe,
                        Arguments = "\"" + seedScript + "\"",
                        WorkingDirectory = Path.Combine(baseDir, "app", "backend"),
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        RedirectStandardOutput = true,
                        RedirectStandardError = true
                    };
                    psi.EnvironmentVariables["MONGODB_URI"] = mongoUri;
                    using (var p = Process.Start(psi))
                    {
                        string outText = p.StandardOutput.ReadToEnd();
                        string errText = p.StandardError.ReadToEnd();
                        p.WaitForExit();
                        if (!string.IsNullOrWhiteSpace(outText)) AppendLog("[SEED] " + outText.Trim());
                        if (!string.IsNullOrWhiteSpace(errText)) AppendLog("[SEED WARN] " + errText.Trim());
                    }
                }
                catch (Exception ex)
                {
                    AppendLog("[SEED ERROR] " + ex.Message);
                }
            });
        }

        private void StopServer()
        {
            try
            {
                if (serverProcess != null && !serverProcess.HasExited)
                {
                    serverProcess.Kill();
                    serverProcess.WaitForExit(3000);
                }
            }
            catch { }
        }

        [STAThread]
        static int Main(string[] args)
        {
            foreach (string arg in args)
            {
                if (arg == "--check")
                {
                    string dir = AppDomain.CurrentDomain.BaseDirectory;
                    bool ok = File.Exists(Path.Combine(dir, "runtime", "node.exe"))
                           && File.Exists(Path.Combine(dir, "app", "backend", "server.js"))
                           && File.Exists(Path.Combine(dir, "app", "client", "index.html"));
                    Console.WriteLine(ok ? "SELF_CHECK_OK" : "SELF_CHECK_MISSING_FILES");
                    return ok ? 0 : 1;
                }
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new LauncherForm());
            return 0;
        }
    }
}
