import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitExecutable, gitInfo, siblingWorktree } from "../src/git.js";

function fixture(run: (root: string, admin: string) => void): void {
  const original = process.cwd();
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), "nightwatch-")));
  const main = join(base, "main");
  const root = join(base, "repair-1");
  const admin = join(main, ".git", "worktrees", "repair-1");
  const marker = join(root, ".git");

  try {
    mkdirSync(admin, { recursive: true });
    mkdirSync(root);
    writeFileSync(marker, `gitdir: ${admin}\n`);
    writeFileSync(join(admin, "gitdir"), `${marker}\n`);
    writeFileSync(join(admin, "commondir"), "../..\n");
    process.chdir(main);
    run(root, admin);
  } finally {
    process.chdir(original);
    rmSync(base, { recursive: true, force: true });
  }
}

test("uses a fixed absolute Git executable", () => {
  assert.equal(
    gitExecutable,
    process.platform === "win32"
      ? "C:/Program Files/Git/cmd/git.exe"
      : "/usr/bin/git",
  );
});

test("accepts only linked sibling worktrees with matching backlinks", () => {
  fixture((root) => {
    assert.equal(siblingWorktree("../repair-1"), root);
    assert.equal(siblingWorktree("..\\repair-1"), root);
  });
});

test("rejects traversal, absolute paths, UNC paths and unsafe names", () => {
  fixture((root) => {
    for (const input of [
      "",
      ".",
      "..",
      "../",
      "../.",
      "../..",
      "../../repair-1",
      "../other/../repair-1",
      "..\\other\\..\\repair-1",
      "../repair-1/",
      "../repair-1\n",
      "../repair-1\0",
      "../repair-1;whoami",
      "../--help",
      "../main",
      "../missing",
      "/tmp/repair-1",
      "C:\\repair-1",
      "\\\\server\\share\\repair-1",
      "//server/share/repair-1",
      root,
    ]) {
      assert.throws(() => siblingWorktree(input), input);
    }
  });
});

test("rejects unrelated repositories and indirect gitdir paths", () => {
  fixture((root, admin) => {
    const marker = join(root, ".git");
    for (const target of [
      join(root, "unrelated"),
      `${admin}/../repair-1`,
      `${admin}/nested`,
      `${admin}\nextra`,
      "../main/.git/worktrees/repair-1",
      "\\\\server\\share\\repair-1",
    ]) {
      writeFileSync(marker, `gitdir: ${target}\n`);
      assert.throws(() => siblingWorktree("../repair-1"));
    }
    rmSync(marker);
    mkdirSync(marker);
    assert.throws(() => siblingWorktree("../repair-1"));
  });
});

test("gitInfo revalidates the absolute root and backlink before execution", () => {
  fixture((root, admin) => {
    const validated = siblingWorktree("../repair-1");
    assert.throws(() => gitInfo("../repair-1", "revision"), /Invalid sibling worktree/);
    assert.throws(() => gitInfo(`${root}/../repair-1`, "revision"), /Invalid sibling worktree/);
    assert.throws(() => gitInfo(process.cwd(), "revision"), /Invalid sibling worktree/);
    assert.throws(
      () => gitInfo(validated, "--help" as "revision"),
      /Invalid Git query/,
    );

    writeFileSync(join(admin, "gitdir"), `${join(process.cwd(), ".git")}\n`);
    assert.throws(() => siblingWorktree("../repair-1"), /Invalid sibling worktree/);
    assert.throws(() => gitInfo(validated, "revision"), /Invalid sibling worktree/);
  });
});

test("rejects symlinked worktree and administrative directories", () => {
  fixture((root, admin) => {
    for (const path of [root, admin]) {
      const moved = `${path}-real`;
      renameSync(path, moved);
      symlinkSync(moved, path, process.platform === "win32" ? "junction" : "dir");
      assert.throws(() => siblingWorktree("../repair-1"), /Invalid sibling worktree/);
      rmSync(path);
      renameSync(moved, path);
    }
  });
});

test("rejects symlinked Git metadata files", { skip: process.platform === "win32" }, () => {
  fixture((root, admin) => {
    for (const path of [join(root, ".git"), join(admin, "gitdir")]) {
      const moved = `${path}-real`;
      renameSync(path, moved);
      symlinkSync(moved, path);
      assert.throws(() => siblingWorktree("../repair-1"), /Invalid sibling worktree/);
      rmSync(path);
      renameSync(moved, path);
    }
  });
});
