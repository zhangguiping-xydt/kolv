import { createHmac, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { recall } from "./living-knowledge.js";

type Channel = "cli" | "mcp" | "web" | "api";
type Feedback = "useful" | "wrong" | "stale" | "miss";
type Event = {
  id: string;
  at: number;
  channel: Channel;
  query: string;
  result: string;
  actionable: boolean;
  withheld: boolean;
  lesson: boolean;
};
const DAY = 86400000;
const duration = 30 * DAY;
const dir = (root: string) => path.join(root, ".kolv", "usage-study");
const save = (file: string, record: unknown) =>
  fs.writeFileSync(file, JSON.stringify(record) + "\n", { flag: "wx", mode: 0o600 });
const read = (file: string) => JSON.parse(fs.readFileSync(file, "utf8"));
const config = (folder: string) => {
  const file = path.join(folder, "config.json");
  if (!fs.existsSync(file)) return;
  if (fs.lstatSync(folder).isSymbolicLink() || fs.lstatSync(file).isSymbolicLink())
    throw new Error("Unsafe study path");
  const { start, key, zone } = read(file);
  if (!Number.isSafeInteger(start) || !/^[0-9a-f]{64}$/.test(key) || typeof zone !== "string")
    throw new Error("Invalid study configuration");
  const stopped = fs.existsSync(path.join(folder, "stopped.json"));
  return { start: Number(start), key: String(key), zone, stopped };
};

// The study is separate from ordinary vault telemetry. It measures explicit
// memory lookups only. No query, title, slug or solution goes into this log.
export function recordLookup(
  root: string,
  channel: Channel,
  task: string,
  report: ReturnType<typeof recall>,
  when?: Record<string, string>,
) {
  try {
    const folder = dir(root);
    const state = config(folder);
    const at = Date.now();
    if (!state || state.stopped || at < state.start || at >= state.start + duration || !task.trim()) return;
    const fingerprint = (value: string) => createHmac("sha256", state.key).update(value).digest("hex");
    const id = randomUUID();
    const event: Event = {
      id,
      at,
      channel,
      query: fingerprint(when ? JSON.stringify([task, Object.entries(when).sort()]) : task.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ")),
      result: fingerprint(JSON.stringify(report)),
      actionable: report.lessons.length > 0 || report.topics.some((t) => !!t.current),
      withheld:
        !!report.conditionMismatch || !!report.ambiguousAlias || report.stale.length > 0 ||
        report.topics.some((t) => t.status === "review" || t.status === "conflict"),
      lesson: report.lessons.length > 0,
    };
    save(path.join(folder, id + ".event"), event);
    return id;
  } catch {
    // A full disk or unavailable study folder must not break a lookup.
    return;
  }
}

// A passing test says nothing about a user's satisfaction with an answer.
export function recordCheck(root: string, outcome: "verified" | "failed" | "withheld") {
  try {
    const folder = dir(root);
    const state = config(folder);
    const at = Date.now();
    if (state && !state.stopped && at >= state.start && at < state.start + duration)
      save(path.join(folder, randomUUID() + ".check"), { at, outcome });
  } catch {
    // Optional statistics must never affect the verification result.
  }
}

export function usageStudy(root: string, action: string, id?: string, rating?: string) {
  const folder = dir(root);
  if (action === "start") {
    if (fs.existsSync(folder)) throw new Error("A study already exists. Use study report to inspect it.");
    fs.mkdirSync(folder, { mode: 0o700 });
    fs.writeFileSync(path.join(folder, ".gitignore"), "*\n", { flag: "wx", mode: 0o600 });
    save(path.join(folder, "config.json"), {
      start: Date.now(),
      key: randomBytes(32).toString("hex"),
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
  }
  const state = config(folder);
  if (!state) throw new Error("No study here. Run study start for this vault.");
  if (action === "stop" && !state.stopped) {
    save(path.join(folder, "stopped.json"), { at: Date.now() });
    state.stopped = true;
  }
  if (action === "rate") {
    const at = Date.now();
    if (state.stopped || at < state.start || at >= state.start + duration)
      throw new Error("Study is not active");
    if (!id || !/^[-a-f0-9]{36}$/.test(id) || !fs.existsSync(path.join(folder, id + ".event")))
      throw new Error("Unknown observation ID");
    if (!rating || !["useful", "wrong", "stale", "miss"].includes(rating))
      throw new Error("Rate as useful, wrong, stale or miss");
    save(path.join(folder, id + ".rating"), { at, rating });
  } else if (!["start", "report", "stop"].includes(action))
    throw new Error("Expected study start, report, rate or stop");

  const events: Event[] = [];
  let invalid = 0;
  const checks = { verified: 0, failed: 0, withheld: 0 };
  for (const file of fs.readdirSync(folder)) {
    if (/^[-a-f0-9]{36}\.check$/.test(file)) {
      try {
        const { at, outcome } = read(path.join(folder, file));
        if (!Number.isSafeInteger(at) || at < state.start || at >= state.start + duration ||
            !Object.hasOwn(checks, outcome)) throw new Error();
        checks[outcome as keyof typeof checks]++;
      } catch {
        invalid++;
      }
      continue;
    }
    if (!/^[-a-f0-9]{36}\.event$/.test(file)) continue;
    try {
      const event = read(path.join(folder, file));
      if (
        event.id + ".event" !== file ||
        !Number.isSafeInteger(event.at) ||
        event.at < state.start ||
        event.at >= state.start + duration ||
        !["cli", "web", "mcp", "api"].includes(event.channel) ||
        !/^[0-9a-f]{64}$/.test(event.query) ||
        !/^[0-9a-f]{64}$/.test(event.result)
      )
        throw new Error();
      events.push(event);
    } catch {
      invalid++;
    }
  }
  events.sort((a, b) => a.at - b.at);
  const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: state.zone });
  const days = new Set<string>();
  const seen = new Map<string, { day: string; result: string }>();
  const ratings = { useful: 0, wrong: 0, stale: 0, miss: 0 };
  let repeatedAcrossDays = 0,
    changedOnReturn = 0;
  const receipts = events.map((e) => {
    const day = calendar.format(e.at);
    days.add(day);
    const last = seen.get(e.query);
    if (last && last.day !== day) {
      repeatedAcrossDays++;
      if (last.result !== e.result) changedOnReturn++;
    }
    seen.set(e.query, { day, result: e.result });
    const file = path.join(folder, e.id + ".rating");
    let feedback: Feedback | undefined;
    if (fs.existsSync(file)) {
      try {
        const label = read(file).rating;
        if (!Object.hasOwn(ratings, label)) throw new Error();
        feedback = label as Feedback;
        ratings[feedback]++;
      } catch {
        invalid++;
      }
    }
    return { id: e.id, at: new Date(e.at).toISOString(), channel: e.channel, feedback };
  });
  const end = state.start + duration;
  return {
    status: state.stopped ? "stopped" : Date.now() >= end ? "expired" : "active",
    start: new Date(state.start).toISOString(),
    end: new Date(end).toISOString(),
    timeZone: state.zone,
    observations: events.length,
    activeDates: [...days],
    distinctQueries: seen.size,
    repeatedAcrossDays,
    changedOnReturn,
    currentOrLesson: events.filter((e) => e.actionable).length,
    withheld: events.filter((e) => e.withheld).length,
    withLesson: events.filter((e) => e.lesson).length,
    ratings,
    checks,
    unrated: receipts.filter((e) => !e.feedback).length,
    invalid,
    receipts,
  };
}
