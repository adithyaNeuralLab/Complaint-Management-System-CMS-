import { execFileSync } from "node:child_process";
import path from "node:path";

const ROOT_DIR = path.resolve(__dirname, "..", "..");

/**
 * Resets MongoDB to a clean deterministic seed state before each E2E test.
 */
export function resetDatabaseForE2e(): void {
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  execFileSync(
    npmCmd,
    ["--prefix", "complaint-management-frontend/backend", "run", "seed:reset"],
    {
      cwd: ROOT_DIR,
      stdio: "pipe",
      env: {
        ...process.env,
        LOG_LEVEL: "silent",
        MONGODB_URI:
          process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/complaint_management_e2e",
      },
    }
  );
}
