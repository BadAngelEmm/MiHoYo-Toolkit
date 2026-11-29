using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

// 启动器：把 Electron 内核以 --no-sandbox 拉起来。
// 这样即使程序放在含中文/空格的路径下，Chromium 也能正常初始化。
internal static class Launcher
{
    [STAThread]
    private static void Main(string[] args)
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        string exe = Path.Combine(dir, "runtime", "MiHoYoArchive.exe");

        if (!File.Exists(exe))
        {
            MessageBox.Show(
                "找不到运行时文件：\n" + exe + "\n\n请确认整个文件夹已完整解压，不要只拷 exe。",
                "米哈游官网资料库",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            return;
        }

        try
        {
            ProcessStartInfo psi = new ProcessStartInfo(exe);
            psi.WorkingDirectory = dir;
            psi.UseShellExecute = false;
            psi.EnvironmentVariables["PORTABLE_EXECUTABLE_DIR"] = dir;

            string extra = "--no-sandbox";
            if (args != null && args.Length > 0)
            {
                extra += " " + string.Join(" ", args);
            }
            psi.Arguments = extra;

            Process.Start(psi);
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                "启动失败：" + ex.Message,
                "米哈游官网资料库",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }
    }
}
