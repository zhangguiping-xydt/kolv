// Small, deterministic bilingual vocabulary for the offline source index.
const CONCEPTS = [
  ["check", "verify", "verified", "verification", "validate", "validated", "validation", "assert", "检查", "验证", "校验", "校对"],
  ["parse", "parser", "parsing", "解析", "读成"], ["format", "formatter", "格式化", "格式"],
  ["read", "load", "读取", "加载"], ["write", "save", "persist", "保存", "写入", "持久化"],
  ["create", "construct", "make", "构造", "创建", "新建", "建立", "拼装"], ["delete", "rm", "remove", "删除", "移除", "删掉"], ["update", "更新", "修改"],
  ["search", "find", "lookup", "搜索", "检索", "查找", "搜寻"], ["filter", "过滤"],
  ["auth", "authenticate", "authentication", "鉴权", "认证"], ["login", "登录"],
  ["user", "用户"], ["request", "请求"], ["response", "响应"], ["session", "会话"],
  ["redact", "redaction", "redacted", "scrub", "mask", "masking", "脱敏", "打码", "遮蔽"],
  ["upload", "上传"], ["download", "下载"], ["cache", "cached", "缓存"], ["file", "文件"],
  ["config", "configuration", "配置"], ["record", "记录"], ["transaction", "事务"],
  ["commit", "提交"], ["rollback", "restore", "restored", "revert", "undo", "恢复", "回退", "回滚", "还原"],
  ["after"], ["before"], ["previous", "old", "prior", "上次", "旧", "原来", "之前"], ["install", "installer", "installation", "installed", "安装"],
  ["fail", "fails", "failure", "failed", "error", "失败", "错误", "报错", "出错"], ["retry", "retried", "reattempt", "重试", "再试", "重复尝试"], ["timeout", "超时"],
  ["task", "任务"], ["skill", "技能"], ["evidence", "证据"], ["chain", "链"], ["hash", "哈希"],
  ["lock", "locked", "locking", "锁"], ["text", "paragraph", "文本", "文字", "段落"],
  ["preserve", "preserved", "unchanged", "保留", "保持", "原样"],
  ["directory", "dir", "folder", "目录", "文件夹"], ["path", "路径"], ["copy", "copytree", "复制", "拷贝"],
  ["replace", "overwrite", "覆盖", "替换", "替换为"], ["root", "根目录"], ["upgrade", "升级"], ["version", "版本"],
  ["prefix", "前缀"], ["suffix", "后缀"], ["environment", "env", "环境"], ["variable", "变量"],
  ["name", "名称", "名字"], ["command", "cmd", "命令"], ["option", "选项"], ["parameter", "param", "参数"],
  ["normalize", "normalization", "canonicalize", "规范化", "归一化"], ["match", "匹配"], ["compare", "比较"],
  ["resolve", "resolution", "求值"], ["category", "分类", "类别"], ["message", "消息"], ["relative", "相对"],
  ["encode", "encoding", "charset", "编码", "字符集"], ["decode", "decoding", "解码"], ["split", "拆成", "拆分", "分割"],
  ["sort", "sorted", "排序"], ["merge", "合并"], ["default", "默认"], ["index", "索引", "下标"],
  ["size", "大小", "尺寸"], ["length", "len", "长度"], ["key", "键"], ["value", "val", "值", "数值"],
  ["time", "时间"], ["date", "日期", "年月日"], ["number", "数字"], ["string", "str", "字符串"],

  // Source navigation, knowledge lifecycle and diagnostics
  ["lesson", "经验", "教训", "踩坑"], ["knowledge", "知识", "知识库"], ["vault", "全库", "知识仓库"],
  ["fresh", "freshness", "新鲜度", "时效性"], ["recheck", "revalidate", "复核", "重新验证", "重新校验"],
  ["conflict", "conflicting", "contradict", "contradiction", "冲突", "矛盾"],
  ["detect", "detection", "检测", "探测", "识别"], ["statement", "claim", "断言", "陈述", "语句"],
  ["source", "源码", "源代码"], ["location", "locate", "位置", "定位"], ["symbol", "符号"],
  ["module", "模块"], ["dependency", "dependencies", "depends", "依赖", "依赖关系"],
  ["call", "invoke", "invocation", "调用"], ["execution", "execute", "执行"],
  ["diagram", "mermaid", "flowchart", "图表", "流程图", "时序图", "拓扑图", "关系图"],
  ["architecture", "架构", "拓扑"], ["build", "generate", "generation", "draw", "构建", "生成", "绘制", "画出"],
  ["estimate", "estimation", "估计", "估算", "预估"], ["compute", "calculate", "calculation", "计算", "怎么算"],
  ["saving", "savings", "节省", "节约", "省下", "省了"], ["raw", "原始"], ["page", "页面", "网页"],
  ["budget", "预算"], ["usage", "用量"], ["baseline", "基准"], ["coverage", "覆盖率"],
  ["payment", "支付", "付款"], ["invoice", "发票"], ["refund", "退款"], ["balance", "余额"],
  ["duplicate", "duplicated", "重复"], ["delivery", "deliver", "投递", "配送"], ["notification", "通知"],
  ["price", "价格"], ["discount", "折扣"], ["inventory", "库存"],

  // Common transformations and value types in library documentation
  ["flatten", "flattening", "扁平化", "展平", "展开"], ["deep", "deeply", "深层", "多层", "深度"],
  ["nested", "nest", "嵌套"], ["truncate", "truncation", "截断", "截短", "截取"],
  ["omission", "ellipsis", "省略", "省略号"], ["has", "exists", "existence", "存在"],
  ["difference", "diff", "相差", "相隔", "差距", "差值", "差集", "差异"],
  ["exclude", "excluding", "排除", "剔除"], ["zip", "拉链", "逐项配对"],
  ["kebab", "短横线命名", "连字符命名"], ["callback", "回调"], ["debounce", "防抖"],
  ["throttle", "限流", "节流"], ["delay", "delayed", "延时", "推迟", "延迟"], ["backoff", "退避"],
  ["calendar", "日历"], ["quarter", "季度"], ["leap", "闰年", "闰"],
  ["currency", "货币", "币种", "人民币"], ["amount", "金额"], ["locale", "localization", "地区", "当地", "本地化"],
  ["language", "语言"], ["negotiate", "negotiation", "协商"], ["preference", "preferred", "偏好"],
  ["direction", "方向"], ["millisecond", "毫秒"],
  ["expand", "扩展", "扩大"], ["crop", "裁剪图片", "裁切", "截出"], ["resize", "缩放", "调整大小", "缩小"],
  ["rotate", "rotation", "旋转"], ["angle", "角度"], ["canvas", "画布"], ["orientation", "朝向"],
  ["thumbnail", "缩略图"], ["grayscale", "greyscale", "灰度", "灰度图"],
  ["coordinate", "坐标", "座标"], ["rectangle", "矩形"], ["aspect", "宽高比", "纵横比"],
  ["brightness", "亮度"], ["contrast", "对比度"], ["photo", "照片"],

  // Collections and transformations
  ["list", "array", "列表", "数组"], ["dict", "dictionary", "mapping", "字典", "映射"],
  ["item", "element", "元素", "条目"], ["tuple", "元组"], ["pair", "成对", "二元组"],
  ["set", "集合"], ["sequence", "seq", "序列"], ["nth", "第几个", "第n个", "按索引"], ["powerset", "幂集", "所有子集"], ["iter", "iterate", "iterable", "iterator", "迭代"],
  ["group", "grouping", "分组", "聚合", "分成组"], ["chunk", "分块", "分片", "块数"], ["slice", "切片"], ["range", "区间", "范围"],
  ["window", "窗口"], ["slide", "sliding", "滑动"], ["count", "计数", "数量"],
  ["first", "第一个", "首个", "首行"], ["last", "最后一个", "末尾", "最后"], ["bound", "bounds", "越界", "边界"],
  ["limit", "限制", "上限"], ["empty", "空值", "为空"], ["order", "顺序", "次序", "订单"],
  ["reverse", "reversed", "倒序", "反转", "逆序"], ["unique", "distinct", "uniq", "deduplicate", "dedup", "去重", "唯一"],
  ["max", "maximum", "最大", "最高"], ["min", "minimum", "最小", "最低"],
  ["rank", "ranking", "top", "排名", "排行", "名次"], ["score", "分数", "评分", "得分"],
  ["sum", "total", "求和", "总和"], ["average", "mean", "平均"], ["random", "随机"],
  ["add", "append", "insert", "增加", "新增", "添加", "插入"], ["drop", "dropped", "skip", "跳过", "丢弃"],
  ["get", "fetch", "获取", "取出"], ["convert", "conversion", "转换", "转为"], ["spell", "spelled", "拼写"], ["noun", "名词"], ["uncountable", "不可数"],
  ["predicate", "谓词"], ["condition", "conditional", "条件"], ["boolean", "bool", "布尔"],
  ["start", "begin", "起始", "开始", "开端"], ["end", "结束", "终点", "尾部", "末端"], ["input", "输入"], ["output", "输出"],

  // Text, numbers and display
  ["word", "单词", "词语", "词汇"], ["line", "多行", "行号"], ["space", "whitespace", "空格", "空白", "空白字符", "空白符"],
  ["char", "character", "字符"], ["terminal", "终端", "控制台"], ["title", "标题"], ["indent", "indentation", "缩进"],
  ["upper", "uppercase", "大写", "上界"], ["lower", "lowercase", "小写", "下界", "下限"], ["case", "大小写"],
  ["camel", "camelcase", "驼峰"], ["underscore", "snake", "下划线", "蛇形"],
  ["dash", "hyphen", "dashes", "连字符", "短横线"], ["plural", "复数", "复数化"], ["singular", "单数"],
  ["trim", "strip", "lstrip", "rstrip", "去掉", "去除", "去空格", "去尾", "裁剪"], ["pad", "padding", "填充"],
  ["separator", "delimiter", "分隔符", "分隔"], ["substring", "子串"], ["quote", "引号", "引用"],
  ["tab", "制表符"], ["comma", "逗号"], ["escape", "转义"], ["natural", "自然语言"],
  ["render", "渲染"], ["template", "模板"], ["align", "alignment", "对齐"], ["center", "居中"],
  ["left", "左侧", "开头"], ["right", "右侧"], ["width", "宽度"], ["height", "高度"],
  ["table", "表格", "表名"], ["row", "行数"], ["column", "col", "每列", "按列", "列名", "首列", "列宽", "列数"], ["cell", "单元格"],
  ["color", "colour", "颜色", "彩色"], ["rgb", "真彩色", "三原色"], ["blend", "mix", "混合"], ["channel", "通道"],
  ["red", "红色"], ["green", "绿色"], ["blue", "蓝色"], ["image", "图片", "图像"],
  ["integer", "int", "整数"], ["float", "浮点", "浮点数"], ["decimal", "小数点", "小数", "十进制"],
  ["binary", "二进制"], ["byte", "字节"], ["precision", "精度"], ["round", "取整", "四舍五入"],
  ["ceil", "ceiling", "向上取整"], ["floor", "向下取整"], ["negative", "负数"], ["positive", "正数"],
  ["unit", "单位"], ["metric", "公制"], ["ordinal", "序数"], ["scientific", "科学记数法"],

  // Structured documents, markup and query languages
  ["node", "节点"], ["tag", "标签"], ["child", "children", "子节点", "子元素"],
  ["parent", "父级", "父节点", "父元素"], ["sibling", "兄弟节点", "同级"],
  ["descendant", "后代", "子孙"], ["ancestor", "祖先"], ["next", "下一个", "后一个"],
  ["select", "selector", "selection", "选择", "选择器"],
  ["document", "doc", "文档"], ["section", "章节", "分节"],
  ["style", "样式"], ["heading", "标题级别"], ["font", "字体"], ["picture", "插图"],
  ["break", "分页符"], ["link", "超链接"], ["html"], ["xml"], ["css"], ["sql"],
  ["comment", "注释"], ["keyword", "关键字", "关键词"],
  ["identifier", "标识符"], ["alias", "别名"], ["expression", "表达式"],
  ["wrap", "包裹", "包围", "换行", "折行"], ["unwrap", "解包裹"],

  // Persistence, platform conventions and diagnostics
  ["store", "存放", "存储到"], ["contain", "contains", "包含"],
  ["upsert", "插入或更新"], ["clear", "清空", "清理"], ["purge", "清除"],
  ["log", "logger", "logging", "日志"], ["level", "级别", "等级"], ["exception", "异常"],
  ["debug", "调试"], ["trace", "跟踪"], ["warning", "warn", "警告"], ["context", "上下文"],
  ["bind", "binding", "绑定"], ["catch", "捕获"], ["sink", "输出目标"], ["flush", "刷新"],
  ["app", "application", "应用程序"], ["platform", "平台"], ["system", "系统"],
  ["site", "全局", "系统级"], ["state", "状态值"], ["home", "主目录"],
  ["valid", "validity", "有效", "合法"], ["email", "邮件", "邮箱"], ["domain", "域名"],
  ["address", "地址"], ["phone", "手机号码", "手机号"], ["credit", "信用"], ["card", "卡号"],
  ["uuid"], ["json"], ["ipv4"], ["ipv6"], ["ip"], ["iso"], ["utc", "协调世界时"],
  ["offset", "偏移", "时差"], ["local", "本地"], ["zone", "区域"], ["tz", "时区信息"],
  ["rule", "规则"], ["interval", "间隔"], ["between", "之间"], ["until", "截至"],
  ["hsl"], ["hsv"], ["css3"],

  // Common library vocabulary, including joined legacy names (isleap,
  // copytree) and abbreviations which occur inside longer identifiers.
  ["is"], ["tree", "树", "目录树"], ["recursive", "recursively", "递归"],
  ["archive", "归档", "压缩包"], ["move", "移动", "搬移"], ["rename", "重命名"],
  ["extract", "unpack", "unzip", "解包", "解压"],
  ["mkdir", "建目录"], ["extension", "扩展名"], ["wildcard", "通配符"], ["pattern", "模式", "匹配式"],
  ["leading", "前导"], ["trailing", "尾随"], ["multiline", "多行文本"], ["common", "公共", "共同"],
  ["dedent", "取消缩进"], ["shorten", "缩短"], ["newline", "换行符"],
  ["base64", "b64"], ["unicode", "统一码"], ["utf8"], ["hex", "hexadecimal", "十六进制", "十六进制数"],
  ["median", "中位数"], ["variance", "方差"], ["deviation", "标准差"], ["even", "偶数"], ["odd", "奇数"],
  ["arithmetic", "算术"], ["geometric", "几何"], ["weighted", "加权"], ["absolute", "绝对"],
  ["pixel", "像素", "像素点"], ["resample", "resampling", "重采样"],
  ["percent", "percentage", "百分比", "百分数", "百分制"], ["fraction", "fractional", "分数值"],
  ["falsy", "falsey", "假值", "虚值"], ["compact", "压实"], ["intersection", "intersect", "交集"],
  ["property", "attribute", "属性", "字段", "attr", "标签属性"], ["storage", "对象存储", "存储"], ["object", "对象"], ["clamp", "constrain", "钳制", "截到范围内"],
  ["join", "连接起来", "拼接", "连成"], ["conjunction", "连词", "连接词"],
  ["descending", "降序", "从大到小"], ["ascending", "升序", "从小到大"],
  ["weekend", "周末", "双休日"], ["business", "业务", "营业"], ["workday", "工作日"],
  ["disconnect", "disconnected", "断开", "断线"], ["reuse", "reusing", "复用"],

  // Time, storage and network
  ["timestamp", "时间戳"], ["timezone", "时区"], ["duration", "delta", "时长", "时间差"],
  ["second", "秒", "秒数"], ["minute", "分钟"], ["hour", "小时"], ["day", "天数", "天", "几号"],
  ["weekday", "星期", "星期几", "周几"], ["week", "每周", "一周", "周"], ["month", "月份", "每月"], ["year", "年份", "年"],
  ["schedule", "scheduler", "调度"], ["period", "周期"], ["expire", "expiration", "expiry", "expired", "stale", "outdated", "过期", "失效", "陈旧"],
  ["database", "db", "数据库"], ["class", "类名"], ["schema", "结构定义"], ["query", "查询"],
  ["open", "打开"], ["close", "关闭"], ["stream", "流式", "数据流"], ["buffer", "缓冲"],
  ["serialize", "serialization", "dump", "序列化", "导出"], ["deserialize", "反序列化"],
  ["header", "请求头", "响应头", "标头", "报文头"], ["cookie", "会话标识"], ["redirect", "重定向"],
  ["permanent", "永久"], ["temporary", "temp", "临时", "临时目录"], ["status", "状态"], ["code", "状态码"],
  ["connect", "connection", "连接"], ["server", "服务端", "服务器"], ["client", "客户端"],
  ["url", "链接", "网址"], ["host", "主机"], ["port", "端口"], ["protocol", "scheme", "协议"],
  ["proxy", "代理"], ["compression", "compress", "压缩", "压缩文件"],
  ["send", "发送"], ["receive", "接收"], ["token", "令牌"], ["permission", "权限"],
  ["event", "事件"], ["queue", "队列"], ["thread", "线程"], ["process", "进程"],
  ["async", "asynchronous", "异步"], ["cancel", "取消"], ["parallel", "并行"], ["batch", "批量"],
];

