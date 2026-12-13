/** Offline, bounded recognition. Preserve explicit scope and the source line.
 * Never convert a documented fallback into evidence about a deployment. */
export type Phase = "current" | "planned" | "retired" | "default";
export interface Claim {
  topic: string;
  value: string;
  phase: Phase;
}

const uncertain =
  /(?:\b(?:if|unless|when|might|maybe|could|would|should|except|will|formerly|previously|tomorrow|yesterday|planned|proposed|example|probably|until|next|historically|only|not|but|assuming|instead|sometimes)\b|[?？]|计划|拟用|可能|曾经|此前|以前|是否|如果|假设|示例|例如|只有|除非|将于|下周|明天|据说|建议|暂定|取决于|有时|尚未|并非)/i;
const current = (topic: string, value: string): Claim => ({ topic, phase: "current", value });

// Single literal, optionally followed by a separate explanatory sentence.
// Avoid guessing where an unquoted multi-word fallback ends.
function documentedDefault(row: string): Claim | undefined {
  const first = row.split(/(?<=[.。!！])(?:\s+|(?=[\p{Script=Han}]))/u, 1)[0];
  if (uncertain.test(first) || /条件|有效期|未设置|未配置|时默认|为例/.test(first)) return;
  const literal =
    /^(?:\x60|\*\*)?([\p{L}\p{N}_. -]{1,80}?)(?:\x60|\*\*)?(?:\s+(?:now )?defaults? to\s+|\s*默认(?:值)?(?:为|是|使用)\s*)(.+)$/iu.exec(
      first,
    );
  if (!literal) return;
  const rhs = literal[2].replace(/[.。!！]$/, "");
  const quoted = /^(?:\x60([^\x60]+)\x60|\*\*([^*]+)\*\*|"([^"]+)")(.*)$/.exec(rhs);
  const tail = quoted?.[4]?.trim() ?? "";
  // Accept explanatory clauses only. A scope ("for …") or alternative
  // ("or …") changes the claim, so abstain rather than dropping it.
  if (
    tail &&
    !/^(?:[;；:：]|[—–]|,\s*(?:which|so)\b|to (?:avoid|keep|allow|reduce|prevent)\b|and (?:is|can|supports|accepts|controls|must)\b)/i.test(
      tail,
    )
  )
    return;
  const value = (quoted?.[1] ?? quoted?.[2] ?? quoted?.[3] ?? rhs).replace(/^"([^"]+)"$/, "$1");
  if (
    !/^[\p{L}\p{N}_./+-]{1,100}$/u.test(value) &&
    !/^[\w-]{1,32} (?:mode|seconds?|minutes?|hours?|days?|bytes?)$/i.test(value)
  )
    return;
  return { phase: "default", topic: literal[1].trim(), value };
}

