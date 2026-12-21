import { execFile } from "node:child_process";
import { gitExecutable } from "./git.js";
import { randomUUID } from "node:crypto";
import { lstat, readFile, realpath, rename, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { parseTirionResult } from "./crew.js";
import { normalize, type Operations } from "./pipeline.js";

const run = promisify(execFile);
const options = { windowsHide: true, shell: false, timeout: 15000, maxBuffer: 65536 };
const allowed = [
  "PATH", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SYSTEMROOT",
  "TEMP", "TMP", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "TIRION_HOME",
];

function environment() {
  return Object.fromEntries(
    Object.entries(process.env).filter(([key]) => allowed.includes(key.toUpperCase())),
  );
}

async function regular(path: string, directory = false) {
  const stat = await lstat(path);
  if (directory ? !stat.isDirectory() : !stat.isFile()) throw new Error("Unsafe path");
}

async function guard(root: string) {
  await regular(root, true);
  if ((await realpath(root)) !== root || root === (await realpath(process.cwd())))
    throw new Error("Isolated worktree required");
  await regular(join(root, ".git"));
  const git = async (...args: string[]) =>
    (await run(gitExecutable, args, { ...options, cwd: root, env: environment() })).stdout.trim();
  const metadata = await git("rev-parse", "--absolute-git-dir");
  const common = resolve(root, await git("rev-parse", "--git-common-dir"));
  if (
    resolve(await git("rev-parse", "--show-toplevel")) !== root ||
    common !== resolve(process.cwd(), ".git") ||
    resolve(metadata, "../..") !== common ||
    resolve(metadata, "..") !== join(common, "worktrees") ||
    resolve((await readFile(join(metadata, "gitdir"), "utf8")).trim()) !== join(root, ".git") ||
    !/^nightwatch\/[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(
      await git("symbolic-ref", "--short", "HEAD"),
    )
  ) throw new Error("Unsafe worktree or branch");
  const sample = join(root, "sample");
  await regular(sample, true);
  await regular(join(sample, "backoff.json"));
  const checker = join(sample, "check.mjs");
  await regular(checker);
  const trusted = join(process.cwd(), "sample", "check.mjs");
  await regular(trusted);
  const source = async (file: string) => (await readFile(file, "utf8")).replace(/\r\n/g, "\n");
  if (await source(checker) !== await source(trusted))
    throw new Error("Untrusted checker");
  return sample;
}

async function repair(brief: string) {
  try {
    const { stdout } = await run(process.env.TIRION_BIN || "tirion", [
      "--deny-tool", "*", "--no-memory-auto-save", "--no-subagents",
      "--timeout", "90", "--max-model-requests", "1",
      "--prompt-permission-mode", "fail-on-ask", "--format", "result-json",
      "--mode", "ask", "--prompt", brief,
    ], { ...options, timeout: 100000, maxBuffer: 262144, env: environment() });
    return parseTirionResult(stdout);
  } catch {
    throw new Error("Repair request failed");
  }
}

export function operations(dir: string, sonar: Operations["sonar"]): Operations {
  const root = resolve(dir);
  return {
    sonar,
    repair,
    async reproduce() {
      const sample = await guard(root);
      try {
        await run(process.execPath, [join(sample, "check.mjs")], {
          ...options, cwd: root, env: environment(),
        });
        return { ok: true, detail: "Retry policy check passed" };
      } catch (error) {
        const failure = error as { code?: number; stdout?: string; stderr?: string };
        const detail = `${failure.stdout ?? ""}\n${failure.stderr ?? ""}`.trim();
        if (failure.code !== 1 || !detail.startsWith("Retry policy:"))
          throw new Error("Unexpected checker failure");
        return { ok: false, detail: detail.split(/[\r\n]/)[0]?.slice(0, 300) ?? "" };
      }
    },
    async apply(candidate) {
      const value = normalize(candidate);
      if (value === null) throw new Error("Invalid replacement");
      const sample = await guard(root);
      const temporary = join(sample, `.backoff-${randomUUID()}.tmp`);
      await writeFile(temporary, value, { flag: "wx", mode: 0o600 });
      try {
        await guard(root);
        await rename(temporary, join(sample, "backoff.json"));
      } finally {
        await unlink(temporary).catch(() => undefined);
      }
    },
  };
}
