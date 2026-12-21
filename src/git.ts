import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, normalize } from "node:path";

const windows = process.platform === "win32";

export const gitExecutable = windows
  ? "C:/Program Files/Git/cmd/git.exe"
  : "/usr/bin/git";

const simpleName = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

function reject(): never {
  throw new Error("Invalid sibling worktree");
}

function directory(path: string): void {
  if (!lstatSync(path).isDirectory() || realpathSync.native(path) !== path) {
    reject();
  }
}

function pointer(path: string): string {
  if (!lstatSync(path).isFile()) reject();
  const value = readFileSync(path, "utf8").replace(/\r?\n$/, "");
  if (!value || value.includes("\0") || /[\r\n]/.test(value)) reject();
  return value;
}

function samePath(value: string, expected: string): boolean {
  return value === expected || (windows && value === expected.replaceAll("\\", "/"));
}

function validate(root: string): string {
  const cwd = process.cwd();
  const name = basename(root);
  if (
    !simpleName.test(name) ||
    root !== join(dirname(cwd), name) ||
    root === cwd ||
    /^[\\/]{2}/.test(cwd)
  ) {
    reject();
  }

  directory(cwd);
  directory(root);
  const common = join(cwd, ".git");
  const worktrees = join(common, "worktrees");
  directory(common);
  directory(worktrees);

  const marker = join(root, ".git");
  const entry = pointer(marker);
  if (!entry.startsWith("gitdir: ")) reject();

  const target = entry.slice(8);
  const id = basename(normalize(target));
  if (!simpleName.test(id)) reject();

  const admin = join(worktrees, id);
  if (!samePath(target, admin)) reject();
  directory(admin);
  if (!samePath(pointer(join(admin, "gitdir")), marker)) reject();

  return root;
}

export function siblingWorktree(input: string): string {
  if (typeof input !== "string" || !/^\.\.[\\/][A-Za-z0-9][A-Za-z0-9_-]*$/.test(input)) {
    reject();
  }
  return validate(join(dirname(process.cwd()), input.slice(3)));
}

export function gitInfo(dir: string, query: "revision"): string {
  const marker = join(validate(dir), ".git");
  if (query !== "revision") throw new Error("Invalid Git query");
  const admin = normalize(pointer(marker).slice(8));
  if (pointer(join(admin, "commondir")) !== "../..") reject();
  const head = pointer(join(admin, "HEAD"));
  const branch = /^ref: refs\/heads\/nightwatch\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,63})$/.exec(head)?.[1];
  if (!branch) reject();
  const git = join(process.cwd(), ".git");
  for (const part of ["refs", "refs/heads", "refs/heads/nightwatch"]) {
    directory(join(git, part));
  }
  const sha = pointer(join(git, "refs", "heads", "nightwatch", branch));
  if (!/^[0-9a-f]{40}$/.test(sha)) reject();
  return sha;
}
