const { spawn } = require("node:child_process");
const path = require("node:path");
const server = spawn(process.execPath, [path.join(__dirname, "server.cjs")], {
  stdio: ["inherit", "pipe", "inherit"],
});
server.stdout.once("data", (chunk) => {
  process.stdout.write(chunk);
  spawn("explorer.exe", ["http://127.0.0.1:47631/"], {
    stdio: "ignore",
    windowsHide: true,
  }).on("error", () => console.log("Open the URL above in your browser."));
});
server.on("exit", (code) => (process.exitCode = code || 0));
process.on("SIGINT", () => server.kill());
