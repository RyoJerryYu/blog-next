# gh-access-policy

本地插件，按仓库根目录的 `.dsh/rules.yaml` 决定 `gh` 命令是放行、询问还是拒绝。

- 规则文件：`<会话 cwd>/.dsh/rules.yaml`
- 每次调用都会重新检查文件；修改规则后不需要重启或改插件代码。
- 规则按顺序求值，第一条命中生效；没有规则命中时交回后续策略。
- 支持 `tools`、`params`、`argv.command`、`argv.args`、`argv.anyArg`，以及 `action: allow | ask | deny`、`reason`、`enabled`。
- 如果规则文件缺失或解析失败，任何包含 `gh` 调用的命令都会要求授权，避免静默放行。
- 同一个本地 bundle 还会把 macOS 当前用户的 Darwin cache 目录加入 `sandbox-policy.additionalWritableRoots`，让 `gh` 在 `workspace-write` 沙箱里能读取系统 keychain。

示例规则见仓库根目录的 `.dsh/rules.yaml`。插件使用自带的 YAML 子集解析器，不依赖主项目的 `package.json` 或 `node_modules`。
