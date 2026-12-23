const { fresh, ag, cod, parse, snapshot } = require("./server.cjs");
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const root = fresh("test", "Antigravity");
ag(root, {
  type: "GENERIC",
  content: 'Created the following subagent:\n{"conversationId": "ab-123"}',
});
ag(root, {
  type: "GENERIC",
  content: "background task with task id: ab-123/task-3",
});
ag(root, { type: "GENERIC", content: 'Task "ab-123/task-3" cancelled.' });
ag(root, {
  type: "PLANNER_RESPONSE",
  model: "a",
  input_tokens: 10,
  cache_read_tokens: 2,
  output_tokens: 3,
  status: "CANCELED",
});
assert.deepEqual(root.children, ["ab-123"]);
assert.deepEqual(root.events[0].slice(2), [10, 2, 3]);
assert.equal(root.state, "已取消");
assert.equal(root.tasks["task-3"].state, "已取消");
const c = fresh("test", "Codex");
cod(c, {
  type: "session_meta",
  payload: {
    source: { subagent: { thread_spawn: { parent_thread_id: "root" } } },
  },
});
assert.equal(c.parent, "root");
for (let n of [20, 20, 35])
  cod(c, {
    type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        total_token_usage: {
          input_tokens: n,
          cached_input_tokens: 10,
          output_tokens: 4,
        },
      },
    },
  });
assert.deepEqual(
  c.fallback.map((x) => x.slice(2)),
  [
    [10, 10, 4],
    [15, 0, 0],
  ],
);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "monitor-")),
  file = path.join(temp, "test.jsonl");
try {
  const line = JSON.stringify({
    type: "token_usage_record",
    payload: {
      response_id: "one",
      model: "m",
      usage: {
        input_tokens: 20,
        cached_input_tokens: 17,
        output_tokens: 6,
        reasoning_output_tokens: 3,
      },
    },
  });
  fs.writeFileSync(file, line.slice(0, 25));
  assert.equal(parse(file, "Codex").events.length, 0);
  fs.appendFileSync(file, line.slice(25) + "\n" + line + "\n");
  assert.deepEqual(parse(file, "Codex").events, [[0, "m", 3, 17, 6]]);
  fs.appendFileSync(file, line.replace('"one"', '"two"') + "\n");
  assert.equal(parse(file, "Codex").events.length, 2);
  fs.writeFileSync(file, "");
  assert.equal(parse(file, "Codex").events.length, 0);
} finally {
  fs.unlinkSync(file);
  fs.rmdirSync(temp);
}
const { all, warnings } = snapshot();
console.log("Parser checks passed.", all.length, "sessions", warnings);
const dir = path.join(os.homedir(), ".codex", "sessions");
let verified = 0;
if (fs.existsSync(dir))
  for (const f of fs
    .readdirSync(dir, { recursive: true })
    .filter(
      (f) => path.basename(f).startsWith("rollout-") && f.endsWith(".jsonl"),
    )) {
    const file = path.join(dir, f),
      before = fs.statSync(file);
    const last = fs
      .readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .reverse()
      .find(
        (x) =>
          x.includes('"token_usage_record"') &&
          x.includes('"thread_token_usage"'),
      );
    if (!last) continue;
    const expected = JSON.parse(last).payload.thread_token_usage?.total_tokens;
    const actual = parse(file, "Codex").events.reduce(
      (n, e) => n + e[2] + e[3] + e[4],
      0,
    );
    if (before.size === fs.statSync(file).size && expected != null) {
      assert.equal(actual, expected);
      verified++;
    }
  }
