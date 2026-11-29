using System.Collections.Generic;
using System.Linq;

namespace MihoyoLite
{
    public class Game
    {
        public string Id, Name, En, Tagline, Site, News, Accent, Accent2, Motif, Kind;
        public string ApiBase, AppId, DetailFormat;
        public int MainChannel;
        public List<KeyValuePair<int, string>> Extra = new List<KeyValuePair<int, string>>();
    }

    public static class Games
    {
        public static readonly List<Game> All = new List<Game>
        {
            new Game { Id = "bh2", Name = "崩坏学园2", En = "Honkai Gakuen 2", Tagline = "少女们超越「命运」的决意之歌", Site = "https://www.benghuai.com/index/", News = "https://www.benghuai.com/news/", Accent = "#F27BA6", Accent2 = "#7ED0E8", Motif = "gakuen", Kind = "bh2" },
            new Game { Id = "bh3", Name = "崩坏3", En = "Honkai Impact 3rd", Tagline = "为世界上所有的美好而战", Site = "https://bh3.mihoyo.com/main", News = "https://bh3.mihoyo.com/main/news", Accent = "#4FA3E3", Accent2 = "#8B7BF0", Motif = "valkyrie", Kind = "content", ApiBase = "https://act-api-takumi-static.mihoyo.com/content_v2_user", AppId = "b9d5f96cd69047eb", MainChannel = 693, DetailFormat = "https://bh3.mihoyo.com/news/693/{0}",
                Extra = new List<KeyValuePair<int, string>> { new KeyValuePair<int, string>(705, "角色档案"), new KeyValuePair<int, string>(703, "圣痕") } },
            new Game { Id = "wd", Name = "未定事件簿", En = "Tears of Themis", Tagline = "你是我心动的唯一真相", Site = "https://wd.mihoyo.com/main", News = "https://wd.mihoyo.com/main", Accent = "#B0556B", Accent2 = "#E4C08B", Motif = "themis", Kind = "content", ApiBase = "https://wd.mihoyo.com/content_v2", AppId = "15", MainChannel = 49, DetailFormat = "https://wd.mihoyo.com/information/detail/{0}" },
            new Game { Id = "ys", Name = "原神", En = "Genshin Impact", Tagline = "踏入充满冒险的神奇世界", Site = "https://ys.mihoyo.com/main/", News = "https://ys.mihoyo.com/main/news", Accent = "#C9A063", Accent2 = "#3E7F8F", Motif = "anemo", Kind = "content", ApiBase = "https://act-api-takumi-static.mihoyo.com/content_v2_user", AppId = "16471662a82d418a", MainChannel = 719, DetailFormat = "https://ys.mihoyo.com/main/news/detail/{0}",
                Extra = new List<KeyValuePair<int, string>> { new KeyValuePair<int, string>(725, "漫画") } },
            new Game { Id = "sr", Name = "崩坏：星穹铁道", En = "Honkai: Star Rail", Tagline = "愿此行，终抵群星", Site = "https://sr.mihoyo.com/main", News = "https://sr.mihoyo.com/main/news", Accent = "#8A7BE8", Accent2 = "#D9B26A", Motif = "starrail", Kind = "content", ApiBase = "https://api-takumi-static.mihoyo.com/content_v2_user", AppId = "1963de8dc19e461c", MainChannel = 255, DetailFormat = "https://sr.mihoyo.com/news/{0}" },
            new Game { Id = "zzz", Name = "绝区零", En = "Zenless Zone Zero", Tagline = "世界全剧终，欢迎来到新艾利都", Site = "https://zzz.mihoyo.com/main/", News = "https://zzz.mihoyo.com/main/news", Accent = "#F0C420", Accent2 = "#FF5C39", Motif = "zzz", Kind = "content", ApiBase = "https://api-takumi-static.mihoyo.com/content_v2_user", AppId = "706fd13a87294881", MainChannel = 273, DetailFormat = "https://zzz.mihoyo.com/news/{0}" },
            new Game { Id = "planet", Name = "星布谷地", En = "Petit Planet", Tagline = "在星球上，慢慢生活", Site = "https://planet.mihoyo.com/home", News = "https://planet.mihoyo.com/news", Accent = "#86C27A", Accent2 = "#F2D06B", Motif = "planet", Kind = "content", ApiBase = "https://act-api-takumi-static.mihoyo.com/content_v2_user", AppId = "26702175a73c4f67", MainChannel = 1262, DetailFormat = "https://planet.mihoyo.com/news/detail/{0}",
                Extra = new List<KeyValuePair<int, string>> { new KeyValuePair<int, string>(1264, "公告"), new KeyValuePair<int, string>(1263, "活动"), new KeyValuePair<int, string>(1265, "新闻") } },
            new Game { Id = "yyjl", Name = "崩坏：因缘精灵", En = "Honkai: Nexus Anima", Tagline = "幸福测试进行中", Site = "https://yyjl.mihoyo.com/", News = "https://yyjl.mihoyo.com/", Accent = "#E79AC4", Accent2 = "#9C7BE0", Motif = "sprite", Kind = "none" },
            new Game { Id = "nodusfall", Name = "源初之结", En = "Nodusfall", Tagline = "尚未揭晓的旅程", Site = "https://nodusfall.mihoyo.com/home", News = "https://nodusfall.mihoyo.com/news", Accent = "#6FA8DC", Accent2 = "#C9D6E8", Motif = "knot", Kind = "content", ApiBase = "https://act-api-takumi-static.mihoyo.com/content_v2_user", AppId = "24e9cffb534749ad", MainChannel = 1342, DetailFormat = "https://nodusfall.mihoyo.com/news/{0}",
                Extra = new List<KeyValuePair<int, string>> { new KeyValuePair<int, string>(1347, "世界观") } },
        };

        public static Game Get(string id)
        {
            return All.FirstOrDefault(g => g.Id == id);
        }
    }
}
