import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = path.join(here, ".e2e-state.json");

function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  for (const sig of ["SIGTERM", "SIGKILL"] as const) {
    try {
      process.kill(-pid, sig); // groupe de processus (uv + python enfants)
      return;
    } catch {
      /* déjà mort */
    }
  }
}

export default async function globalTeardown(): Promise<void> {
  if (!existsSync(STATE_FILE)) return;
  const state = JSON.parse(readFileSync(STATE_FILE, "utf8")) as {
    backendPid?: number;
    daemonPid?: number;
    tmp?: string;
  };
  killTree(state.daemonPid);
  killTree(state.backendPid);
  if (state.tmp) rmSync(state.tmp, { recursive: true, force: true });
}
