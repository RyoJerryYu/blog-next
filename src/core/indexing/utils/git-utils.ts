import dayjs from "dayjs";
import fs from "fs";
import { ReadCommitResult } from "isomorphic-git";
import path from "path";

/**
 * Resolve the options isomorphic-git needs when `dir` is a linked worktree.
 *
 * In a linked worktree `.git` is a file pointing at the per-worktree gitdir.
 * refs and objects live in the common gitdir (its `commondir`), while HEAD
 * lives in the per-worktree gitdir.
 */
export function resolveGitLogOptions(
  dir: string,
): { gitdir?: string; ref?: string } {
  const dotGit = path.resolve(dir, ".git");
  try {
    if (!fs.statSync(dotGit).isFile()) {
      return {};
    }

    const match = fs
      .readFileSync(dotGit, "utf8")
      .match(/^gitdir:\s*(.+)$/m);
    if (!match) {
      return {};
    }

    const worktreeGitDir = path.resolve(
      path.dirname(dotGit),
      match[1].trim(),
    );
    const commondirFile = path.join(worktreeGitDir, "commondir");
    if (!fs.existsSync(commondirFile)) {
      return {};
    }

    const gitdir = path.resolve(
      worktreeGitDir,
      fs.readFileSync(commondirFile, "utf8").trim(),
    );
    const head = fs.readFileSync(path.join(worktreeGitDir, "HEAD"), "utf8").trim();
    const ref = head.startsWith("ref: ")
      ? head.slice("ref: ".length).trim()
      : head || undefined;

    return { gitdir, ref };
  } catch {
    return {};
  }
}

export function dayJsFromCommit(commit: ReadCommitResult): dayjs.Dayjs {
  return dayjs(commit.commit.committer.timestamp * 1000);
}

function timeStrFromDayJs(dayjs: dayjs.Dayjs): string {
  return dayjs.toJSON();
}

export function timeStrFromCommit(commit: ReadCommitResult): string {
  return timeStrFromDayJs(dayJsFromCommit(commit));
}

function dayJsToUnix(dayjs: dayjs.Dayjs): number {
  return dayjs.unix();
}

export function timeStrToUnix(timeStr: string | null): number {
  return dayJsToUnix(dayjs(timeStr));
}
