const dsh = require("./deepseek.cjs");
const quota = require("./quota.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  home = require("node:os").homedir();
const join = path.join,
  port = 47631,
  host = "127.0.0.1",
  cache = new Map();
const roots = [
  ["DeepSeek", join(home, ".dsh", "sessions")],
  ["Antigravity", join(home, ".gemini", "antigravity", "brain")],
  ["Codex", join(home, ".codex", "sessions")],
  [
    "Codex ②",
    join(process.env.LOCALAPPDATA || home, "Codex-Second", "home", "sessions"),
  ],
];
function fresh(id, app) {
  return {
    id,
    app,
    title: "",
    project: "",
    parent: "",
    children: [],
    tasks: {},
    state: "未知",
    time: 0,
    model: "",
    events: [],
    fallback: [],
    prev: [0, 0, 0],
    seen: new Set(),
    errors: 0,
  };
}
function record(s, u, m, codex = false) {
  let cache = +(codex ? u.cached_input_tokens : u.cache_read_tokens) || 0,
    input = +u.input_tokens || 0;
  s.events.push([
    s.time,
    m,
    Math.max(0, input - (codex ? cache : 0)),
    cache,
    +u.output_tokens || 0,
  ]);
}
function ag(s, x) {
  s.time = Date.parse(x.created_at) || s.time;
  let c = String(x.content || ""),
    calls = x.tool_calls || [];
  if (x.type === "USER_INPUT" && !s.title)
    s.title = (c.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/)?.[1] || c)
      .trim()
      .slice(0, 65);
  if (x.model) {
    s.model = x.model;
    record(s, x, x.model);
  }
  s.state =
    {
      CANCELED: "已取消",
      CANCELLED: "已取消",
      FAILED: "失败",
      ERROR: "失败",
      RUNNING: "进行中",
    }[x.status] ||
    (x.type === "PLANNER_RESPONSE" && !calls.length
      ? /^waiting for/i.test(c.trim())
        ? "等待中"
        : "已回复"
      : "进行中");
  if (x.type === "GENERIC") {
    if (c.includes("Created the following subagent"))
      for (let m of c.matchAll(/"conversationId":\s*"([a-f0-9-]+)"/gi))
        s.children.push(m[1]);
    const bg = c.match(/background task with task id: [\w-]+\/(task-\d+)/i);
    if (bg)
      s.tasks[bg[1]] = {
        name: c.includes("Timer:") ? "计时器" : s.lastTool || "后台任务",
        time: s.time,
        state: "进行中",
      };
    for (const [, id, st] of c.matchAll(
      /Task "[\w-]+\/(task-\d+)" (cancelled|canceled|completed|failed)/gi,
    ))
      if (s.tasks[id])
        Object.assign(s.tasks[id], {
          state: /^can/i.test(st)
            ? "已取消"
            : /^fail/i.test(st)
              ? "失败"
              : "已完成",
          time: s.time,
        });
    if (c.includes("background task(s) currently running:")) {
      for (let [id, t] of Object.entries(s.tasks))
        if (t.state === "进行中" && !c.includes("/" + id + '"'))
          t.state = "已离开运行列表";
    }
  }
  if (calls.length) s.lastTool = calls[0].name;
}
function cod(s, x) {
  const p = x.payload || {},
    t = x.type;
  s.time = Date.parse(x.timestamp) || s.time;
  if (t === "session_meta") {
    s.id = p.id || p.session_id || s.id;
    s.project = path.basename(p.cwd || "");
    s.parent =
      p.source?.subagent?.thread_spawn?.parent_thread_id ||
      p.parent_thread_id ||
      "";
  }
  if (t === "turn_context") {
    s.model = p.model || s.model;
    s.effort = p.effort || "";
  }
  if (
    t === "response_item" &&
    p.role === "user" &&
    !s.title &&
    Array.isArray(p.content)
  ) {
    let v = p.content.find(
      (z) =>
        z.text &&
        !z.text.trim().startsWith("<") &&
        !z.text.startsWith("# AGENTS.md"),
    )?.text;
    if (v) s.title = v.trim().slice(0, 65);
  }
  if (t === "token_usage_record" && p.usage) {
    if (p.response_id && s.seen.has(p.response_id)) return;
    if (p.response_id) s.seen.add(p.response_id);
    s.model = p.model || s.model;
    record(s, p.usage, s.model, true);
  }
  if (t === "event_msg") {
    if (p.type === "token_count" && p.rate_limits) {
      const rows = quota.codexLimits(p.rate_limits, s.time);
      if (rows.length)
        (s.samples ??= []).push(...rows.map((r) => ({ ...r, source: s.app })));
      if (rows.length)
        s.limits = [
          ...(s.limits || []).filter(
            (r) =>
              !rows.some((w) => w.pool === r.pool && w.window === r.window),
          ),
          ...rows,
        ];
    }
    s.state =
      {
        task_started: "进行中",
        task_complete: "已完成",
        turn_aborted: "已取消",
        turn_failed: "失败",
      }[p.type] || s.state;
    const u = p.info?.total_token_usage;
    if (p.type === "token_count" && u) {
      const now = [
          u.input_tokens || 0,
          u.cached_input_tokens || 0,
          u.output_tokens || 0,
        ],
        d = now.map((v, i) => Math.max(0, v - s.prev[i]));
      if (d[0] + d[2])
        s.fallback.push([
          s.time,
          s.model,
          Math.max(0, d[0] - d[1]),
          d[1],
          d[2],
        ]);
      s.prev = now;
    }
  }
}
function parse(file, app) {
  const st = fs.statSync(file),
    old = cache.get(file),
    isAg = app === "Antigravity";
  if (old && old.size === st.size && old.mtime === st.mtimeMs) return old.s;
  const append = !isAg && old && st.ino === old.ino && st.size > old.size;
  const s = append
    ? old.s
    : fresh(isAg ? file.split(path.sep).at(-4) : file.slice(-42, -6), app);
  const start = append ? old.end : 0,
    buf = Buffer.alloc(st.size - start),
    fd = fs.openSync(file, "r");
  let n;
  try {
    n = fs.readSync(fd, buf, 0, buf.length, start);
  } finally {
    fs.closeSync(fd);
  }
  let end = 0;
  if (app === "DeepSeek") end = dsh.frames(s, buf.subarray(0, n));
  else
    for (let i = 0; i < n;) {
      let j = buf.indexOf(10, i);
      if (j < 0) j = n;
      try {
        if (j > i) (isAg ? ag : cod)(s, JSON.parse(buf.toString("utf8", i, j)));
      } catch {
        if (j === n) break;
        s.errors++;
      }
      end = Math.min(n, j + 1);
      i = j + 1;
    }
  cache.set(file, {
    s,
    size: start + n,
    end: start + end,
    mtime: st.mtimeMs,
    ino: st.ino,
  });
  return s;
}
function snapshot() {
  const all = [],
    warnings = [],
    files = new Set();
  for (let [app, dir] of roots) {
    if (!fs.existsSync(dir)) {
      if (app !== "Codex ②" && app !== "DeepSeek")
        warnings.push(app + " 目录不存在");
      continue;
    }
    try {
      const list =
        app === "Antigravity"
          ? fs
              .readdirSync(dir)
              .map((id) =>
                join(dir, id, ".system_generated", "logs", "transcript.jsonl"),
              )
              .filter((f) => fs.existsSync(f))
          : fs
              .readdirSync(dir, { recursive: true })
              .filter((f) =>
                app === "DeepSeek"
                  ? path.basename(f) === "session.v4.jsonl.zstd"
                  : /rollout-.*\.jsonl$/.test(path.basename(f)),
              )
              .map((f) => join(dir, f));
      for (let f of list)
        try {
          files.add(f);
          const { seen, prev, lastTool, fallback, events, ...s } = parse(
            f,
            app,
          );
          if (s.errors)
            warnings.push(app + " 跳过 " + s.errors + " 条异常日志");
          all.push({ ...s, events: events.length ? events : fallback });
        } catch {
          warnings.push(app + " 文件读取失败");
        }
    } catch {
      warnings.push(app + " 目录读取失败");
    }
  }
  dsh.unique(all);
  for (const f of cache.keys()) if (!files.has(f)) cache.delete(f);
  for (const s of all)
    for (const id of s.children) {
      let child = all.find((a) => a.id === id);
      if (child) child.parent = s.id;
    }
  const limits = quota.latest(all);
  const samples = quota.compact(
    all.flatMap((s) => s.samples || []),
    Date.now(),
  );
  for (const s of all) {
    delete s.limits;
    delete s.samples;
  }
  return { all, warnings, now: Date.now(), samples, limits };
}
if (require.main === module) {
  const usage = quota.googleUsage();
  const server = http.createServer((req, res) => {
    if (
      req.headers.host !== host + ":" + port ||
      (req.method !== "GET" &&
        !(req.method === "POST" && req.url === "/api/quota/refresh")) ||
      ["cross-site", "same-site"].includes(req.headers["sec-fetch-site"])
    )
      return res.writeHead(403).end();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.method === "POST") {
      if (
        req.headers.origin !== "http://" + host + ":" + port ||
        req.headers["x-agentpulse"] !== "1"
      )
        return res.writeHead(403).end();
      const m = req.headers["x-refresh-mode"];
      if (!["manual", "15", "30", "60"].includes(m))
        return res.writeHead(400).end();
      return res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify(usage(m === "manual" ? m : Number(m))));
    }
    if (req.url === "/api" && req.headers["x-agentpulse"] === "1")
      return res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify({ ...snapshot(), google: usage() }));
    if (req.url === "/")
      return res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end(fs.readFileSync(join(__dirname, "index.html")));
    res.writeHead(404).end();
  });
  server.on("error", (e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
  server.listen(port, host, () =>
    console.log(
      "AgentPulse  http://" + host + ":" + port + "  (Ctrl+C to stop)",
    ),
  );
}
module.exports = { snapshot, parse, ag, cod, fresh };
