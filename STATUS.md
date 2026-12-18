# STATUS

## 目标

开发并发布玻尔（Bohrium / 科学空间）`file-preview` Widget `repro-report-preview`（0.1.0）：打开 `experiment-repro-audit` 产出的 `leakage_scan.json` 时渲染中文问题清单（严重度分组/筛选、文件:行、规则说明、修改建议、扫描范围、解析错误、启发式初检声明、空结果与降级）。

## 当前状态（2026-12-18）

**v1 已提交公开审核（`pending_review`，无 reviewDecision），Widget 本身仍 `visibility=private`；审核通过后需再设 public。**

- Widget：`repro-report-preview`，displayName「复现审查报告预览」，`file-preview`，扩展名 `json`，申请 `files.metadata` + `files.read`
- widgetId：`LWdfUNWqOO3Zn3w3`
- 版本：v1，versionId `d8c098a56266417410370a9e13417737`，版本状态 `pending_review`（审核中，`reviewDecision:null`），Widget 当前 `visibility: private`
- Bundle digest：`sha256:8c15712ae52f16c7fe5ed80c02467a10818803b08179ed90c00ab5a9306f63cb`
- ZIP：`output/repro-report-preview-0.1.0.zip`（103,799 B）；`dist/widget.js` 97,254 B（< 1 MiB）
- 发布回执：`output/publish-private.json`、`output/publish-private-summary.json`、`output/release-checks.json`、`output/submit-review.json`、`output/version-get.json`、`output/widget-get.json`、`output/widget-get-after-review.json`、`output/versions-list.json`、`output/versions-list-after-review.json`

## 已完成

1. 按 SDK 0.11.1 文档确认 `file-preview` 机制：只能按扩展名匹配；内容经 `context.files.read` 分块读取；需要 `files.metadata/read`；samples 为完整 RenderRequest，样例文件内容放 `preview/fixtures.json`。
2. `src/report-core.ts`：解析/规范化/兼容降级 + HTML 渲染 + 全字段转义；`src/file-loader.ts`：base64 分块拼接与游标/上限/中止保护；`src/widget.ts`：DOM 胶水、主题、筛选、重试。
3. 样例 5 个（default/empty/legacy/malformed/other-json），数据由 `scripts/build_samples.py` 只读调用 `experiment-repro-audit` 夹具真实扫描生成；源项目未改动。
4. 验证：`npm test` 24/24；`tsc --noEmit` + `tsdown` 通过；`bohr-widget check` 6 项全过；`bohr-widget pack` ok；证据 `output/verify-local.log`、`output/pack.json`。
5. 查重：`bohr widgets list` mine/all 查询无同名；`--dry-run` 预演通过；`+publish --visibility private` 4 步完成、`publishable:true`。
6. public 尝试一次：`set-visibility … public` 返回 409 `WIDGET_PUBLIC_REQUIRES_APPROVED_VERSION`（`output/public-attempt.json`），未重试。
7. 用户授权后于 2026-12-17T18:24:21Z 执行 `bohr widgets versions submit-review d8c098a56266417410370a9e13417737 --no-interactive -o json` 一次：`ok:true`，版本状态 `pending_review`，`reviewDecision:null`，`reviewComment:null`；`bohr widgets get` 显示 Widget 仍 `visibility: private`（审核期间私有版本保持可用）。回执 `output/submit-review.json`。未轮询、未重试。

## 下一步（需用户）

1. **等审核结果并设 public**：查看玻尔平台对 v1 的审核结论（`bohr widgets versions get d8c098a56266417410370a9e13417737 -o json` 或网页个人中心；本次提交回执未要求额外网页操作，只等待审核）。审核通过后执行
   `bohr widgets set-visibility LWdfUNWqOO3Zn3w3 public`；若审核被驳回，按 `reviewComment` 修改后重新打包、发布私有新版本并重新送审（新版本要带 `--widget LWdfUNWqOO3Zn3w3`）。
2. **真实客户端目检**（本机禁浏览器未做）：在玻尔客户端里依次点开 5 个样例，确认首帧渲染、滚动、窄面板折行、light/dark、文件读取授权弹窗与拒绝后“重试读取”。
3. **绑定 Agent**：如需在对话里自动触发，按手册 `bohr agents dev widget-bindings available --agent <agent-id>` → `set` 绑定该版本。

## 已知坑

- 本机禁止启动浏览器，未做真实 iframe 渲染验收；`check`/`pack` ok 不等于首帧与授权验收成功。
- `preview/fixtures.json` 只在本地 `check`/预览使用，发布包按 `pack` 默认参数**不包含** fixtures（pack 有一条对应 warning）。云端样例预览若看不到文件内容，应确认平台样例宿主如何提供 sample 文件内容（`content.file` 无 revision，`files.read` 期望返回样例 fixture 内容，机制待真实客户端验证）。
- `file-preview` 按 `.json` 扩展名挂载，无法只匹配 `leakage_scan.json`；其他 JSON 会走“不是审查报告”降级页。
- `leakage_scan.json` 不记录 `--fail-on` 阈值，界面不展示不存在的字段；后续若脚本新增字段可按需补到核心与规则表。
- 改了 `leakage_scan.py` 的 `RULE_TITLES` 时同步 `src/report-core.ts` 的 `RULE_TITLES`（否则未知规则标题显示“自定义/未知规则”）。
- 重新 `pack` 后 digest 会变；若再发布新版本要带 `--widget LWdfUNWqOO3Zn3w3`，且 public 前需重新走版本审核。
