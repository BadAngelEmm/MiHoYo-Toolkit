using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace MihoyoLite
{
    public static class J
    {
        public static readonly JavaScriptSerializer Ser = new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 200 };

        public static string ToJson(object o) { return Ser.Serialize(o); }
        public static object FromJson(string s) { return Ser.DeserializeObject(s); }

        public static string S(object o) { return o == null ? "" : Convert.ToString(o, CultureInfo.InvariantCulture); }
        public static int I(object o) { try { return Convert.ToInt32(o, CultureInfo.InvariantCulture); } catch { return 0; } }
        public static long L(object o) { try { return Convert.ToInt64(o, CultureInfo.InvariantCulture); } catch { return 0; } }
        public static bool B(object o) { try { return Convert.ToBoolean(o, CultureInfo.InvariantCulture); } catch { return false; } }

        public static Dictionary<string, object> D(object o)
        {
            var d = o as Dictionary<string, object>;
            return d ?? new Dictionary<string, object>();
        }

        public static List<object> Arr(object o)
        {
            if (o == null) return new List<object>();
            var list = o as List<object>;
            if (list != null) return list;
            var arr = o as object[];
            if (arr != null) return arr.ToList();
            var en = o as IEnumerable;
            if (en != null) return en.Cast<object>().ToList();
            return new List<object>();
        }
    }

    public class HttpException : Exception
    {
        public HttpException(string message) : base(message) { }
    }

    public static class Net
    {
        public const string UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

        static Net()
        {
            try { ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | SecurityProtocolType.Tls11 | SecurityProtocolType.Tls; } catch { }
            ServicePointManager.DefaultConnectionLimit = 16;
        }

        public static string Get(string url, int timeout = 25000, string referer = null, bool post = false, int retries = 3)
        {
            Exception last = null;
            for (int attempt = 0; attempt <= retries; attempt++)
            {
                try
                {
                    var req = (HttpWebRequest)WebRequest.Create(url);
                    req.UserAgent = UA;
                    req.Accept = "application/json, text/plain, */*";
                    req.Headers["Accept-Language"] = "zh-CN,zh;q=0.9";
                    req.Headers["Accept-Encoding"] = "identity";
                    req.Proxy = null;
                    req.KeepAlive = false;
                    req.Timeout = timeout;
                    req.ReadWriteTimeout = timeout;
                    if (!string.IsNullOrEmpty(referer)) req.Referer = referer;
                    if (post)
                    {
                        req.Method = "POST";
                        req.ContentType = "application/x-www-form-urlencoded";
                        req.ContentLength = 0;
                    }
                    using (var resp = (HttpWebResponse)req.GetResponse())
                    using (var stream = resp.GetResponseStream())
                    using (var reader = new StreamReader(stream, Encoding.UTF8))
                    {
                        return reader.ReadToEnd();
                    }
                }
                catch (Exception ex)
                {
                    last = ex;
                    if (attempt < retries) Thread.Sleep(400 * (1 << attempt));
                }
            }
            throw new HttpException(last != null ? last.Message : "网络错误");
        }

        public static Dictionary<string, object> GetJson(string url, bool post = false, string referer = null)
        {
            string text = Get(url, 25000, referer, post);
            try { return J.D(J.FromJson(text)); }
            catch (Exception ex) { throw new HttpException("返回不是 JSON: " + ex.Message); }
        }

        public static long Download(string url, string path, Action<long, long> onProgress = null, int timeout = 90000)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            string tmp = path + ".part";
            var req = (HttpWebRequest)WebRequest.Create(url);
            req.UserAgent = UA;
            req.Headers["Accept-Encoding"] = "identity";
            req.Proxy = null;
            req.Timeout = timeout;
            req.ReadWriteTimeout = timeout;
            using (var resp = (HttpWebResponse)req.GetResponse())
            using (var stream = resp.GetResponseStream())
            {
                long total = resp.ContentLength;
                long got = 0;
                var buffer = new byte[65536];
                int read;
                var last = DateTime.UtcNow;
                using (var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    while ((read = stream.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        fs.Write(buffer, 0, read);
                        got += read;
                        if (onProgress != null && ((DateTime.UtcNow - last).TotalMilliseconds > 400 || (total > 0 && got >= total)))
                        {
                            last = DateTime.UtcNow;
                            try { onProgress(got, total); } catch { }
                        }
                    }
                }
            }
            if (File.Exists(path)) File.Delete(path);
            File.Move(tmp, path);
            return new FileInfo(path).Length;
        }
    }

    public static class Text
    {
        public static string Clean(string value)
        {
            string s = Regex.Replace(value ?? "", "<[^>]+>", "");
            s = s.Replace("&nbsp;", " ").Replace("&amp;", "&").Replace("&lt;", "<").Replace("&gt;", ">").Replace("&quot;", "\"");
            return Regex.Replace(s, "\\s+", " ").Trim();
        }

        public static long ToTs(string value)
        {
            if (string.IsNullOrEmpty(value)) return 0;
            DateTime dt;
            if (DateTime.TryParseExact(value.Length >= 19 ? value.Substring(0, 19) : value, "yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture, DateTimeStyles.None, out dt))
                return (long)(dt.ToUniversalTime() - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
            if (DateTime.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.None, out dt))
                return (long)(dt.ToUniversalTime() - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
            return 0;
        }

        public static string SafeName(string name, int limit = 60)
        {
            string s = Regex.Replace(name ?? "", "[\\\\/:*?\"<>|\\r\\n\\t]", "_");
            s = Regex.Replace(s, "\\s+", " ").Trim().Trim('.').Trim();
            if (s.Length > limit) s = s.Substring(0, limit).Trim();
            return string.IsNullOrEmpty(s) ? "未命名" : s;
        }

        public static string DatePrefix(string value)
        {
            var m = Regex.Match(value ?? "", "(\\d{4})-(\\d{2})-(\\d{2})");
            return m.Success ? m.Groups[1].Value + "-" + m.Groups[2].Value + "-" + m.Groups[3].Value : "0000-00-00";
        }

        public static string SanitizeHtml(string html, string baseUrl)
        {
            string s = html ?? "";
            s = Regex.Replace(s, "<script[\\s\\S]*?</script>", "", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "<style[\\s\\S]*?</style>", "", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "<(iframe|object|embed|form|input|button|meta|link)[\\s\\S]*?>", "", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "</?(iframe|object|embed|form|input|button|meta|link)[^>]*>", "", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "\\son[a-z]+\\s*=\\s*(\"[^\"]*\"|'[^']*'|[^\\s>]+)", "", RegexOptions.IgnoreCase);
            s = s.Replace("javascript:", "");
            s = Regex.Replace(s, "<video\\b(?![^>]*\\bcontrols\\b)", "<video controls", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "(src|href)\\s*=\\s*([\"'])\\/\\/", "$1=$2https://", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "(src|href)\\s*=\\s*([\"'])(/(?!/)[^\"']*)", m =>
            {
                try { return m.Groups[1].Value + "=" + m.Groups[2].Value + new Uri(new Uri(baseUrl), m.Groups[3].Value).ToString(); }
                catch { return m.Value; }
            }, RegexOptions.IgnoreCase);
            return s;
        }

        public static string HtmlToMd(string html, Func<string, string> resolveImage)
        {
            string s = html ?? "";
            s = Regex.Replace(s, "<br\\s*/?>", "\n", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "</p>", "\n\n", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "<h([1-6])[^>]*>", m => "\n" + new string('#', int.Parse(m.Groups[1].Value)) + " ", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "</h[1-6]>", "\n\n", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "<(strong|b)[^>]*>", "**", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "</(strong|b)>", "**", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "<li[^>]*>", "\n- ", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "<img[^>]+src=[\"']([^\"']+)[\"'][^>]*>", m => "\n\n![图片](" + (resolveImage != null ? resolveImage(m.Groups[1].Value) : m.Groups[1].Value) + ")\n\n", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "<a[^>]+href=[\"']([^\"']+)[\"'][^>]*>([\\s\\S]*?)</a>", m => "[" + Regex.Replace(m.Groups[2].Value, "<[^>]+>", "").Trim() + "](" + m.Groups[1].Value + ")", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, "<[^>]+>", "");
            s = s.Replace("&nbsp;", " ").Replace("&amp;", "&").Replace("&lt;", "<").Replace("&gt;", ">").Replace("&quot;", "\"");
            s = Regex.Replace(s, "[ \\t]+\\n", "\n");
            s = Regex.Replace(s, "\\n{3,}", "\n\n");
            return s.Trim();
        }
    }
}
