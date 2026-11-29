using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Launcher
{
    private static string FindEdge()
    {
        string[] keys =
        {
            @"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe",
            @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe",
        };
        foreach (string key in keys)
        {
            try
            {
                using (RegistryKey rk = Registry.LocalMachine.OpenSubKey(key))
                {
                    if (rk != null)
                    {
                        object value = rk.GetValue(null);
                        if (value != null && File.Exists(value.ToString())) return value.ToString();
                    }
                }
            }
            catch { }
        }
        string[] candidates =
        {
            @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            @"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        };
        foreach (string p in candidates)
        {
            if (File.Exists(p)) return p;
        }
        return null;
    }

    private static int FreePort()
    {
        TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        int port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return port;
    }

    private static bool WaitForServer(int port, int timeoutMs)
    {
        Stopwatch watch = Stopwatch.StartNew();
        while (watch.ElapsedMilliseconds < timeoutMs)
        {
            try
            {
                using (TcpClient client = new TcpClient())
                {
                    IAsyncResult ar = client.BeginConnect(IPAddress.Loopback, port, null, null);
                    if (ar.AsyncWaitHandle.WaitOne(400) && client.Connected)
                    {
                        client.EndConnect(ar);
                        return true;
                    }
                }
            }
            catch { }
            Thread.Sleep(150);
        }
        return false;
    }

    [STAThread]
    private static void Main(string[] args)
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        string python = Path.Combine(dir, "runtime", "python", "pythonw.exe");
        string script = Path.Combine(dir, "server", "server.py");
        if (!File.Exists(python) || !File.Exists(script))
        {
            MessageBox.Show(
                "找不到运行文件：\n" + python + "\n" + script + "\n\n请确认整个文件夹已完整解压。",
                "米哈游官网工具 · 精简版",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            return;
        }

        int port = FreePort();
        try
        {
            ProcessStartInfo psi = new ProcessStartInfo(python);
            psi.Arguments = "\"" + script + "\" --port " + port + " --base \"" + dir + "\"";
            psi.WorkingDirectory = dir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            Process.Start(psi);
        }
        catch (Exception ex)
        {
            MessageBox.Show("启动后端失败：" + ex.Message, "米哈游官网工具 · 精简版", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        if (!WaitForServer(port, 20000))
        {
            MessageBox.Show("后端服务没有在 20 秒内启动。\n请检查杀毒软件是否拦截了 runtime\\python\\pythonw.exe。", "米哈游官网工具 · 精简版", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        string url = "http://127.0.0.1:" + port + "/";
        if (Environment.GetEnvironmentVariable("MIHOYO_LITE_NO_WINDOW") == "1") return;
        string edge = FindEdge();
        if (edge != null)
        {
            string profile = Path.Combine(dir, "data", "edge-profile");
            Directory.CreateDirectory(profile);
            string arguments = "--app=" + url + " --window-size=1400,900 --user-data-dir=\"" + profile +
                "\" --no-first-run --no-default-browser-check --disable-features=msEdgeSidebarV2";
            try
            {
                Process.Start(edge, arguments);
                return;
            }
            catch { }
        }
        try
        {
            Process.Start(url);
        }
        catch (Exception ex)
        {
            MessageBox.Show("没有找到 Microsoft Edge，也无法打开默认浏览器：" + ex.Message, "米哈游官网工具 · 精简版", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