export const aliases = new Map(CONCEPTS.flatMap(group => group.map(word => [word, group[0]] as const)));
const han = new RegExp([...aliases.keys()].filter(w => /\p{Script=Han}/u.test(w))
  .sort((a, b) => b.length - a.length).join("|"), "gu");

export const stopWords = new Set([
  "the", "and", "from", "what", "where", "which", "when", "how", "this", "that", "are", "was", "does", "do", "we",
  "is", "in", "to", "on", "of", "an", "if", "at", "by", "it", "can", "with", "for", "function", "method", "code", "implementation",
  "fix", "bug", "should", "must", "return", "returns", "result", "expected", "whether", "not", "only", "also", "than",
  "without", "its", "instead", "true", "false", "none", "self", "use", "using", "doesn", "but", "into", "or", "as", "be",
]);

function normalize(word: string): string {
  const known = aliases.get(word);
  if (known || stopWords.has(word)) return known ?? word;
  const stem = word.endsWith("ies") ? word.slice(0, -3) + "y"
    : word.length > 3 ? word.replace(/(?<![su])s$/, "") : word;
  const root = stem.replace(/(?:ing|ed|ize|erize)$/, "");
  return aliases.get(stem) ?? aliases.get(root) ?? aliases.get(root + "e") ?? stem;
}

