using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace MihoyoLite
{
    public class Store
    {
        readonly object _lock = new object();
        public string DataDir;
        public Dictionary<string, object> Settings;
        public List<Dictionary<string, object>> History = new List<Dictionary<string, object>>();
        readonly Dictionary<string, Dictionary<string, object>> _caches = new Dictionary<string, Dictionary<string, object>>();

        public Store(string dataDir)
        {
            DataDir = dataDir;
            Directory.CreateDirectory(Path.Combine(dataDir, "cache"));
            Directory.CreateDirectory(Path.Combine(dataDir, "detail"));
            Directory.CreateDirectory(Path.Combine(dataDir, "downloads"));
            Settings = ReadJson(Path.Combine(dataDir, "settings.json")) ?? new Dictionary<string, object>();
            if (!Settings.ContainsKey("theme")) Settings["theme"] = "system";
            if (!Settings.ContainsKey("lastGame")) Settings["lastGame"] = "all";
            if (!Settings.ContainsKey("downloadDir")) Settings["downloadDir"] = Path.Combine(dataDir, "downloads");
            Directory.CreateDirectory(J.S(Settings["downloadDir"]));
            var hist = ReadJsonArray(Path.Combine(dataDir, "downloads.json"));
            bool changed = false;
            foreach (var h in hist)
            {
                if (J.S(h.ContainsKey("status") ? h["status"] : "") == "downloading")
                {
                    h["status"] = "failed";
                    h["failed"] = true;
                    h["error"] = "上次下载中断";
                    changed = true;
                }
            }
            History = hist;
            if (changed) SaveHistory();
        }

        static Dictionary<string, object> ReadJson(string path)
        {
            try { return File.Exists(path) ? J.D(J.FromJson(File.ReadAllText(path, Encoding.UTF8))) : null; }
            catch { return null; }
        }

        static List<Dictionary<string, object>> ReadJsonArray(string path)
        {
            try
            {
                if (!File.Exists(path)) return new List<Dictionary<string, object>>();
                return J.Arr(J.FromJson(File.ReadAllText(path, Encoding.UTF8))).Select(J.D).ToList();
            }
            catch { return new List<Dictionary<string, object>>(); }
        }

        static void WriteJson(string path, object value)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            File.WriteAllText(path, J.ToJson(value), new UTF8Encoding(false));
        }

        public void SaveSettings() { lock (_lock) WriteJson(Path.Combine(DataDir, "settings.json"), Settings); }
        public void SaveHistory() { lock (_lock) WriteJson(Path.Combine(DataDir, "downloads.json"), History); }

        public string CachePath(string gid) { return Path.Combine(DataDir, "cache", gid + ".json"); }

        public Dictionary<string, object> LoadCache(string gid)
        {
            lock (_lock)
            {
                if (_caches.ContainsKey(gid)) return _caches[gid];
                var data = ReadJson(CachePath(gid)) ?? new Dictionary<string, object>();
                if (!data.ContainsKey("items")) data["items"] = new List<object>();
                _caches[gid] = data;
                return data;
            }
        }

        public void SaveCache(string gid, Dictionary<string, object> data)
        {
            lock (_lock)
            {
                _caches[gid] = data;
                WriteJson(CachePath(gid), data);
            }
        }

        public void ClearCache(string gid)
        {
            lock (_lock)
            {
                _caches.Remove(gid);
                try { File.Delete(CachePath(gid)); } catch { }
            }
        }

        public List<string> CacheItemsIds(string gid)
        {
            return J.Arr(LoadCache(gid)["items"]).Select(J.D).Select(i => J.S(i["id"])).ToList();
        }

        public List<Dictionary<string, object>> Items(string gid)
        {
            return J.Arr(LoadCache(gid)["items"]).Select(J.D).ToList();
        }

        public List<Dictionary<string, object>> Stats()
        {
            var list = new List<Dictionary<string, object>>();
            foreach (var g in Games.All)
            {
                var c = LoadCache(g.Id);
                list.Add(new Dictionary<string, object>
                {
                    ["gameId"] = g.Id,
                    ["count"] = J.Arr(c.ContainsKey("items") ? c["items"] : null).Count,
                    ["syncedAt"] = c.ContainsKey("syncedAt") ? c["syncedAt"] : 0,
                    ["mediaScannedAt"] = c.ContainsKey("mediaScannedAt") ? c["mediaScannedAt"] : 0,
                });
            }
            return list;
        }

        public List<Dictionary<string, object>> AllItems(string gameId)
        {
            if (!string.IsNullOrEmpty(gameId) && gameId != "all")
            {
                var g = Games.Get(gameId);
                if (g == null || g.Kind == "none") return new List<Dictionary<string, object>>();
                return Items(gameId);
            }
            var all = new List<Dictionary<string, object>>();
            foreach (var g in Games.All)
            {
                if (g.Kind == "none") continue;
                foreach (var item in Items(g.Id))
                {
                    var copy = new Dictionary<string, object>(item);
                    copy["gameId"] = g.Id;
                    all.Add(copy);
                }
            }
            return all;
        }

        public Dictionary<string, object> Query(string gameId, string keyword, List<string> cats, string from, string to, string sort, int offset, int limit, bool videoOnly)
        {
            var terms = (keyword ?? "").ToLowerInvariant().Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
            long fromTs = 0, toTs = 0;
            DateTime dt;
            if (!string.IsNullOrEmpty(from) && DateTime.TryParse(from, out dt)) fromTs = (long)(dt.ToUniversalTime() - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
            if (!string.IsNullOrEmpty(to) && DateTime.TryParse(to, out dt)) toTs = (long)(dt.ToUniversalTime() - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds + 86399000;

            var catSet = new HashSet<string>(cats ?? new List<string>());
            var baseList = new List<Dictionary<string, object>>();
            foreach (var it in AllItems(gameId))
            {
                long ts = J.L(it.ContainsKey("ts") ? it["ts"] : 0);
                if (fromTs > 0 && ts < fromTs) continue;
                if (toTs > 0 && ts > toTs) continue;
                if (videoOnly && !(it.ContainsKey("hasVideo") && J.B(it["hasVideo"]))) continue;
                if (terms.Length > 0)
                {
                    string hay = (J.S(it.ContainsKey("title") ? it["title"] : "") + " " + J.S(it.ContainsKey("intro") ? it["intro"] : "")).ToLowerInvariant();
                    if (!terms.All(t => hay.Contains(t))) continue;
                }
                baseList.Add(it);
            }

            var facets = new Dictionary<string, int>();
            foreach (var it in baseList)
            {
                foreach (var cat in J.Arr(it.ContainsKey("cats") ? it["cats"] : null).Select(J.S))
                    facets[cat] = (facets.ContainsKey(cat) ? facets[cat] : 0) + 1;
            }

            var filtered = catSet.Count == 0
                ? baseList
                : baseList.Where(it => J.Arr(it.ContainsKey("cats") ? it["cats"] : null).Select(J.S).Any(c => catSet.Contains(c))).ToList();

            if (sort == "old") filtered = filtered.OrderBy(it => J.L(it.ContainsKey("ts") ? it["ts"] : 0)).ToList();
            else if (sort == "title") filtered = filtered.OrderBy(it => J.S(it.ContainsKey("title") ? it["title"] : ""), StringComparer.Ordinal).ToList();
            else filtered = filtered.OrderByDescending(it => J.L(it.ContainsKey("ts") ? it["ts"] : 0)).ToList();

            var page = filtered.Skip(offset).Take(limit).Select(it =>
            {
                var copy = new Dictionary<string, object>(it);
                if (!copy.ContainsKey("gameId")) copy["gameId"] = gameId;
                return copy;
            }).ToList();

            return new Dictionary<string, object>
            {
                ["total"] = filtered.Count,
                ["items"] = page,
                ["facets"] = facets,
            };
        }

        public Dictionary<string, object> AddHistory(Dictionary<string, object> entry)
        {
            lock (_lock)
            {
                string gid = J.S(entry["gameId"]), id = J.S(entry["id"]);
                History.RemoveAll(h => J.S(h["gameId"]) == gid && J.S(h["id"]) == id);
                History.Insert(0, entry);
                if (History.Count > 500) History.RemoveRange(500, History.Count - 500);
                SaveHistory();
                return entry;
            }
        }

        public Dictionary<string, object> UpdateHistory(string gid, string id, long at, Dictionary<string, object> patch, bool persist)
        {
            lock (_lock)
            {
                var entry = History.FirstOrDefault(h => J.S(h["gameId"]) == gid && J.S(h["id"]) == id && J.L(h["at"]) == at);
                if (entry == null) return null;
                foreach (var kv in patch) entry[kv.Key] = kv.Value;
                if (persist) SaveHistory();
                return entry;
            }
        }

        public List<Dictionary<string, object>> RemoveHistory(List<string> keys)
        {
            lock (_lock)
            {
                var set = new HashSet<string>(keys);
                var removed = History.Where(h => set.Contains(J.S(h["gameId"]) + ":" + J.S(h["id"]) + ":" + J.S(h["at"]))).ToList();
                History.RemoveAll(h => set.Contains(J.S(h["gameId"]) + ":" + J.S(h["id"]) + ":" + J.S(h["at"])));
                SaveHistory();
                return removed;
            }
        }

        public List<Dictionary<string, object>> ClearHistory()
        {
            lock (_lock)
            {
                var removed = History.ToList();
                History.Clear();
                SaveHistory();
                return removed;
            }
        }
    }

    public static class Content
    {
        static readonly Regex ImgRe = new Regex("<img[^>]+src=[\"']([^\"']+)[\"']", RegexOptions.IgnoreCase);
        static readonly Regex VideoRe = new Regex("<(?:video|source)[^>]+src=[\"']([^\"']+)[\"']", RegexOptions.IgnoreCase);
        static readonly Regex Mp4Re = new Regex("https?://[^\\s\"'<>]+?\\.(?:mp4|webm|mov|m4v)(?=[\"'\\s<>]|$)", RegexOptions.IgnoreCase);

        public static Dictionary<string, object> ParseExt(object raw)
        {
            if (raw is Dictionary<string, object>) return (Dictionary<string, object>)raw;
            try { return J.D(J.FromJson(J.S(raw))); } catch { return new Dictionary<string, object>(); }
        }

        public static void CollectUrls(object value, List<string> output, int depth = 0)
        {
            if (depth > 4 || value == null) return;
            var s = value as string;
            if (s != null)
            {
                if (Regex.IsMatch(s, "^https?://.+\\.(png|jpe?g|webp|gif)(\\?.*)?$", RegexOptions.IgnoreCase)) output.Add(s);
                return;
            }
            var dict = value as Dictionary<string, object>;
            if (dict != null)
            {
                object url;
                if (dict.TryGetValue("url", out url)) CollectUrls(url, output, depth + 1);
                foreach (var kv in dict)
                {
                    if (kv.Key == "name" || kv.Key == "url" || kv.Key == "status" || kv.Key == "uid") continue;
                    CollectUrls(kv.Value, output, depth + 1);
                }
                return;
            }
            var list = value as System.Collections.IEnumerable;
            if (list != null && !(value is string))
                foreach (var item in list) CollectUrls(item, output, depth + 1);
        }

        public static string PickCover(Dictionary<string, object> item, Dictionary<string, object> ext)
        {
            foreach (var key in new[] { "news-poster", "news-banner", "news_cover", "cover", "banner" })
            {
                if (!ext.ContainsKey(key)) continue;
                var urls = new List<string>();
                CollectUrls(ext[key], urls);
                if (urls.Count > 0) return urls[0];
            }
            var all = new List<string>();
            CollectUrls(ext, all);
            if (all.Count > 0) return all[0];
            var m = ImgRe.Match(J.S(item.ContainsKey("sContent") ? item["sContent"] : ""));
            return m.Success ? m.Groups[1].Value : null;
        }

        public static string Category(string gameId, Dictionary<string, object> raw)
        {
            var ch = J.Arr(raw.ContainsKey("sChanId") ? raw["sChanId"] : null).Select(J.S).ToList();
            switch (gameId)
            {
                case "ys":
                    if (ch.Contains("725")) return "漫画";
                    if (ch.Contains("721")) return "公告";
                    return "资讯";
                case "bh3":
                    if (ch.Contains("695")) return "公告";
                    if (ch.Contains("696")) return "活动";
                    if (ch.Contains("697")) return "补给";
                    return "资讯";
                case "sr":
                    return Text.Clean(J.S(raw.ContainsKey("sCategoryName") ? raw["sCategoryName"] : "")) ?? "资讯";
                case "zzz":
                    return ch.Contains("279") ? "公告" : "资讯";
                case "wd":
                    if (ch.Contains("51")) return "公告";
                    if (ch.Contains("52")) return "活动";
                    if (ch.Contains("50")) return "新闻";
                    return "资讯";
                case "planet":
                    if (ch.Contains("1264")) return "公告";
                    if (ch.Contains("1263")) return "活动";
                    if (ch.Contains("1265")) return "新闻";
                    return "资讯";
                case "nodusfall":
                    return "新闻";
                default:
                    return "资讯";
            }
        }

        public static Dictionary<string, object> Normalize(Game game, Dictionary<string, object> raw, string hint)
        {
            var ext = ParseExt(raw.ContainsKey("sExt") ? raw["sExt"] : null);
            var cats = new List<string>();
            if (!string.IsNullOrEmpty(hint)) cats.Add(hint);
            string derived = Category(game.Id, raw);
            if (!string.IsNullOrEmpty(derived) && !cats.Contains(derived)) cats.Add(derived);
            if (cats.Count == 0) cats.Add("资讯");
            return new Dictionary<string, object>
            {
                ["id"] = J.S(raw.ContainsKey("iInfoId") ? raw["iInfoId"] : ""),
                ["title"] = Text.Clean(J.S(raw.ContainsKey("sTitle") ? raw["sTitle"] : "")),
                ["intro"] = Text.Clean(J.S(raw.ContainsKey("sIntro") ? raw["sIntro"] : "")).Truncate(240),
                ["date"] = J.S(raw.ContainsKey("dtStartTime") ? raw["dtStartTime"] : (raw.ContainsKey("dtCreateTime") ? raw["dtCreateTime"] : "")),
                ["ts"] = Text.ToTs(J.S(raw.ContainsKey("dtCreateTime") ? raw["dtCreateTime"] : "")) > 0 ? Text.ToTs(J.S(raw["dtCreateTime"])) : Text.ToTs(J.S(raw.ContainsKey("dtStartTime") ? raw["dtStartTime"] : "")),
                ["cats"] = cats,
                ["cover"] = PickCover(raw, ext),
                ["kind"] = cats.Contains("漫画") ? "manga" : "article",
                ["channels"] = J.Arr(raw.ContainsKey("sChanId") ? raw["sChanId"] : null).Select(J.S).ToList(),
            };
        }

        public static Tuple<int, List<Dictionary<string, object>>> ContentPage(Game game, int channel, int page, int size)
        {
            string url = string.Format("{0}/app/{1}/getContentList?iPage={2}&iPageSize={3}&sLangKey=zh-cn&iChanId={4}&iOrder=0", game.ApiBase, game.AppId, page, size, channel);
            var data = Net.GetJson(url);
            if (J.I(data.ContainsKey("retcode") ? data["retcode"] : -1) != 0) throw new HttpException(J.S(data.ContainsKey("message") ? data["message"] : "接口错误"));
            var payload = J.D(data.ContainsKey("data") ? data["data"] : null);
            return Tuple.Create(J.I(payload.ContainsKey("iTotal") ? payload["iTotal"] : 0), J.Arr(payload.ContainsKey("list") ? payload["list"] : null).Select(J.D).ToList());
        }

        public static Dictionary<string, object> ContentDetail(Game game, Dictionary<string, object> item)
        {
            var channels = J.Arr(item.ContainsKey("channels") ? item["channels"] : null).Select(J.S).ToList();
            int channel = channels.Count > 0 ? int.Parse(channels[0]) : game.MainChannel;
            string url = string.Format("{0}/app/{1}/getContent?iInfoId={2}&iChanId={3}&sLangKey=zh-cn&iAround=0", game.ApiBase, game.AppId, Uri.EscapeDataString(J.S(item["id"])), channel);
            var data = Net.GetJson(url);
            if (J.I(data.ContainsKey("retcode") ? data["retcode"] : -1) != 0) throw new HttpException(J.S(data.ContainsKey("message") ? data["message"] : "详情接口错误"));
            var d = J.D(data.ContainsKey("data") ? data["data"] : null);
            var ext = ParseExt(d.ContainsKey("sExt") ? d["sExt"] : null);
            var images = new List<string>();
            if (J.S(item.ContainsKey("kind") ? item["kind"] : "") == "manga")
            {
                var urls = new List<string>();
                CollectUrls(ext, urls);
                images = urls.Distinct().ToList();
            }
            return new Dictionary<string, object>
            {
                ["id"] = J.S(item["id"]),
                ["title"] = Text.Clean(J.S(d.ContainsKey("sTitle") ? d["sTitle"] : "")) ?? J.S(item["title"]),
                ["intro"] = Text.Clean(J.S(d.ContainsKey("sIntro") ? d["sIntro"] : "")),
                ["date"] = J.S(d.ContainsKey("dtStartTime") ? d["dtStartTime"] : (item.ContainsKey("date") ? item["date"] : "")),
                ["ts"] = Text.ToTs(J.S(d.ContainsKey("dtCreateTime") ? d["dtCreateTime"] : "")) > 0 ? Text.ToTs(J.S(d["dtCreateTime"])) : (item.ContainsKey("ts") ? J.L(item["ts"]) : 0),
                ["html"] = Text.SanitizeHtml(J.S(d.ContainsKey("sContent") ? d["sContent"] : ""), game.Site),
                ["images"] = images,
                ["cover"] = PickCover(d, ext) ?? (item.ContainsKey("cover") ? item["cover"] : null),
                ["url"] = string.IsNullOrEmpty(game.DetailFormat) ? game.Site : string.Format(game.DetailFormat, item["id"]),
                ["fetchedAt"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            };
        }

        static readonly string[][] Bh2Cats = new[]
        {
            new[] { "new", "最新公告" },
            new[] { "version", "版本信息" },
            new[] { "gach", "祈愿信息" },
            new[] { "event", "活动介绍" },
        };

        public static List<Dictionary<string, object>> Bh2List()
        {
            var data = Net.GetJson("https://www.benghuai.com/news/getNotice", true, "https://www.benghuai.com/news/");
            var payload = J.D(data.ContainsKey("data") ? data["data"] : null);
            var items = new List<Dictionary<string, object>>();
            foreach (var pair in Bh2Cats)
            {
                foreach (var raw in J.Arr(payload.ContainsKey(pair[0]) ? payload[pair[0]] : null).Select(J.D))
                {
                    items.Add(new Dictionary<string, object>
                    {
                        ["id"] = J.S(raw.ContainsKey("id") ? raw["id"] : ""),
                        ["title"] = Text.Clean(J.S(raw.ContainsKey("title") ? raw["title"] : "")),
                        ["intro"] = "",
                        ["date"] = J.S(raw.ContainsKey("time") ? raw["time"] : ""),
                        ["ts"] = Text.ToTs(J.S(raw.ContainsKey("time") ? raw["time"] : "")),
                        ["cats"] = new List<string> { pair[1] },
                        ["cover"] = null,
                        ["kind"] = "article",
                        ["channels"] = new List<string> { pair[0] },
                    });
                }
            }
            return items;
        }

        public static Dictionary<string, object> Bh2Detail(Dictionary<string, object> item)
        {
            var data = Net.GetJson("https://www.benghuai.com/news/getNoticeByID?id=" + Uri.EscapeDataString(J.S(item["id"])), true, "https://www.benghuai.com/news/");
            var d = J.D(data.ContainsKey("data") ? data["data"] : null);
            return new Dictionary<string, object>
            {
                ["id"] = J.S(item["id"]),
                ["title"] = Text.Clean(J.S(d.ContainsKey("title") ? d["title"] : "")) ?? J.S(item["title"]),
                ["intro"] = item.ContainsKey("intro") ? item["intro"] : "",
                ["date"] = J.S(d.ContainsKey("time") ? d["time"] : (item.ContainsKey("date") ? item["date"] : "")),
                ["ts"] = Text.ToTs(J.S(d.ContainsKey("time") ? d["time"] : "")) > 0 ? Text.ToTs(J.S(d["time"])) : (item.ContainsKey("ts") ? J.L(item["ts"]) : 0),
                ["html"] = Text.SanitizeHtml(J.S(d.ContainsKey("text") ? d["text"] : ""), "https://www.benghuai.com/"),
                ["images"] = new List<string>(),
                ["cover"] = d.ContainsKey("banner_src_url") ? d["banner_src_url"] : (item.ContainsKey("cover") ? item["cover"] : null),
                ["url"] = "https://www.benghuai.com/news/?para=1_" + J.S(item["id"]),
                ["fetchedAt"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            };
        }

        public static List<Dictionary<string, object>> SyncGame(Game game, Action<Dictionary<string, object>> onProgress)
        {
            var merged = new Dictionary<string, Dictionary<string, object>>();
            var gate = new object();

            Action<List<Dictionary<string, object>>, string> absorb = (items, hint) =>
            {
                foreach (var raw in items)
                {
                    var item = Normalize(game, raw, hint);
                    lock (gate)
                    {
                        Dictionary<string, object> old;
                        if (merged.TryGetValue(J.S(item["id"]), out old))
                        {
                            var cats = J.Arr(old["cats"]).Select(J.S).ToList();
                            foreach (var c in J.Arr(item["cats"]).Select(J.S)) if (!cats.Contains(c)) cats.Add(c);
                            old["cats"] = cats;
                            old["kind"] = cats.Contains("漫画") ? "manga" : J.S(old["kind"]);
                            if (string.IsNullOrEmpty(J.S(old.ContainsKey("cover") ? old["cover"] : null)) && !string.IsNullOrEmpty(J.S(item["cover"]))) old["cover"] = item["cover"];
                        }
                        else merged[J.S(item["id"])] = item;
                    }
                }
            };

            if (game.Kind == "bh2")
            {
                onProgress?.Invoke(new Dictionary<string, object> { ["phase"] = "拉取公告列表", ["done"] = 0, ["total"] = 1 });
                foreach (var it in Bh2List()) merged[J.S(it["id"])] = it;
                onProgress?.Invoke(new Dictionary<string, object> { ["phase"] = "完成", ["done"] = 1, ["total"] = 1 });
            }
            else if (game.Kind == "content")
            {
                var first = ContentPage(game, game.MainChannel, 1, 100);
                int total = first.Item1;
                absorb(first.Item2, null);
                int pages = Math.Max(1, (total + 99) / 100);
                onProgress?.Invoke(new Dictionary<string, object> { ["phase"] = "同步列表 1/" + pages, ["done"] = 1, ["total"] = pages + game.Extra.Count });
                if (pages > 1)
                {
                    var options = new ParallelOptions { MaxDegreeOfParallelism = 4 };
                    Parallel.For(2, pages + 1, options, p =>
                    {
                        var page = ContentPage(game, game.MainChannel, p, 100);
                        absorb(page.Item2, null);
                    });
                    onProgress?.Invoke(new Dictionary<string, object> { ["phase"] = "同步列表", ["done"] = pages, ["total"] = pages + game.Extra.Count });
                }
                foreach (var feed in game.Extra)
                {
                    var page = ContentPage(game, feed.Key, 1, 200);
                    absorb(page.Item2, feed.Value);
                    onProgress?.Invoke(new Dictionary<string, object> { ["phase"] = "同步「" + feed.Value + "」", ["done"] = pages, ["total"] = pages + game.Extra.Count });
                }
            }

            return merged.Values.OrderByDescending(i => J.L(i["ts"])).ThenByDescending(i => J.S(i["id"])).ToList();
        }

        public static Dictionary<string, object> FetchDetail(Game game, Dictionary<string, object> item)
        {
            if (game.Kind == "bh2") return Bh2Detail(item);
            if (game.Kind == "content") return ContentDetail(game, item);
            throw new HttpException("该游戏暂不支持");
        }

        public static Tuple<List<string>, List<string>> CollectMedia(Dictionary<string, object> detail)
        {
            string html = J.S(detail.ContainsKey("html") ? detail["html"] : "");
            var images = new List<string>();
            var videos = new List<string>();
            foreach (Match m in ImgRe.Matches(html))
            {
                string u = m.Groups[1].Value;
                if (!u.Contains("video/snapshot") && !images.Contains(u)) images.Add(u);
            }
            foreach (Match m in VideoRe.Matches(html))
            {
                string u = m.Groups[1].Value;
                if (!u.Contains("video/snapshot") && !videos.Contains(u)) videos.Add(u);
            }
            foreach (Match m in Mp4Re.Matches(html))
            {
                string u = m.Value;
                if (!u.Contains("video/snapshot") && !videos.Contains(u)) videos.Add(u);
            }
            foreach (var u in J.Arr(detail.ContainsKey("images") ? detail["images"] : null).Select(J.S))
                if (u.StartsWith("http") && !images.Contains(u)) images.Add(u);
            string cover = J.S(detail.ContainsKey("cover") ? detail["cover"] : null);
            if (cover.StartsWith("http") && !images.Contains(cover)) images.Add(cover);
            return Tuple.Create(images.Where(u => u.StartsWith("http")).ToList(), videos.Where(u => u.StartsWith("http")).ToList());
        }
    }

    public static class MediaFiles
    {
        static string ExtOf(string url, string fallback)
        {
            try
            {
                string path = new Uri(url).AbsolutePath;
                var m = Regex.Match(path, "\\.([a-z0-9]{2,5})$", RegexOptions.IgnoreCase);
                if (m.Success) return "." + m.Groups[1].Value.ToLowerInvariant().Replace("jpeg", "jpg");
            }
            catch { }
            return fallback;
        }

        static string UniquePath(string dir, string baseName, string ext)
        {
            string path = Path.Combine(dir, baseName + ext);
            int i = 2;
            while (File.Exists(path)) path = Path.Combine(dir, baseName + "-" + (i++) + ext);
            return path;
        }

        static string EscapeHtml(string value)
        {
            return (value ?? "").Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;").Replace("\"", "&quot;");
        }

        public static Dictionary<string, object> SaveArticle(Game game, Dictionary<string, object> item, Dictionary<string, object> detail, Store store, Action<Dictionary<string, object>> onProgress)
        {
            string root = Path.Combine(J.S(store.Settings["downloadDir"]), Text.SafeName(game.Name, 30));
            string folder = Text.DatePrefix(J.S(item.ContainsKey("date") ? item["date"] : "")) + "_" + Text.SafeName(J.S(item["title"]));
            string dir = Path.Combine(root, folder);
            Directory.CreateDirectory(dir);

            string html = J.S(detail.ContainsKey("html") ? detail["html"] : "");
            var urls = new List<string>();
            foreach (Match m in Regex.Matches(html, "<img[^>]+src=[\"']([^\"']+)[\"']", RegexOptions.IgnoreCase))
                if (m.Groups[1].Value.StartsWith("http") && !urls.Contains(m.Groups[1].Value)) urls.Add(m.Groups[1].Value);
            foreach (var u in J.Arr(detail.ContainsKey("images") ? detail["images"] : null).Select(J.S))
                if (u.StartsWith("http") && !urls.Contains(u)) urls.Add(u);
            string cover = J.S(detail.ContainsKey("cover") ? detail["cover"] : null);
            if (cover.StartsWith("http") && !urls.Contains(cover)) urls.Add(cover);

            string imageDir = Path.Combine(dir, "images");
            Directory.CreateDirectory(imageDir);
            var mapping = new Dictionary<string, string>();
            long bytes = 0;
            int done = 0;
            for (int i = 0; i < urls.Count; i++)
            {
                string url = urls[i];
                try
                {
                    string ext = ExtOf(url, ".jpg");
                    string file = Path.Combine(imageDir, "img_" + (i + 1).ToString("000") + ext);
                    bytes += Net.Download(url, file);
                    mapping[url] = "images/img_" + (i + 1).ToString("000") + ext;
                }
                catch (Exception ex)
                {
                    try { File.AppendAllText(Path.Combine(store.DataDir, "download-errors.log"), DateTime.Now.ToString("s") + " " + url + " " + ex.Message + "\r\n"); } catch { }
                }
                done++;
                onProgress?.Invoke(new Dictionary<string, object> { ["stage"] = "images", ["done"] = done, ["total"] = urls.Count, ["bytes"] = bytes });
            }
            foreach (var kv in mapping) html = html.Replace(kv.Key, kv.Value);

            string md = Text.HtmlToMd(html, u => mapping.ContainsKey(u) ? mapping[u] : u);
            if (string.IsNullOrWhiteSpace(md)) md = string.Join("\n\n", mapping.Values.Select(v => "![图片](" + v + ")"));
            string metaLine = string.Join(" · ", new[] { game.Name, J.S(item.ContainsKey("date") ? item["date"] : ""), string.Join(" / ", J.Arr(item.ContainsKey("cats") ? item["cats"] : null).Select(J.S)) }.Where(x => !string.IsNullOrEmpty(x)));
            string title = J.S(item["title"]);
            string source = J.S(detail.ContainsKey("url") ? detail["url"] : "");
            string doc = "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><title>" + EscapeHtml(title) + "</title>" +
                "<style>body{font-family:'Segoe UI','Microsoft YaHei UI',sans-serif;background:#f6f6f8;color:#1b1b1f;margin:0;padding:32px}article{max-width:820px;margin:0 auto;background:#fff;border-radius:14px;padding:40px}img,video{max-width:100%;height:auto;border-radius:8px;display:block;margin:14px auto}p{white-space:pre-wrap;line-height:1.75}.meta{color:#6b6b73;font-size:13px;margin-bottom:24px}@media(prefers-color-scheme:dark){body{background:#1a1a1e;color:#e8e8ee}article{background:#242429}.meta{color:#a0a0ab}}</style></head>" +
                "<body><article><h1>" + EscapeHtml(title) + "</h1><div class=\"meta\">" + EscapeHtml(metaLine) + (string.IsNullOrEmpty(source) ? "" : " · <a href=\"" + EscapeHtml(source) + "\">官网原文</a>") + "</div>" + html + "</article></body></html>";
            File.WriteAllText(Path.Combine(dir, "content.html"), doc, new UTF8Encoding(false));
            File.WriteAllText(Path.Combine(dir, "content.md"), "# " + title + "\n\n> " + metaLine + (string.IsNullOrEmpty(source) ? "" : "\n> 原文：" + source) + "\n\n" + md + "\n", new UTF8Encoding(false));
            var meta = new Dictionary<string, object>
            {
                ["id"] = item["id"],
                ["gameId"] = game.Id,
                ["game"] = game.Name,
                ["title"] = title,
                ["date"] = item.ContainsKey("date") ? item["date"] : "",
                ["cats"] = item.ContainsKey("cats") ? item["cats"] : new List<string>(),
                ["url"] = source,
                ["downloadedAt"] = DateTime.Now.ToString("s"),
            };
            File.WriteAllText(Path.Combine(dir, "meta.json"), J.ToJson(meta), new UTF8Encoding(false));
            return new Dictionary<string, object> { ["dir"] = dir, ["images"] = mapping.Count, ["bytes"] = bytes };
        }

        public static Dictionary<string, object> SaveMedia(Game game, Dictionary<string, object> item, Dictionary<string, object> detail, Store store, List<string> types, Action<Dictionary<string, object>> onProgress)
        {
            var media = Content.CollectMedia(detail);
            var images = types.Contains("image") ? media.Item1 : new List<string>();
            var videos = types.Contains("video") ? media.Item2 : new List<string>();
            if (images.Count == 0 && videos.Count == 0)
                return new Dictionary<string, object> { ["skipped"] = true, ["reason"] = "这篇内容里没有对应的媒体" };

            string mediaRoot = Path.Combine(J.S(store.Settings["downloadDir"]), Text.SafeName(game.Name, 30), "媒体");
            string imageDir = Path.Combine(mediaRoot, "images");
            string videoDir = Path.Combine(mediaRoot, "videos");
            string logDir = Path.Combine(mediaRoot, "logs");
            Directory.CreateDirectory(imageDir);
            Directory.CreateDirectory(videoDir);
            Directory.CreateDirectory(logDir);
            string baseName = Text.DatePrefix(J.S(item.ContainsKey("date") ? item["date"] : "")) + "_" + Text.SafeName(J.S(item["title"]), 40);
            int total = images.Count + videos.Count;
            int done = 0;
            var records = new Dictionary<string, List<object>> { ["images"] = new List<object>(), ["videos"] = new List<object>() };

            Action<string, string, int> one = (url, kind, seq) =>
            {
                string bucket = kind == "image" ? "images" : "videos";
                string dir = kind == "image" ? imageDir : videoDir;
                string prefix = kind == "image" ? "img_" : "video_";
                try
                {
                    string ext = ExtOf(url, kind == "image" ? ".jpg" : ".mp4");
                    string suffix = total > 1 ? "_" + seq.ToString("00") : "";
                    string target = UniquePath(dir, baseName + suffix, ext);
                    long size = Net.Download(url, target, (got, tot) =>
                        onProgress?.Invoke(new Dictionary<string, object> { ["stage"] = kind == "image" ? "图片" : "视频", ["done"] = done, ["total"] = total, ["bytes"] = got, ["bytesTotal"] = tot, ["kind"] = kind }));
                    records[bucket].Add(new Dictionary<string, object> { ["url"] = url, ["file"] = target.Substring(mediaRoot.Length + 1).Replace('\\', '/'), ["bytes"] = size });
                }
                catch (Exception ex)
                {
                    records[bucket].Add(new Dictionary<string, object> { ["url"] = url, ["file"] = null, ["error"] = ex.Message });
                }
                done++;
                onProgress?.Invoke(new Dictionary<string, object> { ["stage"] = kind == "image" ? "图片" : "视频", ["done"] = done, ["total"] = total, ["bytes"] = 0, ["bytesTotal"] = 0, ["kind"] = kind });
            };

            for (int i = 0; i < images.Count; i++) one(images[i], "image", i + 1);
            for (int i = 0; i < videos.Count; i++) one(videos[i], "video", i + 1);

            var log = new Dictionary<string, object>
            {
                ["id"] = item["id"],
                ["gameId"] = game.Id,
                ["game"] = game.Name,
                ["title"] = item.ContainsKey("title") ? item["title"] : "",
                ["date"] = item.ContainsKey("date") ? item["date"] : "",
                ["url"] = detail.ContainsKey("url") ? detail["url"] : "",
                ["savedAt"] = DateTime.Now.ToString("s"),
                ["images"] = records["images"],
                ["videos"] = records["videos"],
            };
            File.WriteAllText(Path.Combine(logDir, baseName + ".json"), J.ToJson(log), new UTF8Encoding(false));

            int okImages = records["images"].Cast<Dictionary<string, object>>().Count(r => r["file"] != null);
            int okVideos = records["videos"].Cast<Dictionary<string, object>>().Count(r => r["file"] != null);
            if (okImages == 0 && okVideos == 0) throw new HttpException("媒体下载全部失败");
            return new Dictionary<string, object> { ["dir"] = mediaRoot, ["images"] = okImages, ["videos"] = okVideos, ["skipped"] = false };
        }
    }

    static class StrExt
    {
        public static string Truncate(this string value, int max)
        {
            if (value == null) return null;
            return value.Length <= max ? value : value.Substring(0, max);
        }
    }
}
