# repro-report-preview（复现审查报告预览）

玻尔（Bohrium / 科学空间）`file-preview` 类型 Widget，`@dp-bohrium/widget-sdk@0.11.1`、`widget-cli 0.7.2`。
用户打开 `experiment-repro-audit` 技能产出的 `leakage_scan.json` 时，把它渲染成中文审查问题清单。

- Widget ID：`LWdfUNWqOO3Zn3w3`
- 当前版本：v1（`d8c098a56266417410370a9e13417737`），版本状态 `pending_review`（已提交公开审核），Widget 当前 visibility `private`
- Bundle digest：`sha256:8c15712ae52f16c7fe5ed80c02467a10818803b08179ed90c00ab5a9306f63cb`
- ZIP：`output/repro-report-preview-0.1.0.zip`（103,799 字节；单资源 `dist/widget.js` 97,254 字节，远低于 1 MiB；ZIP 远低于 20 MiB）
- 公开审核：2026-12-17T18:24:21Z 提交一次，`ok:true`，版本 `pending_review`、`reviewDecision:null`（回执 `output/submit-review.json`）；审核通过后需执行 `bohr widgets set-visibility LWdfUNWqOO3Zn3w3 public`

## 渲染内容

- **总览**：高 / 中 / 低问题数、已扫描文件数（`file_count`）、解析错误数、跳过文件数；报告生成时间、schema、扫描目标。
- **启发式初检声明**：页头固定展示「启发式初检 · 需人工确认」，说明静态规则初筛不能替代代码审查，命中需对照源码确认、未命中也不代表不存在泄漏。
- **问题分组与筛选**：按严重度高 → 中 → 低分组；顶部「全部 / 高 / 中 / 低」按钮按严重度筛选（重新渲染，保留当前筛选状态）。
- **问题卡片**：严重度色标、规则 ID、内置规则中文说明（`RULE_TITLES` 与 `leakage_scan.py` 同步；未知规则显示“自定义/未知规则”）、`文件:行`（行号缺失或为 0 时只显示文件）、问题描述（`reason`）、修改建议（`suggestion`）、置信度（`confidence`，有则显示）、证据（`evidence`，有则显示为代码块）。
- **解析错误**：`parse_errors` 列表（文件:行 + 错误信息），并提示这些文件可能漏检。
- **CSV 重复行检查**：`csv_check` 存在时展示训练/测试 CSV、行数、跨集合重复行数与种数。
- **扫描范围**：折叠区展示 `targets`、`scanned_files`、`skipped_files`。
- **零问题**：明确展示“未命中任何规则”及“未命中不等于不存在泄漏”的说明。
- **降级不白屏**：
  - 空文件 / 非 JSON / 顶层非对象 → 错误态卡片 + 转义后的原文片段；
  - 合法 JSON 但不是扫描报告 → “不是审查报告”说明页，列出顶层字段与内容预览；
  - 旧版/缺字段/未知 schema（含 `issues` 别名、缺 `summary`、`summary` 与条目数不一致）→ 兼容模式渲染并在“解析提示”中列出全部告警；
  - `file_count` 缺失但存在 `scanned_files` 时按实际长度统计并告警。
- **XSS 防护**：所有报告字段、文件名、错误信息都经 `escapeHtml` 转义后才拼 HTML；筛选值与主题模式走白名单。
- **主题与尺寸**：使用 Host 主题令牌（background/foreground/muted/mutedForeground/border/primary/danger），支持 light/dark；填充式布局 + 滚动链（`html/body/#root` 高度 100% + `overflow:auto`），窄宽度下卡片与栅格自动折行，不调用 `context.resize`。

> 注：`leakage_scan.py` 的 JSON 目前不记录 `--fail-on` 退出阈值，因此界面不展示并不存在的阈值字段。

## 输入数据约定

主格式为 `experiment-repro-audit/scripts/leakage_scan.py --out-dir` 产出的 `leakage_scan.json`：