export function terms(identifier: string): string[] {
  const parts = identifier.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .replace(/([a-z])\d+(?=[a-z])/gi, "$1 ")
    // Resource savings and persisting data are different senses of "save".
    .replace(/\b(tokens?|bytes?|time|cost|money)[\s_]+saved\b/gi, "$1 saving");
  const result = new Set<string>();
  for (const word of parts.toLowerCase().match(/[a-z][a-z\d]+/g) ?? []) {
    const term = normalize(word);
    result.add(term);
    // Directional affixes and names such as topN carry useful intent even
    // when the other part alone would be too generic to rank.
    if (/^(from|to)[a-z]{3,}$/.test(word)) {
      const tail = word.replace(/^(from|to)/, "");
      if (aliases.has(tail)) result.add(aliases.get(tail)!);
    }
    if (/^(top|bottom)[kn]$/.test(word)) result.add(word.startsWith("top") ? "max" : "min");
    // Split joined names only if both components are known. Keep the original for exact matches.
    if (aliases.has(term) || word.length > 24) continue;
    for (let i = 2; i <= word.length - 3; i++) {
      const a = aliases.get(word.slice(0, i));
      const b = a && aliases.get(word.slice(i));
      if (a && b) {
        result.add(a);
        result.add(b);
        break;
      }
    }
  }
  return [...result];
}

