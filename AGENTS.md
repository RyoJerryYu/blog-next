# Repo workflow

- Do all work in a dedicated git worktree; keep the main checkout on master.
- After a PR is merged: exit its worktree, fast-forward `master` to `origin/master`, remove the worktree, and delete the local merged branch.
- Use the `pr` skill when opening a PR.
- DSH `gh` policy lives in `.dsh/`; edit `.dsh/rules.yaml` for whitelist changes.
