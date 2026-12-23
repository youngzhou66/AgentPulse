const { execFile } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path");
function codexLimits(limits, at) {
  if (!limits || !at) return [];
  return ["primary", "secondary"].flatMap((key) => {
    const w = limits[key];
    if (!Number.isFinite(w?.used_percent) || !Number.isFinite(w.resets_at))
      return [];
    return [
      {
        pool: limits.limit_id || "codex",
        window: duration(w.window_minutes) || key,
        used: w.used_percent,
        reset: w.resets_at * 1000,
        at,
      },
    ];
  });
}
function duration(min) {
  if (!min) return "";
  return min === 10080
    ? "每周"
    : min % 60 === 0
      ? min / 60 + " 小时"
      : min + " 分钟";
}
function latest(all) {
  const map = new Map();
  for (let session of all)
    for (let item of session.limits || []) {
      const key = JSON.stringify([session.app, item.pool, item.window]);
      if (!map.has(key) || map.get(key).at < item.at)
        map.set(key, { ...item, source: session.app });
    }
  return [...map.values()];
}
function googleRows(result, at) {
  if (result?.command?.name !== "usage" || result.status !== "SUCCESS")
    return [];
  return (result.command.data?.groups || []).flatMap((g) =>
    (g.buckets || []).flatMap((b) => {
      const reset = Date.parse(b.reset_time),
        f = b.remaining_fraction;
      if (!Number.isFinite(reset) || !Number.isFinite(f) || f < 0 || f > 1)
        return [];
      return [
        {
          source: "Antigravity",
          pool: g.name,
          window:
            { weekly: "每周", "5h": "5 小时" }[b.window] || b.window || b.name,
          used: (1 - f) * 100,
          reset,
          at,
        },
      ];
    }),
  );
}
function googleUsage({
  run = execFile,
  now = Date.now,
  load = readHistory,
  save = saveHistory,
} = {}) {
  const location =
    process.env.AGENTPULSE_AGY ||
    (process.platform === "win32" && process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, "agy", "bin", "agy.exe")
      : "");

  const history = load();
  let state = {
      rows: latest([{ app: "Antigravity", limits: history }]),
      history,
      message: history.length ? "" : "未采样，点击刷新反重力额度",
    },
    lastAttempt = null,
    running = false;
  return (mode = "read") => {
    const blocked =
      process.env.AGENTPULSE_OFFLINE === "1"
        ? "离线模式，仅显示本地快照"
        : !path.isAbsolute(location) || !fs.existsSync(location)
          ? "未找到 agy，请配置 AGENTPULSE_AGY"
          : "";
    const interval = [15, 30, 60].includes(mode)
      ? mode * 60000
      : mode === "manual"
        ? 120000
        : null;
    if (
      !blocked &&
      !running &&
      interval !== null &&
      (lastAttempt === null || now() - lastAttempt >= interval)
    ) {
      running = true;
      lastAttempt = now();
      run(
        location,
        ["usage", "--json"],
        {
          windowsHide: true,
          timeout: 45000,
          cwd: require("node:os").homedir(),
        },
        (err, stdout) => {
          running = false;
          try {
            const rows = err ? [] : googleRows(JSON.parse(stdout), now());
            if (rows.length) {
              state = {
                rows,
                history: compact([...state.history, ...rows], now()),
                message: "",
              };
              try {
                save(state.history);
              } catch {
                state.message = "额度历史保存失败";
              }

              return;
            }
          } catch {}

          state.message = "更新失败，请检查 agy usage 和登录状态";
        },
      );
    }
    return {
      ...state,
      running,
      blocked: !!blocked,
      lastAttempt,
      message: blocked || (running ? "正在刷新…" : state.message),
    };
  };
}
module.exports = { codexLimits, latest, googleRows, googleUsage };
const os = require("node:os");
const historyPath = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), ".local", "share"),
  "AgentPulse",
  "quota-history.json",
);
function compact(rows, now) {
  const buckets = new Map();
  for (const r of rows) {
    if (
      !r ||
      !Number.isFinite(r.at) ||
      !Number.isFinite(r.used) ||
      !Number.isFinite(r.reset) ||
      r.at < now - 90 * 86400000
    )
      continue;
    const id = JSON.stringify([
      r.source,
      r.pool,
      r.window,
      r.reset,
      Math.floor(r.at / 600000),
    ]);
    if (!buckets.has(id) || buckets.get(id).at < r.at) buckets.set(id, r);
  }
  return [...buckets.values()].sort((a, b) => a.at - b.at);
}
function readHistory() {
  try {
    return compact(
      JSON.parse(fs.readFileSync(historyPath, "utf8")),
      Date.now(),
    );
  } catch {
    return [];
  }
}
function saveHistory(history) {
  fs.mkdirSync(path.dirname(historyPath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(historyPath + ".tmp", JSON.stringify(history), {
    mode: 0o600,
  });
  fs.renameSync(historyPath + ".tmp", historyPath);
}
module.exports.compact = compact;