function runtimeMinimum(row: string): Claim | undefined {
  if (!/\b(?:node(?:\.?js)?|python)\s/i.test(row)) return;
  const text = row
    .replace(/\*\*/g, "")
    .replace(/\x60/g, "")
    .replace(/\bnodejs\b/gi, "Node.js");
  if (
    uncertain.test(text) ||
    /no longer|obsolete|deprecated|unsupported|future|end of life|dropped|without support|not supported|removed|requires? .*? for |\b(?:may|previous|old|older|legacy|prior|former|historical|upcoming)\b/i.test(
      text,
    )
  )
    return;
  // Declarative lower bounds can be written without a comparator. Keep
  // historical releases and requirements for a specific feature out.
  const explicit =
    /^(?:the )?minimum (?:supported )?(Node(?:\.js)?|Python) version(?: for [\w./@-]+)? is v?(\d+(?:\.\d+){0,2})(?: in alignment with [\w./@-]+)?$/i.exec(
      text,
    ) ??
    /^(?:(?:the current version of )?[\w./@-]+ (?:is [\w -]{1,80}, and )?)?requires? at least (Node(?:\.js)?|Python) v?(\d+(?:\.\d+){0,2})$/i.exec(
      text,
    );
  if (explicit)
    return current(/^node/i.test(explicit[1]) ? "Node.js minimum" : "Python minimum", explicit[2]);
  // Retain only the lowest *explicit* floor. Bare recommended versions
  // are not requirements and upper bounds are not inferred here.
  const match =
    /^(?:(?:runtime|requirements?|prerequisites?)\s*:\s*|support for |(?:[\w.-]+ (?:officially )?)?(?:requires?|supports?)\s+|run (?:from|in) [^.!?]{1,80} with )?(Node(?:\.js)?|Python)\s+(.+)$/i.exec(
      text,
    );
  if (!match) return;
  const name = /^node/i.test(match[1]) ? "Node.js" : "Python";
  const rest = match[2];
  // One claim per line. Don't rank a Python floor against Node versions,
  // parse a version prefix out of a prerelease or promote an optional tool.
  const other = name === "Python" ? /\bnode(?:\.js)?\b/i : /\bpython\b/i;
  if (other.test(rest) || /\b(?:optional|for|suggested|preferred)\b/i.test(rest)) return;
  const floors: string[] = [];
  for (const m of rest.matchAll(
    /(?:^|\b(?:Node(?:\.js)?|Python)\s+)(?:(?:≥|>=)\s*v?(\d+(?:\.\d+){0,2})|v?(\d+(?:\.\d+){0,2})(?:\+|(?=–\d)| or (?:later|higher|newer)\b))(?=$|[\s,;)–])/gi,
  )) {
    const suffix = rest.slice(m.index + m[0].length);
    if (/^\s*(?:\(\s*)?(?:is\s+)?recommended\b/i.test(suffix)) continue;
    floors.push(m[1] ?? m[2]);
  }
  if (!floors.length) return;
  const rank = (version: string) => version.split(".").map(Number).concat([0, 0]);
  floors.sort((a, b) => {
    const x = rank(a),
      y = rank(b);
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
  return current(name + " minimum", floors[0]);
}

// Keep environmental qualifiers in the topic. Require an explicit current
// marker on "runs on" to avoid treating a compatibility statement as live.
function deployment(row: string): Claim | undefined {
  if (/\b(?:and|or|since|from|until|after|before|during|every|starting|temporarily|just|still)\b/i.test(row))
    return;
  const runs =
    /^(?:the |our )?([\w.-][\w. -]{0,59}?) (?:(?:now|currently) runs on ([\w.+/-]+)|runs on ([\w.+/-]+) (?:now|currently))$/i.exec(
      row,
    );
  if (runs) return current(runs[1], runs[2] ?? runs[3]);
  const tool =
    /^(?:我们)?(?:目前|当前|现在)(?:我们)?(?:使用|采用|用)\s*([\p{L}\p{N}.+_-]{1,40}?)\s*(?:来进行|进行|用于|来处理|来做)\s*([\p{L}\p{N}. -]{2,60})$/u.exec(
      row,
    );
  if (tool) return current(tool[2], tool[1]);
  const changed =
    /^([\p{L}\p{N}._ -]{2,60}?)(?:(?:从|自)(?:昨晚|昨天|今早|今天|本周|本月|现在)起|目前|现已|已经|已|现在)(?:改用|改为使用|切换到了?|换成了?)\s*([\p{L}\p{N}._+/-]{1,60})$/u.exec(
      row,
    );
  if (changed) return current(changed[1], changed[2]);
}

export function explicitProse(line: string): Claim | undefined {
  if (/defaults? to|默认/i.test(line)) return documentedDefault(line);
  const row = line
    .replace(/\*\*([^*\n]+)\*\*|\x60([^\x60\n]+)\x60/g, (_, strong, code) => strong ?? code)
    .trim();
  const minimum = row
    .split(/[.!]\s+(?=[A-Z])/)
    .map(runtimeMinimum)
    .find(Boolean);
  if (minimum) return minimum;
  if (uncertain.test(row) || /[\n;；]|(?:^|\s)(?:may|might|used to)\s|[。.!]\s+[A-Z]/.test(row)) return;

  if (
    /将|下月|明年|下学期|原定|不再|过往|过去|也许|考虑|打算|准备|希望|暂时|偶尔|之前|以前|失败|取消|回滚|或|若|还未|不使用|[，,].*[，,]/.test(
      row,
    )
  )
    return;
  const service = deployment(row);
  if (service) return service;
  // "Staging is now on A for B" names the environment, not a global setting.
  const scoped =
    /^(production|staging|development|prod|test|qa|dev|preview)\s+(?:is now on|now uses|has switched to)\s+(.{1,100}?)\s+for\s+(?:the )?(.{1,64})$/i.exec(
      row,
    );
  if (scoped) return current(scoped[1] + " " + scoped[3], scoped[2]);
  const venue =
    /^(?:the |our )?(.{1,60}?) (?:(?:now|currently) (?:meets|takes place|is held|gathers)|is (?:now|currently) held) (?:at|in) (.{1,120})$/i.exec(
      row,
    );
  if (
    venue &&
    !/\b(?:on|every|at \d|during|or|and|except|from|through|starting|after|before|temporarily)\b/i.test(
      venue[2],
    )
  )
    return current(venue[1] + " venue", venue[2]);

  const relocation =
    /^([\p{L}\p{N}· -]{2,50}?)(?:(?:的)?(?:地址|地点|场地)(?:已|已经)?(?:改成了|改为|变更为|换成了)|(?:本周|这周|本月|这个月|这学期|本学期)(?:换去了|改到了|搬到了))([\p{L}\p{N}· -]{2,60})$/u.exec(
      row,
    );
  if (
    relocation &&
    !/[年月日号]|上周|上月|昨|原来|上学期|接口|邮件|网络|服务|回调|端口|IP|服务器/i.test(
      relocation[1] + relocation[2],
    )
  )
    return current(relocation[1] + "地点", relocation[2]);

  // Relative dates must already be in effect. Never activate a future plan
  // by parsing a date against the reader's current clock.
  const meeting =
    /^(?:(?:从|自)?(?:本月|这个月|本周|这周|今天|现在)起[，, ]*)?([\p{L}\p{N}· -]{1,60}?)(?:目前|现在|固定|改|都|就|定期)?在(.{1,100}?)(?:举行|开会|举办|碰面|集合|召开)$/u.exec(
      row,
    );
  if (
    meeting &&
    !/将|下个|明年|开始|若|原来|之前|原定|上周|上月|昨|[年月日号，,]|或|不再|取消|也许|可能|不在|暂时|改期/.test(
      row.replace(/^(?:从|自)?(?:本月|这个月|本周|这周|今天|现在)起[，, ]*/, ""),
    )
  )
    return current(meeting[1] + "地点", meeting[2]);
}
