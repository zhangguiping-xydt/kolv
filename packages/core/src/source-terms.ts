// Small, deterministic bilingual vocabulary for the offline source index.
const CONCEPTS = [
  ["check", "verify", "verified", "verification", "validate", "validated", "validation", "assert", "检查", "验证", "校验", "校对"],
  ["parse", "parser", "parsing", "解析", "读成", "拆成"], ["format", "formatter", "格式化", "格式"],
  ["read", "load", "读取", "加载"], ["write", "save", "persist", "保存", "写入", "持久化"],
  ["create", "construct", "make", "构造", "创建", "新建", "建立", "拼装"], ["delete", "remove", "删除", "移除"], ["update", "更新", "修改"],
  ["search", "find", "lookup", "搜索", "检索", "查找", "搜寻"], ["filter", "过滤"],
  ["auth", "authenticate", "authentication", "鉴权", "认证"], ["login", "登录"],
  ["user", "用户"], ["request", "请求"], ["response", "响应"], ["session", "会话"],
  ["redact", "redaction", "redacted", "scrub", "mask", "masking", "脱敏", "打码", "遮蔽"],
  ["upload", "上传"], ["download", "下载"], ["cache", "cached", "缓存"], ["file", "文件"],
  ["config", "configuration", "配置"], ["record", "记录"], ["transaction", "事务"],
  ["commit", "提交"], ["rollback", "restore", "restored", "revert", "undo", "恢复", "回退", "回滚", "还原"],
  ["previous", "old", "prior", "上次", "旧", "原来", "之前"], ["install", "installer", "installation", "installed", "安装"],
  ["fail", "fails", "failure", "failed", "error", "失败", "错误", "报错", "出错"], ["retry", "reattempt", "重试", "再试", "重复尝试"], ["timeout", "超时"],
  ["task", "任务"], ["skill", "技能"], ["evidence", "证据"], ["chain", "链"], ["hash", "哈希"],
  ["lock", "locked", "locking", "锁"], ["text", "paragraph", "文本", "文字", "段落"],
  ["preserve", "preserved", "unchanged", "保留", "保持", "原样"],
  ["directory", "dir", "folder", "目录", "文件夹"], ["path", "路径"], ["copy", "copytree", "复制", "拷贝"],
  ["replace", "overwrite", "覆盖", "替换"], ["root", "根目录"], ["upgrade", "升级"], ["version", "版本"],
  ["prefix", "前缀"], ["suffix", "后缀"], ["environment", "env", "环境"], ["variable", "变量"],
  ["name", "名称", "名字"], ["command", "cmd", "命令"], ["option", "选项"], ["parameter", "param", "参数"],
  ["normalize", "normalization", "canonicalize", "规范化", "归一化"], ["match", "匹配"], ["compare", "比较"],
  ["resolve", "resolution", "求值"], ["category", "分类", "类别"], ["message", "消息"], ["relative", "相对"],
  ["encode", "encoding", "charset", "编码", "字符集"], ["decode", "decoding", "解码"], ["split", "拆分", "分割"],
  ["sort", "sorted", "排序"], ["merge", "合并"], ["default", "默认"], ["index", "索引", "下标"],
  ["size", "大小", "尺寸"], ["length", "len", "长度"], ["key", "键"], ["value", "val", "值"],
  ["time", "时间"], ["date", "日期"], ["number", "数字"], ["string", "str", "字符串"],

  // Source navigation, knowledge lifecycle and diagnostics
  ["lesson", "经验", "教训", "踩坑"], ["knowledge", "知识", "知识库"], ["vault", "全库", "知识仓库"],
  ["fresh", "freshness", "新鲜度", "时效性"], ["recheck", "revalidate", "复核", "重新验证", "重新校验"],
  ["conflict", "conflicting", "contradict", "contradiction", "冲突", "矛盾"],
  ["detect", "detection", "检测", "探测", "识别"], ["statement", "claim", "断言", "陈述"],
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
  ["currency", "货币", "币种", "人民币"], ["amount", "金额"], ["locale", "localization", "地区", "本地化"],
  ["language", "语言"], ["negotiate", "negotiation", "协商"], ["preference", "preferred", "偏好"],
  ["direction", "方向"], ["millisecond", "毫秒"],
  ["expand", "扩展", "扩大"], ["crop", "裁剪图片", "裁切", "截出"], ["resize", "缩放", "调整大小", "缩小"],
  ["rotate", "rotation", "旋转"], ["angle", "角度"], ["canvas", "画布"], ["orientation", "朝向"],
  ["thumbnail", "缩略图"], ["grayscale", "greyscale", "灰度", "灰度图"],
  ["coordinate", "坐标"], ["rectangle", "矩形"], ["aspect", "宽高比", "纵横比"],
  ["brightness", "亮度"], ["contrast", "对比度"], ["photo", "照片"],

  // Collections and transformations
  ["list", "array", "列表", "数组"], ["dict", "dictionary", "mapping", "字典", "映射"],
  ["item", "element", "元素", "条目"], ["tuple", "元组"], ["pair", "成对", "二元组"],
  ["set", "集合"], ["sequence", "seq", "序列"], ["nth", "第几个", "第n个", "按索引"], ["powerset", "幂集", "所有子集"], ["iter", "iterate", "iterable", "iterator", "迭代"],
  ["group", "grouping", "分组", "聚合", "分成组"], ["chunk", "分块", "分片", "块数"], ["slice", "切片"], ["range", "区间", "范围"],
  ["window", "窗口"], ["slide", "sliding", "滑动"], ["count", "计数", "数量"],
  ["first", "第一个", "首个", "首行"], ["last", "最后一个", "末尾", "最后"], ["bound", "bounds", "越界", "边界"],
  ["limit", "限制", "上限"], ["empty", "空值", "为空"], ["order", "顺序", "次序", "订单"],
  ["reverse", "reversed", "倒序", "反转", "逆序"], ["unique", "distinct", "去重", "唯一"],
  ["max", "maximum", "最大", "最高"], ["min", "minimum", "最小", "最低"],
  ["rank", "ranking", "top", "排名", "排行", "名次"], ["score", "分数", "评分", "得分"],
  ["sum", "total", "求和", "总和"], ["average", "mean", "平均"], ["random", "随机"],
  ["add", "append", "insert", "增加", "新增", "添加", "插入"], ["drop", "skip", "跳过", "丢弃"],
  ["get", "fetch", "获取", "取出"], ["convert", "conversion", "转换", "转为"], ["spell", "spelled", "拼写"], ["noun", "名词"], ["uncountable", "不可数"],
  ["predicate", "谓词"], ["condition", "conditional", "条件"], ["boolean", "bool", "布尔"],
  ["start", "begin", "起始", "开始", "开端"], ["end", "结束", "终点", "尾部", "末端"], ["input", "输入"], ["output", "输出"],

  // Text, numbers and display
  ["word", "单词", "词语", "词汇"], ["line", "多行", "行号"], ["space", "whitespace", "空格", "空白", "空白字符"],
  ["char", "character", "字符"], ["terminal", "终端", "控制台"], ["title", "标题"], ["indent", "indentation", "缩进"],
  ["upper", "uppercase", "大写"], ["lower", "lowercase", "小写"], ["case", "大小写"],
  ["camel", "camelcase", "驼峰"], ["underscore", "snake", "下划线", "蛇形"],
  ["dash", "hyphen", "dashes", "连字符", "短横线"], ["plural", "复数", "复数化"], ["singular", "单数"],
  ["trim", "strip", "lstrip", "rstrip", "去除", "去空格", "去尾", "裁剪"], ["pad", "padding", "填充"], ["wrap", "换行", "折行"],
  ["separator", "delimiter", "分隔符", "分隔"], ["substring", "子串"], ["quote", "引号", "引用"],
  ["tab", "制表符"], ["comma", "逗号"], ["escape", "转义"], ["natural", "自然语言"],
  ["render", "渲染"], ["template", "模板"], ["align", "alignment", "对齐"], ["center", "居中"],
  ["left", "左侧", "开头"], ["right", "右侧"], ["width", "宽度"], ["height", "高度"],
  ["table", "表格", "表名"], ["row", "行数"], ["column", "col", "列", "按列"], ["cell", "单元格"],
  ["color", "colour", "颜色", "彩色"], ["rgb", "真彩色", "三原色"], ["blend", "mix", "混合"], ["channel", "通道"],
  ["red", "红色"], ["green", "绿色"], ["blue", "蓝色"], ["image", "图片", "图像"],
  ["integer", "int", "整数"], ["float", "浮点", "浮点数"], ["decimal", "小数点", "小数", "十进制"],
  ["binary", "二进制"], ["byte", "字节"], ["precision", "精度"], ["round", "取整", "四舍五入"],
  ["ceil", "ceiling", "向上取整"], ["floor", "向下取整"], ["negative", "负数"], ["positive", "正数"],
  ["unit", "单位"], ["metric", "公制"], ["ordinal", "序数"], ["scientific", "科学记数法"],

  // Time, storage and network
  ["timestamp", "时间戳"], ["timezone", "时区"], ["duration", "delta", "时长", "时间差"],
  ["second", "秒", "秒数"], ["minute", "分钟"], ["hour", "小时"], ["day", "天数", "天", "几号"],
  ["weekday", "星期"], ["week", "每周", "星期几", "一周", "周"], ["month", "月份", "每月"], ["year", "年份", "年"],
  ["schedule", "scheduler", "调度"], ["period", "周期"], ["expire", "expiration", "expiry", "expired", "stale", "outdated", "过期", "失效", "陈旧"],
  ["database", "db", "数据库"], ["class", "类名"], ["schema", "结构定义"], ["query", "查询"],
  ["open", "打开"], ["close", "关闭"], ["stream", "流式", "数据流"], ["buffer", "缓冲"],
  ["serialize", "serialization", "dump", "序列化", "导出"], ["deserialize", "反序列化"],
  ["header", "请求头", "响应头", "标头", "报文头"], ["cookie", "会话标识"], ["redirect", "重定向"],
  ["permanent", "永久"], ["temporary", "temp", "临时"], ["status", "状态"], ["code", "状态码"],
  ["connect", "connection", "连接"], ["server", "服务端", "服务器"], ["client", "客户端"],
  ["url", "链接", "网址"], ["host", "主机"], ["port", "端口"], ["protocol", "scheme", "协议"],
  ["proxy", "代理"], ["compression", "compress", "压缩"],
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
    for (let i = 3; i <= word.length - 3; i++) {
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

export function queryTerms(task: string): Set<string> {
  task = withoutMediaTypes(task);
  const words = terms(task.replace(/\broll(?:ed|s)?\s+back\b/gi, "rollback"));
  const query = new Set(words.filter(word => !stopWords.has(word)).slice(0, 32));
  for (const word of task.match(han) ?? []) {
    query.add(aliases.get(word)!);
    if (query.size >= 40) break;
  }
  // Do not treat every occurrence of 图 (as in 图片 or 视图) as a diagram.
  if (/(?:调用|依赖|模块|架构|关系|拓扑)图/u.test(task)) query.add("diagram");
  if ((query.has("photo") || query.has("image")) && query.has("direction")) query.add("orientation");
  if (query.has("image") && /裁剪/.test(task)) query.add("crop");
  if (query.has("diagram") && query.has("dependency")) query.add("architecture");
  if (query.has("diagram") && query.has("call")) query.add("sequence");
  if (query.has("expire") && /过期|失效|陈旧|\b(?:expired|stale|outdated)\b/i.test(task)) query.add("fresh");
  if (/\bsav(?:e[ds]?|ing)\s+tokens\b/i.test(task)) query.add("saving");
  // Compound concepts bridge common descriptions and concise API names.
  if (query.has("list") && query.has("exclude")) query.add("difference");
  if (query.has("list") && query.has("split") && query.has("length")) query.add("chunk");
  if (query.has("dash") && query.has("lower") && query.has("word")) query.add("kebab");
  if (query.has("list") && query.has("index") && /相同|同一|same|corresponding/i.test(task)) query.add("zip");
  if (query.has("time") && query.has("difference")) query.add("duration");
  if (query.has("currency") && /显示|展示|display/i.test(task)) query.add("format");
  if (query.has("quarter") && query.has("last")) query.add("end");
  if (query.has("aspect") && query.has("max")) query.add("thumbnail");
  if (query.has("locale") && query.has("preference")) query.add("negotiate");
  if (query.has("callback") && /重新计时|reset.*timer/i.test(task)) query.add("debounce");
  // Expand ambiguous units only in context.
  if (query.has("terminal") && query.has("column")) query.add("cell");
  if (query.has("index") && query.has("bound")) query.add("nth");
  return query;
}
