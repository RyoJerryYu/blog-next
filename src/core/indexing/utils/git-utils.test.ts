import fs from "fs";
import os from "os";
import path from "path";
import { resolveGitLogOptions } from "./git-utils";

describe("resolveGitLogOptions", () => {
  it("resolves the common gitdir and HEAD for a linked worktree", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "blog-next-git-"));
    try {
      const worktreeDir = path.join(root, "wt");
      const worktreeGitDir = path.join(root, ".git", "worktrees", "wt");
      fs.mkdirSync(worktreeDir, { recursive: true });
      fs.mkdirSync(worktreeGitDir, { recursive: true });
      fs.writeFileSync(
        path.join(worktreeDir, ".git"),
        `gitdir: ${worktreeGitDir}\n`,
      );
      fs.writeFileSync(path.join(worktreeGitDir, "commondir"), "../..\n");
      fs.writeFileSync(
        path.join(worktreeGitDir, "HEAD"),
        "ref: refs/heads/feature\n",
      );

      expect(resolveGitLogOptions(worktreeDir)).toEqual({
        gitdir: path.join(root, ".git"),
        ref: "refs/heads/feature",
      });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