console.log("Codex thread totals matched:", verified);
const quota = require("./quota.cjs");
const sample = {
  limit_id: "codex",
  primary: { used_percent: 0, window_minutes: 300, resets_at: 100 },
  secondary: { used_percent: 25, window_minutes: 10080, resets_at: 300 },
};
const limits = quota.codexLimits(sample, 1);
assert.equal(limits[0].used, 0);
assert.equal(limits[1].reset, 300000);
assert.deepEqual(quota.codexLimits(null, 1), []);
const pools = quota.latest([
  { app: "Codex", limits: quota.codexLimits(sample, 2) },
  { app: "Codex", limits },
]);
assert.equal(pools.length, 2);
assert.equal(pools[0].at, 2);
const mock = {
  status: "SUCCESS",
  command: {
    name: "usage",
    data: {
      groups: [
        {
          name: "Shared",
          buckets: [
            {
              window: "5h",
              remaining_fraction: 0.25,
              reset_time: "2026-01-01T01:00:00Z",
            },
            {
              window: "weekly",
              remaining_fraction: 0,
              reset_time: "2026-01-05T01:00:00Z",
            },
            { window: "count", reset_time: "2026-01-05T01:00:00Z" },
          ],
        },
      ],
    },
  },
};
assert.deepEqual(
  quota.googleRows(mock, 1).map((v) => v.used),
  [75, 100],
);
assert.deepEqual(quota.googleRows({}, 1), []);
console.log("Quota checks passed");
const snap = {
  source: "A",
  pool: "P",
  window: "5h",
  reset: 200,
  used: 15,
  at: 1,
};
assert.deepEqual(
  quota
    .compact(
      [snap, { ...snap, at: 2, used: 20 }, { ...snap, at: 3, reset: 300 }],
      10,
    )
    .map((r) => r.at),
  [2, 3],
);
assert.equal(quota.compact([snap], 91 * 86400000).length, 0);
const dsh = require("./deepseek.cjs");
const zlib = require("node:zlib");
const peakTime = Date.parse("2026-12-22T09:00:00+08:00");
const quote = (time, provider = "deepseek-official") =>
  dsh.price(provider, "deepseek-flash", time, 1e6, 1e6, 1e6);
assert.equal(quote(peakTime), 10.04);
assert.equal(quote(peakTime - 1), 5.02);
assert.equal(quote(peakTime + 3 * 3600000), 5.02);
assert.equal(quote(Date.parse("2026-10-01T09:30:00+08:00")), 5.02);
assert.equal(quote(peakTime, "proxy"), null);
if (zlib.zstdCompressSync) {
  const frame = (x) =>
    zlib.zstdCompressSync(Buffer.from(JSON.stringify(x) + "\n"));
  const header = frame({
    type: "request/context",
    data: { model: "deepseek-flash", provider: "deepseek-official" },
  });
  const message = frame({
    time: peakTime,
    type: "assistant/message",
    data: {
      usage: {
        inputTokens: 7,
        outputTokens: 2,
        cacheReadTokens: 3,
        totalTokens: 12,
      },
      message: "synthetic",
    },
  });
  const session = fresh("a", "DeepSeek");
  const cut = Buffer.concat([header, message.subarray(0, 6)]);
  assert.equal(dsh.frames(session, cut), header.length);
  assert.equal(session.events.length, 0);
  assert.equal(dsh.frames(session, message), message.length);
  assert.deepEqual(session.events[0].slice(2, 5), [7, 3, 2]);
  const fork = { ...session, id: "b" };
  dsh.unique([fork, session]);
  assert.equal(fork.duplicates, 1);
  assert.equal(session.events.length, 1);
  assert.equal(session.events[0].length, 6);
  console.log("DeepSeek frame, deduplication and pricing checks passed");
}
const oldAg = process.env.AGENTPULSE_AGY,
  oldMode = process.env.AGENTPULSE_OFFLINE;
try {
  process.env.AGENTPULSE_AGY = process.execPath;
  delete process.env.AGENTPULSE_OFFLINE;
  let tick = 1000,
    calls = 0,
    finish;
  const usage = quota.googleUsage({
    now: () => tick,
    load: () => [],
    save: () => {},
    run: (_, args, opt, cb) => {
      assert.deepEqual(args, ["usage", "--json"]);
      calls++;
      finish = cb;
    },
  });
  for (let i = 0; i < 1000; i++) {
    tick += 3000;
    usage();
  }
  assert.equal(calls, 0);
  assert.equal(usage("manual").running, true);
  usage("manual");
  assert.equal(calls, 1);
  finish(null, JSON.stringify(mock));
  assert.equal(usage().rows.length, 2);
  usage("manual");
  assert.equal(calls, 1);
  tick += 1799999;
  usage(30);
  assert.equal(calls, 1);
  tick++;
  usage(30);
  assert.equal(calls, 2);
  finish(new Error("offline"));
  tick += 86400000;
  assert.equal(usage().rows.length, 2);
  assert.equal(calls, 2);
  process.env.AGENTPULSE_OFFLINE = "1";
  assert.equal(usage("manual").blocked, true);
  assert.equal(calls, 2);
  console.log(
    "Manual, opt-in schedule, cached fallback and offline checks passed",
  );
} finally {
  for (const [key, v] of Object.entries({
    AGENTPULSE_AGY: oldAg,
    AGENTPULSE_OFFLINE: oldMode,
  })) {
    if (v === undefined) delete process.env[key];
    else process.env[key] = v;
  }
}