```json
{
  "schema": "experiment-repro-audit/leakage-scan/v1",
  "generated_at": "2026-12-17T18:08:00+00:00",
  "targets": ["tests\\fixtures\\leaky_project"],
  "file_count": 3,
  "scanned_files": ["baseline.py", "broken_syntax.py", "train_leaky.py"],
  "skipped_files": [],
  "parse_errors": [{"file": "broken_syntax.py", "line": 1, "message": "SyntaxError: invalid syntax"}],
  "csv_check": {
    "train_csv": "…/train.csv", "test_csv": "…/test.csv",
    "train_rows": 5, "test_rows": 4,
    "duplicate_rows": 2, "distinct_duplicate_rows": 2
  },
  "summary": {"high": 6, "medium": 1, "low": 2},
  "findings": [
    {
      "rule": "target_leakage_feature", "severity": "high",
      "file": "train_leaky.py", "line": 28,
      "reason": "…", "suggestion": "…",
      "confidence": "medium", "evidence": "feature_cols = […]"
    }
  ]
}
```

兼容读取：`issues` 作 `findings` 的别名；`rule_id` / `id` 作 `rule` 别名；`path` 作 `file` 别名；`message` / `detail` 作 `reason` 别名；`fix` / `recommendation` 作 `suggestion` 别名；严重度接受 `high/medium/low` 与 `高/中/低`。

## SDK 边界（按真实文档核对后的取舍）

- `file-preview` 贡献只能按扩展名匹配（`contributes.widget.extensions: ["json"]`），**不能按文件名 `leakage_scan.json` 过滤**。因此工作区里任何 `.json` 都会命中本 Widget；非审查报告 JSON 会走“不是审查报告”降级页。
- 文件内容不在 RenderRequest 里，必须在 `activate` 之后的 `context.render` 回调里通过 `context.files.read` 读取。Manifest 申请 `capabilities.files = { metadata: true, read: true }`，Host 逐次授权；被拒绝时显示“没有获得读取该文件的授权”并可点“重试读取”。
- 读取使用 `encoding: "base64"` 分块拼接（默认 64 KiB/块，上限 4 MiB 或 512 块），按原始字节拼接后统一 UTF-8 解码，避免分块切断多字节字符；后续块携带首块返回的 `expectedRevision`。兼容旧版 Host 只返回 `{content, encoding}` 的整份结果。
- `samples/*.json` 是完整 RenderRequest；样例文件内容放在 `preview/fixtures.json` 的 `files.read.<fileId>` 中（`check` 会强制核对引用覆盖）。`preview/fixtures.json` 只用于本地复现，不打进发布 ZIP。

## 工程结构

```
repro-report-preview/
├── manifest.json              作者清单（name/version/displayName/capabilities/samples）
├── package.json               构建/测试脚本；精确依赖 SDK 0.11.1
├── tsconfig.json / tsdown.config.ts / widget-toolchain.json
├── src/
│   ├── report-core.ts         纯渲染逻辑：解析、规范化、降级判断、HTML 生成、转义
│   ├── file-loader.ts         纯分块读取逻辑：base64 拼接、游标/eof/上限/中止
│   ├── widget.ts              DOM 胶水：主题令牌、加载/错误态、筛选按钮、重试
│   └── widget-host.ts         runWidgetHost 启动入口
├── samples/                   5 个 RenderRequest 样例（default/empty/legacy/malformed/other-json）
├── preview/fixtures.json      样例文件内容（本地预览用，不进发布包）
├── scripts/
│   ├── rename-iife.mjs        构建后改名
│   └── build_samples.py       只读调用 experiment-repro-audit 夹具重建 samples 与 fixtures
├── tests/                     node:test 单测（24 条）
└── output/                    发布回执、验证日志与最终 ZIP
```

## 本地命令

```bash
npm install                        # 首次
npm test                           # 24 条 Node 单测（node --test，直接跑 TS 源码）
npm run build                      # tsc --noEmit && tsdown && rename-iife
npm run check                      # bohr-widget check .
bohr-widget pack . --out output/repro-report-preview-0.1.0.zip --json
py -3 scripts/build_samples.py     # 需要时重建样例（只读 experiment-repro-audit 夹具）
```

## 测试覆盖（24/24 通过）

- `tests/report-core.test.mjs`（11 条）：正常报告解析/计数/渲染、严重度筛选与按钮状态、零问题空态、畸形 JSON 降级与转义、非报告 JSON、旧版缺字段兼容、summary 与 findings 不一致重算、空文本/非对象/BOM/未知严重度/非对象条目、issues 别名、仅 summary、XSS 全字段转义、escapeHtml。
- `tests/file-loader.test.mjs`（13 条）：分块 base64 拼接多字节字符与 expectedRevision、旧版单块 base64/utf8、读取失败透传与已读片段、抛异常归类、maxBytes 截断、maxChunks 截断、游标不推进保护、bytesRead=0 截断、短块视为读完、开始前/中途中止、非法 base64、进度回调。

