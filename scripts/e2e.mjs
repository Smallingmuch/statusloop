// Builds the app and runs the browser tests against it. Real localStorage, IndexedDB and service worker;
// there is no backend to mock any more.
//   npm run test:e2e
// First time only:  npx playwright install chromium
import { spawn, execFileSync } from "node:child_process";
import { createConnection } from "node:net";

const PORT = Number(process.env.E2E_PORT ?? 4173);
const env = { ...process.env };

console.log("Building test bundle (dist-e2e)…");
execFileSync("npx", ["vite", "build", "--outDir", "dist-e2e", "--emptyOutDir", "--logLevel", "warn"], { env, stdio: "inherit" });

const server = spawn("npx", ["vite", "preview", "--outDir", "dist-e2e", "--port", String(PORT), "--strictPort"], { env, stdio: "ignore" });
const stop = () => { try { process.kill(-server.pid); } catch { server.kill(); } };
process.on("exit", stop);

const waitForPort = async () => {
  for (let i = 0; i < 100; i++) {
    const up = await new Promise((res) => {
      const s = createConnection(PORT, "127.0.0.1");
      s.on("connect", () => { s.destroy(); res(true); });
      s.on("error", () => res(false));
    });
    if (up) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`preview server did not start on :${PORT}`);
};

const suites = ["local-first"];
let failed = 0;
try {
  await waitForPort();
  for (const name of suites) {
    console.log(`\n=== ${name} ===`);
    try {
      execFileSync("node", [`tests/e2e/${name}.cjs`], {
        env: { ...env, BASE_URL: `http://localhost:${PORT}` },
        stdio: "inherit",
      });
    } catch {
      failed++;
    }
  }
} finally {
  stop();
}
console.log(failed ? `\n${failed} browser suite(s) FAILED` : `\nAll ${suites.length} browser suites passed.`);
process.exit(failed ? 1 : 0);
