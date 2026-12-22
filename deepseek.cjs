const zlib = require("node:zlib");
const { createHash } = require("node:crypto");
const path = require("node:path");
// CNY per million tokens. Source and assumptions in docs/DEEPSEEK.md
const rates = new Map([
  ["deepseek-flash", [2, 0.04, 8]],
  ["deepseek-v4-flash", [2, 0.04, 8]],
  ["deepseek-pro", [9, 0.3, 27]],
  ["deepseek-v4-pro", [9, 0.3, 27]],
]);
function peak(time) {
  const d = new Date(time + 8 * 3600000),
    h = d.getUTCHours(),
    day = d.getUTCDay();
  const md = 100 * (d.getUTCMonth() + 1) + d.getUTCDate();
  if (
    d.getUTCFullYear() === 2026 &&
    [
      [101, 103],
      [215, 223],
      [404, 406],
      [501, 505],
      [619, 621],
      [925, 927],
      [1001, 1007],
    ].some(([a, b]) => md >= a && md <= b)
  )
    return false;
  return day >= 1 && day <= 5 && ((h >= 9 && h < 12) || (h >= 14 && h < 18));
}
function price(provider, model, time, input, cache, output) {
  const rate = rates.get(model);
  if (provider !== "deepseek-official" || !rate || !time) return null;
  return (
    ((input * rate[0] + cache * rate[1] + output * rate[2]) *
      (peak(time) ? 1 : 0.5)) /
    1e6
  );
}
function consume(s, x) {
  const d = x.data || {};
  if (x.type === "session") {
    s.id = x.id;
    s.created = x.createdAt;
    s.time = x.createdAt;
    s.project = path.basename(x.cwd || "");
    s.parent = x.parentSession?.replace(/^session-/, "") || "";
  }
  if (Number.isFinite(x.time)) s.time = x.time;
  if (x.type === "session/title" && typeof d.title === "string")
    s.title = d.title.slice(0, 65);
  if (x.type === "request/context") {
    s.provider = d.provider;
    s.model = d.model;
  }
  if (x.type === "turn/start") s.state = "进行中";
  if (x.type === "turn/end")
    s.state =
      d.reason === "completed"
        ? "已完成"
        : d.reason === "failed"
          ? "失败"
          : "已取消";
  if (x.type === "job/registered" || x.type === "job/settled") {
    const id = "job-" + d.jobId;
    s.tasks[id] = {
      name: d.kind || "后台任务",
      time: s.time,
      state:
        x.type === "job/registered"
          ? "进行中"
          : { failed: "失败", killed: "已取消", completed: "已完成" }[
              d.status
            ] || "未知",
    };
  }
  const u = d.usage;
  if (!u) return;
  const input = u.inputTokens + (u.cacheWriteTokens || 0),
    cache = u.cacheReadTokens || 0,
    output = u.outputTokens;
  if (
    ![input, cache, output].every((v) => Number.isSafeInteger(v) && v >= 0) ||
    (u.totalTokens != null && u.totalTokens !== input + cache + output)
  ) {
    s.errors++;
    return;
  }
  const provider = d.provider || s.provider,
    model = d.model || s.model || "未记录";
  const key = createHash("sha256")
    .update(
      JSON.stringify([
        x.time,
        x.type,
        input,
        cache,
        output,
        d.message || d.summary,
      ]),
    )
    .digest("hex");
  s.events.push([
    x.time,
    model,
    input,
    cache,
    output,
    price(provider, model, x.time, input, cache, output),
    key,
  ]);
}
// Node decodes one independent Zstandard frame per call. Resume at incomplete frame.
function frames(s, buf) {
  if (!zlib.zstdDecompressSync) throw Error("Zstandard requires Node 22.15+");
  let offset = 0;
  while (offset < buf.length) {
    let result;
    try {
      result = zlib.zstdDecompressSync(buf.subarray(offset), {
        info: true,
        maxOutputLength: 128 * 1024 * 1024,
      });
    } catch (e) {
      if (e.code !== "Z_BUF_ERROR") s.errors++;
      break;
    }
    if (!result.engine.bytesWritten) break;
    offset += result.engine.bytesWritten;
    for (const line of result.buffer.toString().split("\n")) {
      if (!line.trim()) continue;
      try {
        consume(s, JSON.parse(line));
      } catch {
        s.errors++;
      }
    }
  }
  return offset;
}
function unique(all) {
  const seen = new Set();
  for (const s of all
    .filter((s) => s.app === "DeepSeek")
    .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id))) {
    delete s.provider;
    const original = s.events.length;
    s.events = s.events
      .filter((e) => {
        if (seen.has(e[6])) return false;
        seen.add(e[6]);
        return true;
      })
      .map((e) => e.slice(0, 6));
    s.duplicates = original - s.events.length;
  }
}
module.exports = { consume, price, peak, frames, unique };
