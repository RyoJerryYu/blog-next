# Repo workflow

- Do all work in a dedicated git worktree; keep the main checkout on master.
- After a PR is merged: exit its worktree, fast-forward `master` to `origin/master`, remove the worktree, and delete the local merged branch.
- Before debugging a build or CI failure, read [docs/error-notes.md](docs/error-notes.md) for known failures; append the reusable root cause and fix after resolving a new one.
- Before changing runtime placement, module boundaries or test environments, read [GLOSSARY.md](GLOSSARY.md) and [src/docs/README.md](src/docs/README.md).
- Discussion and diagnosis are read-only by default; align on a conclusion or plan first. "Handle X this time" may only narrow scope and does not authorize editing.
- Edit only when explicitly requested; once requested, finish the work, commit, push, and open a PR without asking for further confirmation.
- Use the `pr` skill when opening a PR.
- DSH `gh` policy lives in `.dsh/`; edit `.dsh/rules.yaml` for whitelist changes.