// A MIME type is a single protocol value. Its components (text, image,
// plain, etc.) are rarely requests for methods with those names.
export function withoutMediaTypes(task: string) {
  return task.replace(/\b(?:text|application|image|audio|video)\/[\w.+-]+/gi, " header ");
}

export function queryTerms(task: string, compounds?: Set<string>): Set<string> {
  task = withoutMediaTypes(task)
    .replace(/\beven (?=if\b|when\b|though\b)/gi, "")
    // Location questions describe the search, not extra implementation constraints.
    .replace(/^(\s*where (?:is|are) .+?) (?:defined|implemented|located)(?=[?.! ]*$)/i, "$1");
  const words = terms(task.replace(/\broll(?:ed|s)?\s+back\b/gi, "rollback"));
  const query = new Set(words.filter(word => !stopWords.has(word)).slice(0, 32));
  for (const word of task.match(han) ?? []) {
    query.add(aliases.get(word)!);
    if (query.size >= 40) break;
  }
  // Preserve which concepts have independent support from a whole phrase.
  // A lone generic term must still pass the stricter brief-mode checks.
  const compound = (term: string) => {
    query.add(term);
    compounds?.add(term);
  };
  // Do not treat every occurrence of 图 (as in 图片 or 视图) as a diagram.
  if (/(?:调用|依赖|模块|架构|关系|拓扑)图/u.test(task)) query.add("diagram");
  if ((query.has("photo") || query.has("image")) && query.has("direction")) query.add("orientation");
  if (query.has("image") && /裁剪/.test(task)) query.add("crop");
  if (query.has("diagram") && query.has("dependency")) query.add("architecture");
  if (query.has("diagram") && query.has("call")) query.add("sequence");
  if (query.has("expire") && /过期|失效|陈旧|\b(?:expired|stale|outdated)\b/i.test(task)) query.add("fresh");
  if (/\bsav(?:e[ds]?|ing)\s+tokens\b/i.test(task)) query.add("saving");
  // Interpret phrases before scoring individual words. Expand into concepts,
  // not specific library symbols, so the same query works across languages.
  if (query.has("title") && query.has("document")) query.add("heading");
  if (query.has("list") && query.has("falsy")) compound("compact");
  if (query.has("list") && /共有|共同|都(?:包含|有)|相交|\b(?:shared|common)\b/i.test(task)) compound("intersection");
  if (query.has("duplicate") && (query.has("delete") || /不重复|without duplicates/i.test(task))) compound("unique");
  if (query.has("directory") && query.has("recursive")) query.add("tree");
  if (query.has("space") && query.has("leading") && (query.has("delete") || query.has("trim"))) compound("dedent");
  if (query.has("sort") && query.has("descending")) query.add("reverse");
  if (/上限|上界/.test(task)) query.add("upper");
  if (query.has("lower") && query.has("upper") && (query.has("bound") || query.has("limit"))) compound("clamp");
  if (query.has("percent") && /显示|展示|display/i.test(task)) query.add("format");
  if (query.has("join") && (query.has("conjunction") || query.has("language"))) {
    query.add("list");
    query.add("format");
  }
  if (query.has("connect") && query.has("disconnect") && (query.has("reuse") || /是否|判断|check|whether/i.test(task))) query.add("drop");
  if (query.has("redirect") && /地址|location/i.test(task)) query.add("location");
  if (query.has("pixel") && query.has("read")) query.add("get");

  if (query.has("workday") || /\b(?:business|working) days?\b/i.test(task)) {
    query.add("business");
    query.add("day");
  }
  if (query.has("day") && /加(?:上|几个|若干|\d)|往后|推后/.test(task)) query.add("add");
  if (query.has("list") && query.has("exclude")) compound("difference");
  if (query.has("list") && query.has("split") && query.has("length")) compound("chunk");
  if (!query.has("camel") && query.has("dash") && query.has("lower") && query.has("word")) compound("kebab");
  if (query.has("camel") || query.has("kebab")) query.add("case");
  if (query.has("list") && query.has("index") && /相同|同一|same|corresponding/i.test(task)) compound("zip");
  if (query.has("time") && query.has("difference")) query.add("duration");
  if (query.has("currency") && /显示|展示|display/i.test(task)) query.add("format");
  if (query.has("quarter") && query.has("last")) query.add("end");
  if (query.has("aspect") && query.has("max")) query.add("thumbnail");
  if (query.has("locale") && query.has("preference")) query.add("negotiate");
  if (query.has("callback") && /重新计时|reset.*timer/i.test(task)) compound("debounce");
  // Expand ambiguous units only in context.
  if (query.has("terminal") && query.has("column")) query.add("cell");
  if (query.has("index") && query.has("bound")) query.add("nth");
  return query;
}

// Distinguish the requested operation from other words describing its
// arguments, e.g. parsing a formatted value vs formatting a parsed value.
export function operationTerms(query: Set<string>) {
  const focused = new Set<string>();
  for (const word of ["intersection", "difference", "zip", "debounce", "throttle", "clamp", "camel", "kebab", "sort", "retry", "serialize", "deserialize"]) {
    if (query.has(word)) focused.add(word);
  }
  if (query.has("parse")) focused.add("parse");
  else if (query.has("format")) focused.add("format");
  if (focused.has("format") || focused.has("parse")) {
    for (const subject of ["date", "duration", "currency", "percent", "url"]) {
      if (query.has(subject)) focused.add(subject);
    }
  }
  return focused;
}
