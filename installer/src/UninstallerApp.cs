using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
using Microsoft.Win32;

namespace CampusCMS
{
    static class UninstallerProgram
    {
        [STAThread]
        static int Main(string[] args)
        {
            bool quiet = false;
            foreach (string a in args)
            {
                if (a == "--quiet" || a == "/S") quiet = true;
            }

            string installDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');

            if (!quiet)
            {
                var result = MessageBox.Show(
                    "Uninstall Smart Complaint Management System from:\n" + installDir + "?",
                    "Uninstall Campus CMS",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question
                );
                if (result != DialogResult.Yes) return 0;
            }

            // Stop running launcher or node processes inside installDir
            foreach (var proc in Process.GetProcesses())
            {
                try
                {
                    string path = proc.MainModule != null ? proc.MainModule.FileName : "";
                    if (!string.IsNullOrEmpty(path) &&
                        path.StartsWith(installDir, StringComparison.OrdinalIgnoreCase) &&
                        proc.Id != Process.GetCurrentProcess().Id)
                    {
                        proc.Kill();
                        proc.WaitForExit(2000);
                    }
                }
                catch { }
            }

            // Remove Desktop & Start Menu shortcuts
            try
            {
                string desktopShortcut = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                    "Campus CMS.lnk"
                );
                if (File.Exists(desktopShortcut)) File.Delete(desktopShortcut);

                string startMenuDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                    "Campus CMS"
                );
                if (Directory.Exists(startMenuDir)) Directory.Delete(startMenuDir, true);
            }
            catch { }

            // Remove Uninstall registry entry
            try
            {
                Registry.CurrentUser.DeleteSubKeyTree(
                    @"Software\Microsoft\Windows\CurrentVersion\Uninstall\CampusCMS",
                    false
                );
            }
            catch { }

            // Schedule self-cleanup of install folder (guard against deleting drive roots or short paths)
            try
            {
                string rootPath = Path.GetPathRoot(installDir) ?? "";
                bool isSafeTarget = !string.IsNullOrWhiteSpace(installDir)
                    && installDir.Length > rootPath.Length + 3
                    && !installDir.Equals(Environment.GetFolderPath(Environment.SpecialFolder.Windows), StringComparison.OrdinalIgnoreCase)
                    && !installDir.Equals(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), StringComparison.OrdinalIgnoreCase);

                if (isSafeTarget)
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = "cmd.exe",
                        Arguments = "/c timeout /t 2 /nobreak >nul & rmdir /s /q \"" + installDir + "\"",
                        UseShellExecute = false,
                        CreateNoWindow = true
                    });
                }
            }
            catch { }

            if (!quiet)
            {
                MessageBox.Show(
                    "Campus CMS has been uninstalled.",
                    "Uninstall Complete",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information
                );
            }

            return 0;
        }
    }
}
