using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace CampusCMS
{
    public class InstallerForm : Form
    {
        private TextBox dirBox;
        private TextBox portBox;
        private TextBox mongoBox;
        private CheckBox desktopChk;
        private CheckBox startMenuChk;
        private CheckBox launchChk;
        private ProgressBar progressBar;
        private Label statusLabel;
        private Button installBtn;
        private Button cancelBtn;

        public InstallerForm()
        {
            InitializeUi();
        }

        private void InitializeUi()
        {
            Text = "Smart Complaint Management System v4.0.0 — Setup";
            Size = new Size(560, 440);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            Font = new Font("Segoe UI", 9.5f);

            var banner = new Panel
            {
                Dock = DockStyle.Top,
                Height = 82,
                BackColor = Color.FromArgb(29, 78, 216),
                Padding = new Padding(18, 14, 18, 10)
            };

            banner.Controls.Add(new Label
            {
                Text = "Smart Complaint Management System (CMS)",
                ForeColor = Color.White,
                Font = new Font("Segoe UI", 13.5f, FontStyle.Bold),
                AutoSize = true,
                Location = new Point(18, 14)
            });

            banner.Controls.Add(new Label
            {
                Text = "Standalone Windows Installer · Includes Node.js Runtime, Express API & React UI",
                ForeColor = Color.FromArgb(219, 234, 254),
                Font = new Font("Segoe UI", 9f),
                AutoSize = true,
                Location = new Point(18, 46)
            });

            string defaultDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "CampusCMS"
            );

            var body = new Panel { Dock = DockStyle.Fill, Padding = new Padding(18) };

            var dirLabel = new Label { Text = "Installation Folder:", AutoSize = true, Location = new Point(18, 16) };
            dirBox = new TextBox { Text = defaultDir, Width = 415, Location = new Point(18, 38) };
            var browseBtn = new Button { Text = "Browse...", Width = 85, Height = 26, Location = new Point(440, 36) };
            browseBtn.Click += (s, e) =>
            {
                using (var dlg = new FolderBrowserDialog { SelectedPath = dirBox.Text })
                {
                    if (dlg.ShowDialog() == DialogResult.OK) dirBox.Text = dlg.SelectedPath;
                }
            };

            var portLabel = new Label { Text = "Server Port:", AutoSize = true, Location = new Point(18, 76) };
            portBox = new TextBox { Text = "5000", Width = 95, Location = new Point(18, 98) };

            var mongoLabel = new Label { Text = "MongoDB Connection URI:", AutoSize = true, Location = new Point(130, 76) };
            mongoBox = new TextBox { Text = "mongodb://localhost:27017/complaint_management", Width = 395, Location = new Point(130, 98) };

            desktopChk = new CheckBox { Text = "Create Desktop shortcut (Campus CMS)", Checked = true, AutoSize = true, Location = new Point(18, 140) };
            startMenuChk = new CheckBox { Text = "Create Start Menu shortcuts & Windows Uninstall entry", Checked = true, AutoSize = true, Location = new Point(18, 168) };
            launchChk = new CheckBox { Text = "Launch Smart Complaint Management System after installation", Checked = true, AutoSize = true, Location = new Point(18, 196) };

            statusLabel = new Label { Text = "Ready to install.", AutoSize = true, Location = new Point(18, 236) };
            progressBar = new ProgressBar { Width = 507, Height = 22, Location = new Point(18, 260), Style = ProgressBarStyle.Continuous };

            installBtn = new Button
            {
                Text = "Install Now",
                Width = 125,
                Height = 34,
                Location = new Point(290, 300),
                BackColor = Color.FromArgb(29, 78, 216),
                ForeColor = Color.White,
                FlatStyle = FlatStyle.Flat
            };
            installBtn.Click += OnInstallClick;

            cancelBtn = new Button { Text = "Cancel", Width = 100, Height = 34, Location = new Point(425, 300) };
            cancelBtn.Click += (s, e) => Close();

            body.Controls.AddRange(new Control[]
            {
                dirLabel, dirBox, browseBtn,
                portLabel, portBox, mongoLabel, mongoBox,
                desktopChk, startMenuChk, launchChk,
                statusLabel, progressBar, installBtn, cancelBtn
            });

            Controls.Add(body);
            Controls.Add(banner);
        }

        private void OnInstallClick(object sender, EventArgs e)
        {
            string targetDir = dirBox.Text.Trim();
            string port = portBox.Text.Trim();
            string mongo = mongoBox.Text.Trim();
            bool mkDesktop = desktopChk.Checked;
            bool mkStart = startMenuChk.Checked;
            bool launchAfter = launchChk.Checked;

            if (string.IsNullOrEmpty(targetDir))
            {
                MessageBox.Show("Please choose an installation folder.", "Setup", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }

            installBtn.Enabled = false;
            cancelBtn.Enabled = false;

            var worker = new Thread(() =>
            {
                try
                {
                    InstallCore(
                        targetDir,
                        string.IsNullOrEmpty(port) ? "5000" : port,
                        string.IsNullOrEmpty(mongo) ? "mongodb://localhost:27017/complaint_management" : mongo,
                        mkDesktop,
                        mkStart,
                        pct => BeginInvoke(new Action(() => progressBar.Value = Math.Min(100, pct))),
                        msg => BeginInvoke(new Action(() => statusLabel.Text = msg))
                    );

                    BeginInvoke(new Action(() =>
                    {
                        statusLabel.Text = "Installation complete!";
                        progressBar.Value = 100;
                        if (launchAfter)
                        {
                            Process.Start(Path.Combine(targetDir, "Campus-CMS.exe"));
                        }
                        else
                        {
                            MessageBox.Show("Campus CMS installed successfully to:\n" + targetDir, "Installation Complete", MessageBoxButtons.OK, MessageBoxIcon.Information);
                        }
                        Close();
                    }));
                }
                catch (Exception ex)
                {
                    BeginInvoke(new Action(() =>
                    {
                        installBtn.Enabled = true;
                        cancelBtn.Enabled = true;
                        statusLabel.Text = "Installation failed.";
                        MessageBox.Show("Installation failed: " + ex.Message, "Setup Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    }));
                }
            }) { IsBackground = true };

            worker.Start();
        }

        public static void InstallCore(
            string targetDir,
            string port,
            string mongoUri,
            bool createDesktopShortcut,
            bool createStartMenuAndRegistry,
            Action<int> onProgress,
            Action<string> onStatus
        )
        {
            onStatus("Preparing destination directory...");
            Directory.CreateDirectory(targetDir);

            using (Stream resStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("CampusCMS.payload.zip"))
            {
                if (resStream == null)
                {
                    throw new InvalidOperationException("Embedded payload archive not found.");
                }

                using (var archive = new ZipArchive(resStream, ZipArchiveMode.Read))
                {
                    int total = archive.Entries.Count;
                    int done = 0;
                    string fullTargetRoot = Path.GetFullPath(targetDir).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;

                    foreach (var entry in archive.Entries)
                    {
                        done++;
                        string destPath = Path.GetFullPath(Path.Combine(targetDir, entry.FullName));
                        if (!destPath.StartsWith(fullTargetRoot, StringComparison.OrdinalIgnoreCase))
                        {
                            continue;
                        }

                        if (string.IsNullOrEmpty(entry.Name))
                        {
                            Directory.CreateDirectory(destPath);
                        }
                        else
                        {
                            Directory.CreateDirectory(Path.GetDirectoryName(destPath));
                            entry.ExtractToFile(destPath, true);
                        }

                        if (done % 25 == 0 || done == total)
                        {
                            onProgress((int)Math.Round((done * 90.0) / Math.Max(1, total)));
                            onStatus("Extracting files (" + done + "/" + total + ")...");
                        }
                    }
                }
            }

            onStatus("Writing configuration...");
            string appDir = Path.Combine(targetDir, "app");
            Directory.CreateDirectory(appDir);
            int parsedPort;
            string safePort = (int.TryParse(port, out parsedPort) && parsedPort >= 1 && parsedPort <= 65535)
                ? parsedPort.ToString()
                : "5000";
            string safeMongo = (mongoUri ?? "").Replace("\r", "").Replace("\n", "").Trim();
            if (string.IsNullOrEmpty(safeMongo))
            {
                safeMongo = "mongodb://localhost:27017/complaint_management";
            }
            File.WriteAllText(
                Path.Combine(appDir, "config.env"),
                "PORT=" + safePort + Environment.NewLine + "MONGODB_URI=" + safeMongo + Environment.NewLine
            );

            string launcherExe = Path.Combine(targetDir, "Campus-CMS.exe");
            string uninstallExe = Path.Combine(targetDir, "Uninstall-Campus-CMS.exe");

            if (createDesktopShortcut)
            {
                onStatus("Creating Desktop shortcut...");
                string desktopLnk = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                    "Campus CMS.lnk"
                );
                CreateShortcut(desktopLnk, launcherExe, targetDir, "Smart Complaint Management System");
            }

            if (createStartMenuAndRegistry)
            {
                onStatus("Creating Start Menu shortcuts & Uninstall registration...");
                string startDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                    "Campus CMS"
                );
                Directory.CreateDirectory(startDir);
                CreateShortcut(Path.Combine(startDir, "Campus CMS.lnk"), launcherExe, targetDir, "Smart Complaint Management System");
                CreateShortcut(Path.Combine(startDir, "Uninstall Campus CMS.lnk"), uninstallExe, targetDir, "Uninstall Campus CMS");

                using (var key = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\CampusCMS"))
                {
                    if (key != null)
                    {
                        key.SetValue("DisplayName", "Smart Complaint Management System (Campus CMS)");
                        key.SetValue("DisplayVersion", "3.0.1");
                        key.SetValue("Publisher", "Adithya M / Campus CMS");
                        key.SetValue("InstallLocation", targetDir);
                        key.SetValue("UninstallString", "\"" + uninstallExe + "\"");
                        key.SetValue("DisplayIcon", launcherExe);
                        key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                        key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                    }
                }
            }

            onProgress(100);
        }

        private static void CreateShortcut(string shortcutPath, string targetPath, string workingDir, string description)
        {
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return;
            dynamic shell = Activator.CreateInstance(shellType);
            dynamic lnk = shell.CreateShortcut(shortcutPath);
            lnk.TargetPath = targetPath;
            lnk.WorkingDirectory = workingDir;
            lnk.Description = description;
            lnk.IconLocation = targetPath + ",0";
            lnk.Save();
        }

        [STAThread]
        static int Main(string[] args)
        {
            bool silent = false;
            string customDir = null;
            bool createShortcuts = true;

            foreach (string arg in args)
            {
                if (arg == "/S" || arg == "--silent") silent = true;
                else if (arg == "--no-shortcuts") createShortcuts = false;
                else if (arg.StartsWith("--dir=", StringComparison.OrdinalIgnoreCase))
                {
                    customDir = arg.Substring(6).Trim('"');
                }
            }

            if (silent)
            {
                string target = customDir ?? Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "CampusCMS"
                );
                InstallCore(
                    target,
                    "5000",
                    "mongodb://localhost:27017/complaint_management",
                    createShortcuts,
                    createShortcuts,
                    _ => { },
                    msg => Console.WriteLine(msg)
                );
                Console.WriteLine("SILENT_INSTALL_OK:" + target);
                return 0;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new InstallerForm());
            return 0;
        }
    }
}
