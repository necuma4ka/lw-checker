// Одиночный portable-EXE для LW Checker.
// Содержит внутри себя ZIP-архив приложения (дописан после PE-секций).
//
// Обычный запуск (двойной клик по EXE):
//   распаковывает приложение в %LOCALAPPDATA%\Programs\LW Checker\app-<id>
//   и запускает LW Checker.exe; повторные запуски мгновенные.
//
// Эфемерный запуск (переменная окружения LW_CHECKER_EPHEMERAL=1 или аргумент
// --ephemeral — так его запускает PowerShell-установщик):
//   распаковывает приложение в уникальную временную папку %TEMP%\lw-checker-run\run-*,
//   запускает LW Checker.exe, ждёт закрытия приложения и полностью удаляет
//   временную папку (включая профиль Electron). Сам временный EXE удаляет
//   PowerShell-скрипт после завершения этого процесса.
//
// Сборка: scripts/build-single.js (csc.exe /target:winexe /codepage:65001 ...)

using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("LW Checker")]
[assembly: AssemblyDescription("LW Checker — проверка игроков Minecraft на читы")]
[assembly: AssemblyProduct("LW Checker")]
[assembly: AssemblyCompany("LW Checker")]
[assembly: AssemblyCopyright("© 2026 LW Checker")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

internal static class Program
{
    private const string Magic = "LWCHECKERPAYLOAD";
    private const int FooterSize = 8 + 16 + 16;
    private static readonly Stopwatch BootWatch = Stopwatch.StartNew();

    private sealed class PayloadInfo
    {
        public long Offset;
        public long Length;
        public string Id;
    }

    private static void Trace(string message)
    {
        if (Environment.GetEnvironmentVariable("LW_CHECKER_SINGLE_DEBUG") != "1") return;
        try
        {
            File.AppendAllText(
                Path.Combine(Path.GetTempPath(), "lw-single-boot.log"),
                DateTime.Now.ToString("HH:mm:ss.fff") + " +" + BootWatch.ElapsedMilliseconds + "ms " + message + Environment.NewLine);
        }
        catch
        {
            /* отладочный лог необязателен */
        }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            Trace("start");
            string selfPath = Application.ExecutablePath;
            PayloadInfo payload = ReadPayloadInfo(selfPath);
            Trace("payload info: " + (payload == null ? "null" : payload.Length + " bytes"));
            if (payload == null)
            {
                MessageBox.Show(
                    "Файл LW Checker повреждён или не является готовой portable-сборкой.",
                    "LW Checker",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
                return 1;
            }

            bool ephemeral = IsEphemeral(args);
            Trace("ephemeral=" + ephemeral);

            string exePath;
            string workDir;

            if (ephemeral)
            {
                string tempRoot = Path.Combine(Path.GetTempPath(), "lw-checker-run");
                Directory.CreateDirectory(tempRoot);

                // Подчищаем оставшиеся папки прошлых запусков (если приложение
                // закрыли аварийно и автозагрузка не сработала).
                CleanupSetupDirs(selfPath);

                // Уникальная папка запуска: параллельные запуски не мешают друг другу,
                // а после закрытия приложения удаляется именно эта папка.
                string suffix = Guid.NewGuid().ToString("N").Substring(0, 8);
                workDir = Path.Combine(tempRoot, "run-" + payload.Id.Substring(0, Math.Min(8, payload.Id.Length)) + "-" + suffix);
                exePath = Path.Combine(workDir, "LW Checker.exe");
                Trace("ephemeral dir: " + workDir);

                if (!File.Exists(exePath))
                {
                    Trace("extract begin");
                    ExtractPayload(selfPath, payload, tempRoot, workDir, "Подготовка LW Checker…");
                    Trace("extract end");
                }
                CleanupOldVersions(tempRoot, workDir);
                Trace("cleanup end");

                // Профиль Electron (кэш, cookie и т. п.) живёт внутри временной папки запуска.
                Environment.SetEnvironmentVariable("LW_CHECKER_EPHEMERAL", "1");
                Environment.SetEnvironmentVariable("LW_CHECKER_USERDATA", Path.Combine(workDir, "userdata"));
            }
            else
            {
                string root = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Programs",
                    "LW Checker");
                workDir = Path.Combine(root, "app-" + payload.Id);
                exePath = Path.Combine(workDir, "LW Checker.exe");

                if (!File.Exists(exePath))
                {
                    Trace("extract begin");
                    ExtractPayload(selfPath, payload, root, workDir, "Первый запуск: распаковка приложения…");
                    Trace("extract end");
                }
                CleanupOldVersions(root, workDir);
                Trace("cleanup end");
            }

            ProcessStartInfo startInfo = new ProcessStartInfo();
            startInfo.FileName = exePath;
            startInfo.WorkingDirectory = workDir;
            startInfo.UseShellExecute = true;
            string argString = BuildArguments(args, ephemeral);
            if (argString.Length > 0) startInfo.Arguments = argString;

            Trace("launching " + exePath);
            Process app = Process.Start(startInfo);
            Trace("app started");

            if (ephemeral)
            {
                if (app != null)
                {
                    try { app.WaitForExit(); } catch { }
                }
                Trace("app exited");
                DeleteDirectoryWithRetry(workDir);
                TryDeleteEmptyDirectory(Path.GetDirectoryName(workDir));
                Trace("ephemeral cleanup done");
                ScheduleSelfCleanup(selfPath);
                Trace("self cleanup scheduled");
            }

            return 0;
        }
        catch (Exception error)
        {
            MessageBox.Show(
                "Не удалось запустить LW Checker.\n\n" + error.Message,
                "LW Checker",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            return 1;
        }
    }

    private static bool IsEphemeral(string[] args)
    {
        if (Environment.GetEnvironmentVariable("LW_CHECKER_EPHEMERAL") == "1") return true;
        if (args != null)
        {
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--ephemeral", StringComparison.OrdinalIgnoreCase)) return true;
            }
        }
        return false;
    }

    private static string BuildArguments(string[] args, bool ephemeral)
    {
        if (args == null || args.Length == 0) return "";
        StringBuilder result = new StringBuilder();
        for (int i = 0; i < args.Length; i++)
        {
            if (ephemeral && string.Equals(args[i], "--ephemeral", StringComparison.OrdinalIgnoreCase)) continue;
            if (result.Length > 0) result.Append(' ');
            result.Append(QuoteArgument(args[i]));
        }
        return result.ToString();
    }

    private static PayloadInfo ReadPayloadInfo(string selfPath)
    {
        using (FileStream stream = new FileStream(selfPath, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            long fileLength = stream.Length;
            if (fileLength <= FooterSize) return null;

            stream.Seek(-FooterSize, SeekOrigin.End);
            byte[] footer = new byte[FooterSize];
            ReadExact(stream, footer, FooterSize);

            string magic = Encoding.ASCII.GetString(footer, 24, Magic.Length);
            if (!string.Equals(magic, Magic, StringComparison.Ordinal)) return null;

            long length = BitConverter.ToInt64(footer, 0);
            if (length <= 0 || length > fileLength - FooterSize) return null;

            byte[] guidBytes = new byte[16];
            Array.Copy(footer, 8, guidBytes, 0, 16);

            PayloadInfo info = new PayloadInfo();
            info.Length = length;
            info.Offset = fileLength - FooterSize - length;
            info.Id = new Guid(guidBytes).ToString("N");
            return info;
        }
    }

    private static void ReadExact(Stream stream, byte[] buffer, int count)
    {
        int offset = 0;
        while (offset < count)
        {
            int read = stream.Read(buffer, offset, count - offset);
            if (read <= 0) throw new EndOfStreamException();
            offset += read;
        }
    }

    private static void ExtractPayload(string selfPath, PayloadInfo payload, string root, string versionDir, string splashMessage)
    {
        Directory.CreateDirectory(root);
        int pid = Process.GetCurrentProcess().Id;
        string staging = Path.Combine(root, ".staging-" + payload.Id + "-" + pid);
        string zipPath = Path.Combine(Path.GetTempPath(), "lw-checker-" + payload.Id + "-" + pid + ".zip");
        Exception failure = null;

        using (SplashForm splash = new SplashForm(splashMessage))
        {
            splash.Show();
            Application.DoEvents();
            Trace("splash shown");

            Thread worker = new Thread(delegate()
            {
                try
                {
                    Trace("worker start");
                    if (Directory.Exists(staging)) Directory.Delete(staging, true);
                    Directory.CreateDirectory(staging);
                    Trace("copy payload begin");
                    CopyPayload(selfPath, payload, zipPath);
                    Trace("copy payload end");
                    ZipFile.ExtractToDirectory(zipPath, staging);
                    Trace("unzip end");

                    string targetExe = Path.Combine(staging, "LW Checker.exe");
                    if (!File.Exists(targetExe))
                    {
                        throw new IOException("В архиве не найден LW Checker.exe.");
                    }

                    if (Directory.Exists(versionDir))
                    {
                        try { Directory.Delete(versionDir, true); } catch { }
                    }
                    if (!Directory.Exists(versionDir))
                    {
                        Directory.Move(staging, versionDir);
                    }
                    Trace("move end");
                    if (!File.Exists(Path.Combine(versionDir, "LW Checker.exe")))
                    {
                        throw new IOException("Не удалось подготовить папку приложения.");
                    }
                }
                catch (Exception error)
                {
                    failure = error;
                }
                finally
                {
                    try { if (File.Exists(zipPath)) File.Delete(zipPath); } catch { }
                    try { if (Directory.Exists(staging)) Directory.Delete(staging, true); } catch { }
                    Trace("worker end");
                }
            });

            worker.IsBackground = true;
            worker.Start();
            while (worker.IsAlive)
            {
                Application.DoEvents();
                Thread.Sleep(25);
            }
            worker.Join();
            splash.Close();
            Trace("splash closed");
        }

        if (failure != null)
        {
            throw new IOException("Не удалось распаковать приложение: " + failure.Message, failure);
        }
    }

    private static void CopyPayload(string selfPath, PayloadInfo payload, string zipPath)
    {
        using (FileStream input = new FileStream(selfPath, FileMode.Open, FileAccess.Read, FileShare.Read))
        using (FileStream output = new FileStream(zipPath, FileMode.Create, FileAccess.Write, FileShare.None))
        {
            input.Seek(payload.Offset, SeekOrigin.Begin);
            byte[] buffer = new byte[1024 * 1024];
            long remaining = payload.Length;
            while (remaining > 0)
            {
                int toRead = (int)Math.Min((long)buffer.Length, remaining);
                int read = input.Read(buffer, 0, toRead);
                if (read <= 0) throw new EndOfStreamException("Повреждённый portable-файл.");
                output.Write(buffer, 0, read);
                remaining -= read;
            }
        }
    }

    private static void CleanupOldVersions(string root, string currentDir)
    {
        try
        {
            string currentName = Path.GetFileName(currentDir);

            foreach (string file in Directory.GetFiles(root))
            {
                try { File.Delete(file); } catch { }
            }

            foreach (string dir in Directory.GetDirectories(root))
            {
                string name = Path.GetFileName(dir);
                if (string.Equals(name, currentName, StringComparison.OrdinalIgnoreCase)) continue;
                // Удаляем старые версии, незавершённые .staging-* и файлы
                // прошлой установки (locales, resources, DLL и т. п.).
                try { Directory.Delete(dir, true); } catch { }
            }
        }
        catch
        {
            /* очистка необязательна */
        }
    }

    private static void DeleteDirectoryWithRetry(string dir)
    {
        for (int attempt = 0; attempt < 40; attempt++)
        {
            try
            {
                if (!Directory.Exists(dir)) return;
                Directory.Delete(dir, true);
                return;
            }
            catch
            {
                Thread.Sleep(250);
            }
        }
    }

    private static void TryDeleteEmptyDirectory(string dir)
    {
        try
        {
            if (string.IsNullOrEmpty(dir)) return;
            if (Directory.Exists(dir) && Directory.GetFileSystemEntries(dir).Length == 0)
            {
                Directory.Delete(dir);
            }
        }
        catch
        {
            /* необязательно */
        }
    }

    /**
     * Удаляет папки lw-checker-setup-* прошлых запусков (кроме текущей):
     * PowerShell-установщик скачивает EXE именно в такую временную папку.
     */
    private static void CleanupSetupDirs(string selfPath)
    {
        try
        {
            string ownDir = Path.GetDirectoryName(selfPath);
            foreach (string dir in Directory.GetDirectories(Path.GetTempPath(), "lw-checker-setup-*"))
            {
                if (!string.IsNullOrEmpty(ownDir) &&
                    string.Equals(Path.GetFullPath(dir).TrimEnd('\\'), Path.GetFullPath(ownDir).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }
                try { Directory.Delete(dir, true); } catch { /* занята другим запуском */ }
            }
        }
        catch
        {
            /* необязательно */
        }
    }

    /**
     * После закрытия чекера удаляет сам временный EXE и его папку
     * %TEMP%\lw-checker-setup-*. Запускается скрытый помощник PowerShell:
     * он ждёт завершения этого процесса, удаляет файл и папку и сам выходит.
     */
    private static void ScheduleSelfCleanup(string selfPath)
    {
        try
        {
            string setupDir = Path.GetDirectoryName(selfPath);
            if (string.IsNullOrEmpty(setupDir)) return;
            string setupName = Path.GetFileName(setupDir);
            if (string.IsNullOrEmpty(setupName) ||
                !setupName.StartsWith("lw-checker-setup-", StringComparison.OrdinalIgnoreCase))
            {
                return; // EXE запущен не из временной папки установщика — не трогаем его
            }

            Environment.SetEnvironmentVariable("LW_CLEAN_EXE", selfPath);
            Environment.SetEnvironmentVariable("LW_CLEAN_DIR", setupDir);

            string script =
                "for($i=0;$i -lt 80;$i++){ if(-not (Test-Path -LiteralPath $env:LW_CLEAN_EXE)){ break }; " +
                "try { Remove-Item -LiteralPath $env:LW_CLEAN_EXE -Force -ErrorAction Stop } catch { Start-Sleep -Milliseconds 250 } }; " +
                "Start-Sleep -Milliseconds 300; " +
                "if($env:LW_CLEAN_DIR -and ((Split-Path -Leaf $env:LW_CLEAN_DIR) -like 'lw-checker-setup-*')){ " +
                "Remove-Item -LiteralPath $env:LW_CLEAN_DIR -Recurse -Force -ErrorAction SilentlyContinue }";

            string powershell = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.System),
                "WindowsPowerShell",
                "v1.0",
                "powershell.exe");

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = File.Exists(powershell) ? powershell : "powershell.exe";
            psi.Arguments = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -Command \"" + script + "\"";
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            Process.Start(psi);
        }
        catch
        {
            /* очистка не должна мешать запуску */
        }
    }

    private static string QuoteArgument(string argument)
    {
        if (argument == null) argument = string.Empty;
        if (argument.Length > 0 && argument.IndexOfAny(new char[] { ' ', '\t', '\n', '\v', '"' }) < 0)
        {
            return argument;
        }

        StringBuilder result = new StringBuilder();
        result.Append('"');
        int backslashes = 0;

        foreach (char symbol in argument)
        {
            if (symbol == '\\')
            {
                backslashes++;
            }
            else if (symbol == '"')
            {
                result.Append('\\', backslashes * 2 + 1);
                result.Append('"');
                backslashes = 0;
            }
            else
            {
                if (backslashes > 0)
                {
                    result.Append('\\', backslashes);
                    backslashes = 0;
                }
                result.Append(symbol);
            }
        }

        if (backslashes > 0) result.Append('\\', backslashes * 2);
        result.Append('"');
        return result.ToString();
    }
}

internal sealed class SplashForm : Form
{
    public SplashForm(string subtitleText)
    {
        Text = "LW Checker";
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(380, 92);
        BackColor = Color.FromArgb(18, 11, 44);
        TopMost = true;
        ShowInTaskbar = true;

        Label title = new Label();
        title.Text = "LW CHECKER";
        title.ForeColor = Color.FromArgb(235, 228, 255);
        title.Font = new Font("Segoe UI", 11f, FontStyle.Bold);
        title.AutoSize = true;
        title.Location = new Point(22, 16);
        Controls.Add(title);

        Label subtitle = new Label();
        subtitle.Text = string.IsNullOrEmpty(subtitleText) ? "Подготовка LW Checker…" : subtitleText;
        subtitle.ForeColor = Color.FromArgb(170, 156, 214);
        subtitle.Font = new Font("Segoe UI", 8.5f);
        subtitle.AutoSize = true;
        subtitle.Location = new Point(23, 42);
        Controls.Add(subtitle);

        ProgressBar bar = new ProgressBar();
        bar.Style = ProgressBarStyle.Marquee;
        bar.MarqueeAnimationSpeed = 30;
        bar.Location = new Point(24, 66);
        bar.Size = new Size(332, 8);
        Controls.Add(bar);
    }
}
