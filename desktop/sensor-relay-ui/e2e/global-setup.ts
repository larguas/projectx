import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..", "..", "sensor-relay");
const BACKEND_PORT = 8100;
const DAEMON_PORT = 8412;
const STATE_FILE = path.join(here, ".e2e-state.json");

function spawnProc(cmd: string, args: string[], env: NodeJS.ProcessEnv): ChildProcess {
  const proc = spawn(cmd, args, { cwd: ROOT, env, detached: true, stdio: "ignore" });
  proc.unref();
  return proc;
}

async function waitHttp(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* pas encore prêt */
    }
    if (Date.now() > deadline) throw new Error(`timeout en attente de ${url}`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

export default async function globalSetup(): Promise<void> {
  const tmp = mkdtempSync(path.join(tmpdir(), "emg-e2e-"));
  const xdg = (name: string) => {
    const dir = path.join(tmp, name);
    mkdirSync(dir, { recursive: true });
    return dir;
  };
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    XDG_DATA_HOME: xdg("data"),
    XDG_CONFIG_HOME: xdg("config"),
    XDG_CACHE_HOME: xdg("cache"),
    FAKE_BACKEND_PORT: String(BACKEND_PORT),
  };

  const backend = spawnProc("uv", ["run", "python", "-m", "tests.fake_backend"], env);
  await waitHttp(`http://127.0.0.1:${BACKEND_PORT}/api/v1/health/`, 60_000);

  // Athlète « propriétaire » (même email que l'utilisateur du faux backend) + setup.
  const mk = async (p: string, body: unknown) => {
    const res = await fetch(`http://127.0.0.1:${BACKEND_PORT}${p}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`seed ${p} → ${res.status}: ${await res.text()}`);
  };
  await mk("/api/v1/athletes/", {
    email: "user@example.com",
    first_name: "Ada",
    last_name: "Lovelace",
  });
  await mk("/api/v1/setups/", {
    name: "Setup E2E",
    channels: [
      { channel_id: 0, data_type: "emg_raw", units: "uV" },
      { channel_id: 1, data_type: "emg_raw", units: "uV" },
    ],
  });

  const daemon = spawnProc(
    "uv",
    ["run", "emg-agent", "daemon", "--fake", "--insecure-file-store", "--port", String(DAEMON_PORT)],
    { ...env, EMGAGENT_API_BASE_URL: `http://127.0.0.1:${BACKEND_PORT}` },
  );
  await waitHttp(`http://127.0.0.1:${DAEMON_PORT}/ui/config`, 60_000);

  writeFileSync(STATE_FILE, JSON.stringify({ backendPid: backend.pid, daemonPid: daemon.pid, tmp }));
}