## 样例数据（真实扫描输出，非手写）

`scripts/build_samples.py` 只读调用 `../experiment-repro-audit/scripts/leakage_scan.py` 扫描其 `tests/fixtures/leaky_project`（带 train/test CSV）与 `clean_project`，输出到本工程 `_scratch/gen/` 后再写入样例：

| sample id | 文件 | 内容 |
|---|---|---|
| `default` | `leakage_scan.json` | 真实泄漏夹具扫描：高 6 / 中 1 / 低 2、1 个语法错误、CSV 重复 2 行 |
| `empty` | `leakage_scan_clean.json` | 真实干净夹具扫描：零问题 |
| `legacy` | `old_leakage_report.json` | 缺 schema/扫描范围的旧版结构，演示兼容告警 |
| `malformed` | `broken_report.json` | 截断 JSON 且内嵌 `<script>`/`onerror` 字样，演示降级与转义 |
| `other-json` | `package.json` | 普通 JSON，演示“不是审查报告”降级页 |

## 验证与发布结果

- 本地：`npm test` 24/24；`npm run build` 通过；`bohr-widget check .` 6 项全过；`bohr-widget pack` ok（证据见 `output/verify-local.log`、`output/pack.json`）。
- 查重：`bohr widgets list --visibility all`（mine）与 `--scope all --query repro|report-preview` 均无同名/近似项。
- private 发布：`bohr widgets +publish --file output/repro-report-preview-0.1.0.zip --visibility private` → `ok:true`，4 步 `upload/commit/release-checks/publish` 全完成，`publishable:true`；release-checks 6 项中 5 passed + 1 warning（`security` 的 `network-api` 特征提示，与 SDK 模板同款、不阻断）。完整回执见 `output/publish-private.json`、`output/publish-private-summary.json`、`output/release-checks.json`。
- public 尝试（一次，未重试）：`bohr widgets set-visibility LWdfUNWqOO3Zn3w3 public` 返回 `409 WIDGET_PUBLIC_REQUIRES_APPROVED_VERSION`（“Submit a version for review; a Widget can be made public once one version is approved”），见 `output/public-attempt.json`。
- 公开审核提交（用户授权后执行一次）：`bohr widgets versions submit-review d8c098a56266417410370a9e13417737 --no-interactive -o json` → `ok:true`，版本状态 `pending_review`，`visibility: public`（审核队列中），`reviewDecision/reviewComment/reviewedAt` 均为 `null`，`updatedAt: 2026-12-17T18:24:21.431Z`；`bohr widgets get` 显示 Widget 本体仍 `visibility: private`。回执见 `output/submit-review.json`、`output/widget-get-after-review.json`、`output/versions-list-after-review.json`。
- 待用户事项：等待平台审核结论（可用 `bohr widgets versions get d8c098a56266417410370a9e13417737 -o json` 查询）；通过后执行 `bohr widgets set-visibility LWdfUNWqOO3Zn3w3 public`。本次未轮询、未自行设为 public、未打开浏览器。

## 限制与未验证

- 本机禁止启动任何浏览器，**未在真实玻尔客户端里目检首帧/样例预览/授权弹窗**；已验证的是构建、契约校验、样例与 fixtures 覆盖、Node 单测和平台上传/release-checks。真实渲染效果需在允许浏览器的环境或玻尔客户端里点开样例确认。
- `file-preview` 只能按 `.json` 扩展名挂载，无法只认 `leakage_scan.json` 文件名。
- 单文件读取上限 4 MiB（512 块）；超出时解析前 4 MiB 并在顶部给出截断提示。
- 只解析 `leakage_scan.json` 结构；`summarize_results.json`、预注册卡等其他 JSON 会落入“不是审查报告”降级页。
- 规则中文说明内置于 `report-core.ts`（8 条）；`leakage_scan.py` 新增规则后未知规则会显示 ID + “自定义/未知规则”，仍可正常展示 `reason/suggestion`。

## 开源许可与仓库

- GitHub：https://github.com/shen1950/repro-report-preview
- 许可证：MIT（见 [LICENSE](./LICENSE)）
