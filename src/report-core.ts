export type Severity = "high" | "medium" | "low";
export type SeverityFilter = "all" | Severity;

export const EXPECTED_SCHEMA = "experiment-repro-audit/leakage-scan/v1";

export const RULE_TITLES: Record<string, string> = {
  pre_split_scaling: "归一化/标准化在划分之前或对全量数据执行",
  test_set_selection: "用测试集指标选择 epoch / 模型 / 超参数",
  window_boundary: "滑动窗口跨 train/test 边界或重叠",
  missing_seed: "未设置随机种子",
  single_seed: "只使用单个随机种子",
  target_leakage_feature: "疑似目标泄漏特征",
  csv_cross_split_duplicates: "训练集与测试集存在重复行",
  syntax_error: "文件语法错误，AST 分析被跳过",
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  high: "高",
  medium: "中",
  low: "低",
};

export interface ReportFinding {
  rule: string;
  severity: Severity;
  file: string;
  line: number | null;
  reason: string;
  suggestion: string;
  confidence: string;
  evidence: string;
}

export interface ReportParseError {
  file: string;
  line: number | null;
  message: string;
}

export interface ReportCsvCheck {
  trainCsv: string;
  testCsv: string;
  trainRows: number | null;
  testRows: number | null;
  duplicateRows: number | null;
  distinctDuplicateRows: number | null;
}

export interface ScanReport {
  schema: string | null;
  generatedAt: string | null;
  targets: string[];
  fileCount: number | null;
  scannedFiles: string[];
  skippedFiles: string[];
  parseErrors: ReportParseError[];
  csvCheck: ReportCsvCheck | null;
  counts: Record<Severity, number>;
  findings: ReportFinding[];
}

export interface ReportViewModel {
  kind: "report";
  fileName: string;
  report: ScanReport;
  compat: boolean;
  warnings: string[];
}

export interface UnsupportedViewModel {
  kind: "unsupported";
  fileName: string;
  schema: string | null;
  topKeys: string[];
  preview: string;
}

export interface ErrorViewModel {
  kind: "error";
  fileName: string;
  title: string;
  detail: string;
  excerpt: string;
}

export type ViewModel = ReportViewModel | UnsupportedViewModel | ErrorViewModel;

export interface RenderOptions {
  filter?: SeverityFilter;
  mode?: "light" | "dark";
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}

function lineOf(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return Math.trunc(value);
  return null;
}

function intOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return Math.trunc(value);
  return null;
}

function normalizeSeverity(value: unknown): Severity | null {
  const raw = textOf(value).trim().toLowerCase();
  if (raw === "high" || raw === "高") return "high";
  if (raw === "medium" || raw === "中") return "medium";
  if (raw === "low" || raw === "低") return "low";
  return null;
}

function normalizeCsvCheck(value: unknown): ReportCsvCheck | null {
  if (!isRecord(value)) return null;
  const csvCheck: ReportCsvCheck = {
    trainCsv: textOf(value.train_csv),
    testCsv: textOf(value.test_csv),
    trainRows: intOrNull(value.train_rows),
    testRows: intOrNull(value.test_rows),
    duplicateRows: intOrNull(value.duplicate_rows),
    distinctDuplicateRows: intOrNull(value.distinct_duplicate_rows),
  };
  const hasAny =
    csvCheck.trainCsv ||
    csvCheck.testCsv ||
    csvCheck.trainRows !== null ||
    csvCheck.testRows !== null ||
    csvCheck.duplicateRows !== null;
  return hasAny ? csvCheck : null;
}

function stringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.map((item) => textOf(item)).filter((item) => item.length > 0);
}

function looksLikeScanReport(obj: Record<string, unknown>): boolean {
  if (typeof obj.schema === "string" && obj.schema.includes("leakage-scan")) return true;
  if (Array.isArray(obj.findings)) return true;
  if (Array.isArray(obj.issues) && isRecord(obj.summary)) return true;
  if (isRecord(obj.summary) && ("high" in obj.summary || "medium" in obj.summary || "low" in obj.summary)) {
    return true;
  }
  return false;
}

export function parseReportText(text: string, fileName = ""): ViewModel {
  const name = textOf(fileName);
  const raw = typeof text === "string" ? text : textOf(text);
  const cleaned = raw.replace(/^\uFEFF/, "");
  if (!cleaned.trim()) {
    return {
      kind: "error",
      fileName: name,
      title: "文件内容为空",
      detail: "当前 JSON 文件没有任何内容，无法解析审查报告。",
      excerpt: "",
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      kind: "error",
      fileName: name,
      title: "无法解析为 JSON",
      detail: `文件不是合法的 JSON：${message}`,
      excerpt: cleaned.slice(0, 500),
    };
  }
  if (!isRecord(parsed)) {
    const actual = Array.isArray(parsed) ? "数组" : parsed === null ? "null" : typeof parsed;
    return {
      kind: "error",
      fileName: name,
      title: "不是审查报告",
      detail: `JSON 顶层必须是对象，实际是：${actual}。`,
      excerpt: cleaned.slice(0, 500),
    };
  }
  if (!looksLikeScanReport(parsed)) {
    return {
      kind: "unsupported",
      fileName: name,
      schema: typeof parsed.schema === "string" ? parsed.schema : null,
      topKeys: Object.keys(parsed).slice(0, 40),
      preview: JSON.stringify(parsed, null, 2).slice(0, 900),
    };
  }

  const warnings: string[] = [];
  let compat = false;

  let schema: string | null = null;
  if (typeof parsed.schema === "string" && parsed.schema.trim()) {
    schema = parsed.schema.trim();
    if (schema !== EXPECTED_SCHEMA) {
      compat = true;
      warnings.push(
        `报告 schema 为 "${schema}"，与已验证的 ${EXPECTED_SCHEMA} 不同，已按兼容模式尽力展示。`,
      );
    }
  } else {
    compat = true;
    warnings.push(`报告缺少 schema 字段（可能是旧版或手工文件），已按兼容模式展示。`);
  }

  const rawFindings: unknown[] = Array.isArray(parsed.findings)
    ? parsed.findings
    : Array.isArray(parsed.issues)
      ? parsed.issues
      : [];
  if (!Array.isArray(parsed.findings)) {
    if (Array.isArray(parsed.issues)) {
      compat = true;
      warnings.push("报告缺少 findings 字段，已回退读取 issues 字段。");
    } else {
      warnings.push("报告缺少 findings 数组，无法列出问题条目。");
    }
  }

  const findings: ReportFinding[] = [];
  let skippedEntries = 0;
  let unknownSeverity = 0;
  for (const entry of rawFindings) {
    if (!isRecord(entry)) {
      skippedEntries += 1;
      continue;
    }
    const normalized = normalizeSeverity(entry.severity);
    if (normalized === null) unknownSeverity += 1;
    const rule = textOf(entry.rule, "") || textOf(entry.rule_id, "") || textOf(entry.id, "") || "unknown";
    findings.push({
      rule,
      severity: normalized ?? "low",
      file: textOf(entry.file, "") || textOf(entry.path, "") || "（未记录文件）",
      line: lineOf(entry.line),
      reason: textOf(entry.reason, "") || textOf(entry.message, "") || textOf(entry.detail, ""),
      suggestion: textOf(entry.suggestion, "") || textOf(entry.fix, "") || textOf(entry.recommendation, ""),
      confidence: textOf(entry.confidence),
      evidence: textOf(entry.evidence),
    });
  }
  if (skippedEntries > 0) {
    warnings.push(`findings 中有 ${skippedEntries} 条不是对象，已跳过。`);
  }
  if (unknownSeverity > 0) {
    warnings.push(`有 ${unknownSeverity} 条问题的 severity 无法识别，已归入“低”。`);
  }

  const computed: Record<Severity, number> = { high: 0, medium: 0, low: 0 };
  for (const finding of findings) computed[finding.severity] += 1;

  const counts: Record<Severity, number> = { ...computed };
  const summaryRecord = isRecord(parsed.summary) ? parsed.summary : null;
  if (Array.isArray(parsed.findings) || Array.isArray(parsed.issues)) {
    if (summaryRecord) {
      const reported: Record<Severity, number | null> = {
        high: intOrNull(summaryRecord.high),
        medium: intOrNull(summaryRecord.medium),
        low: intOrNull(summaryRecord.low),
      };
      const mismatch = (["high", "medium", "low"] as Severity[]).some(
        (sev) => reported[sev] !== null && reported[sev] !== computed[sev],
      );
      if (mismatch) {
        warnings.push(
          `报告 summary（高 ${reported.high ?? "?"} / 中 ${reported.medium ?? "?"} / 低 ${reported.low ?? "?"}）与 findings 实际条目数不一致，已按实际条目统计。`,
        );
      }
    } else if (findings.length > 0) {
      warnings.push("报告缺少 summary 字段，已按 findings 实际条目统计。");
    }
  } else if (summaryRecord) {
    (["high", "medium", "low"] as Severity[]).forEach((sev) => {
      const value = intOrNull(summaryRecord[sev]);
      if (value !== null) counts[sev] = value;
    });
  }

  const parseErrors: ReportParseError[] = [];
  if (Array.isArray(parsed.parse_errors)) {
    for (const item of parsed.parse_errors) {
      if (!isRecord(item)) continue;
      parseErrors.push({
        file: textOf(item.file) || "（未记录文件）",
        line: lineOf(item.line),
        message: textOf(item.message),
      });
    }
  }

  const targets = stringList(parsed.targets) ?? (typeof parsed.targets === "string" ? [parsed.targets] : []);
  const scannedFiles = stringList(parsed.scanned_files) ?? [];
  const skippedFiles = stringList(parsed.skipped_files) ?? [];
  const fileCount = intOrNull(parsed.file_count) ?? (Array.isArray(parsed.scanned_files) ? scannedFiles.length : null);
  if (intOrNull(parsed.file_count) === null && Array.isArray(parsed.scanned_files)) {
    warnings.push("报告缺少 file_count 字段，已按 scanned_files 长度统计。");
  }

  return {
    kind: "report",
    fileName: name,
    compat,
    warnings,
    report: {
      schema,
      generatedAt: typeof parsed.generated_at === "string" ? parsed.generated_at : null,
      targets,
      fileCount,
      scannedFiles,
      skippedFiles,
      parseErrors,
      csvCheck: normalizeCsvCheck(parsed.csv_check),
      counts,
      findings,
    },
  };
}

function locationLabel(file: string, line: number | null): string {
  if (line !== null && line > 0) return `${file}:${line}`;
  return file;
}

function renderList(items: string[], emptyText: string): string {
  if (items.length === 0) return `<p class="rr-muted">${escapeHtml(emptyText)}</p>`;
  return `<ul class="rr-file-list">${items.map((item) => `<li><code>${escapeHtml(item)}</code></li>`).join("")}</ul>`;
}

function renderFindingCard(finding: ReportFinding): string {
  const sev = finding.severity;
  const title = RULE_TITLES[finding.rule] ?? "自定义/未知规则";
  const loc = locationLabel(finding.file, finding.line);
  const confidence = finding.confidence
    ? `<span class="rr-confidence">置信度 ${escapeHtml(finding.confidence)}</span>`
    : "";
  const evidence = finding.evidence
    ? `<div class="rr-field"><div class="rr-label">证据</div><pre class="rr-code"><code>${escapeHtml(finding.evidence)}</code></pre></div>`
    : "";
  return `
<article class="rr-card rr-sev-${sev}">
  <div class="rr-card-head">
    <span class="rr-badge rr-badge-${sev}">${SEVERITY_LABEL[sev]}</span>
    <code class="rr-rule">${escapeHtml(finding.rule)}</code>
    <span class="rr-rule-title">${escapeHtml(title)}</span>
    ${confidence}
  </div>
  <div class="rr-loc"><code>${escapeHtml(loc)}</code></div>
  <div class="rr-field">
    <div class="rr-label">问题描述</div>
    <p class="rr-reason">${escapeHtml(finding.reason || "（报告未提供问题描述）")}</p>
  </div>
  <div class="rr-field">
    <div class="rr-label">修改建议</div>
    <p class="rr-suggestion">${escapeHtml(finding.suggestion || "（报告未提供修改建议）")}</p>
  </div>
  ${evidence}
</article>`.trim();
}

function renderReport(report: ScanReport, fileName: string, warnings: string[], filter: SeverityFilter): string {
  const total = report.findings.length;
  const metaParts: string[] = [];
  if (report.generatedAt) metaParts.push(`生成时间 ${report.generatedAt}`);
  if (report.schema) metaParts.push(`schema ${report.schema}`);
  if (report.targets.length > 0) metaParts.push(`扫描目标 ${report.targets.join("、")}`);

  const warningHtml = warnings.length
    ? `<div class="rr-warnings" role="alert"><strong>解析提示</strong><ul>${warnings
        .map((w) => `<li>${escapeHtml(w)}</li>`)
        .join("")}</ul></div>`
    : "";

  const stats = [
    { key: "high", label: "高严重度", value: report.counts.high },
    { key: "medium", label: "中严重度", value: report.counts.medium },
    { key: "low", label: "低严重度", value: report.counts.low },
    { key: "files", label: "已扫描文件", value: report.fileCount === null ? "—" : report.fileCount },
    { key: "errors", label: "解析错误", value: report.parseErrors.length },
    { key: "skipped", label: "跳过文件", value: report.skippedFiles.length },
  ];
  const statHtml = stats
    .map(
      (s) =>
        `<div class="rr-stat rr-stat-${s.key}"><div class="rr-stat-value">${escapeHtml(s.value)}</div><div class="rr-stat-label">${escapeHtml(s.label)}</div></div>`,
    )
    .join("");

  const filterOptions: Array<{ key: SeverityFilter; label: string; count: number }> = [
    { key: "all", label: "全部", count: total },
    { key: "high", label: "高", count: report.counts.high },
    { key: "medium", label: "中", count: report.counts.medium },
    { key: "low", label: "低", count: report.counts.low },
  ];
  const filterHtml = `<div class="rr-filters" role="group" aria-label="按严重度筛选">${filterOptions
    .map(
      (opt) =>
        `<button type="button" class="rr-filter rr-filter-${opt.key}${filter === opt.key ? " is-active" : ""}" data-filter="${opt.key}" aria-pressed="${filter === opt.key ? "true" : "false"}">${escapeHtml(opt.label)} <span class="rr-filter-count">${escapeHtml(opt.count)}</span></button>`,
    )
    .join("")}</div>`;

  let body = "";
  if (total === 0 && filter === "all") {
    const fileNote = report.fileCount === null ? "" : `本次扫描的 ${report.fileCount} 个文件中`;
    body = `<section class="rr-empty">
  <div class="rr-empty-title">未命中任何规则</div>
  <p>${escapeHtml(fileNote)}未发现符合本 Skill 规则的数据泄漏或复现严谨性风险模式。</p>
  <p class="rr-muted">未命中不等于不存在泄漏。请结合实验预注册卡、数据划分清单与人工复核确认。</p>
</section>`;
  } else {
    const sections: string[] = [];
    for (const sev of ["high", "medium", "low"] as Severity[]) {
      if (filter !== "all" && filter !== sev) continue;
      const group = report.findings.filter((f) => f.severity === sev);
      const cards = group.length
        ? group.map((f) => renderFindingCard(f)).join("\n")
        : `<p class="rr-muted">该严重度下没有问题。</p>`;
      sections.push(`<section class="rr-group rr-group-${sev}" data-severity="${sev}">
  <h2 class="rr-group-title"><span class="rr-badge rr-badge-${sev}">${SEVERITY_LABEL[sev]}</span><span>${escapeHtml(SEVERITY_LABEL[sev])}严重度</span><span class="rr-group-count">${group.length} 条</span></h2>
  ${cards}
</section>`);
    }
    body = sections.join("\n");
  }

  const parseErrorHtml = report.parseErrors.length
    ? `<section class="rr-section rr-parse-errors">
  <h2 class="rr-section-title">解析失败的文件 <span class="rr-count-pill">${report.parseErrors.length}</span></h2>
  <ul class="rr-error-list">${report.parseErrors
    .map(
      (pe) =>
        `<li><code>${escapeHtml(locationLabel(pe.file, pe.line))}</code><span>${escapeHtml(pe.message || "（未提供错误信息）")}</span></li>`,
    )
    .join("")}</ul>
  <p class="rr-muted">这些文件未能完整解析，其中的泄漏模式可能被漏检。</p>
</section>`
    : "";

  let csvHtml = "";
  if (report.csvCheck) {
    const cc = report.csvCheck;
    const rowsVal = (v: number | null) => (v === null ? "—" : v);
    csvHtml = `<section class="rr-section rr-csv">
  <h2 class="rr-section-title">跨集合重复行检查（CSV）</h2>
  <div class="rr-kv">
    <div><span class="rr-label">训练集</span><code>${escapeHtml(cc.trainCsv || "—")}</code><span class="rr-muted">${escapeHtml(rowsVal(cc.trainRows))} 行</span></div>
    <div><span class="rr-label">测试集</span><code>${escapeHtml(cc.testCsv || "—")}</code><span class="rr-muted">${escapeHtml(rowsVal(cc.testRows))} 行</span></div>
    <div><span class="rr-label">跨集合重复行</span><strong>${escapeHtml(rowsVal(cc.duplicateRows))}</strong><span class="rr-muted">种数 ${escapeHtml(rowsVal(cc.distinctDuplicateRows))}</span></div>
  </div>
</section>`;
  }

  const scopeHtml = `<details class="rr-details">
  <summary>扫描范围（${report.scannedFiles.length} 个文件${report.skippedFiles.length ? `，跳过 ${report.skippedFiles.length} 个` : ""}）</summary>
  <div class="rr-details-body">
    <div class="rr-label">扫描目标</div>
    ${renderList(report.targets, "报告未记录扫描目标")}
    <div class="rr-label">已扫描文件</div>
    ${renderList(report.scannedFiles, "报告未记录已扫描文件")}
    <div class="rr-label">已跳过文件</div>
    ${renderList(report.skippedFiles, "无跳过文件")}
  </div>
</details>`;

  return `<div class="rr-inner">
<header class="rr-head">
  <div class="rr-title-row">
    <h1>复现审查报告</h1>
    ${fileName ? `<span class="rr-file" title="${escapeHtml(fileName)}">${escapeHtml(fileName)}</span>` : ""}
  </div>
  ${metaParts.length ? `<div class="rr-meta">${metaParts.map((p) => `<span>${escapeHtml(p)}</span>`).join("")}</div>` : ""}
  <div class="rr-disclaimer" role="note">
    <strong>启发式初检 · 需人工确认</strong>
    <span>本报告是静态启发式规则的初筛结果，不能替代代码审查。命中项需对照源码与数据逐条确认；未命中也不代表不存在泄漏。</span>
  </div>
  ${warningHtml}
</header>
<section class="rr-stats" aria-label="报告总览">${statHtml}</section>
${filterHtml}
<div class="rr-body">
${body}
${parseErrorHtml}
${csvHtml}
${scopeHtml}
</div>
<footer class="rr-foot">experiment-repro-audit 扫描结果 · 静态启发式初筛</footer>
</div>`;
}

function renderUnsupported(vm: UnsupportedViewModel): string {
  const schemaLine = vm.schema
    ? `检测到的 schema：<code>${escapeHtml(vm.schema)}</code>`
    : "未检测到 schema 字段。";
  const keys = vm.topKeys.length
    ? `<div class="rr-label">顶层字段</div><div class="rr-chips">${vm.topKeys
        .map((k) => `<code class="rr-chip">${escapeHtml(k)}</code>`)
        .join("")}</div>`
    : "";
  return `<div class="rr-inner">
<header class="rr-head">
  <div class="rr-title-row"><h1>不是审查报告</h1>${vm.fileName ? `<span class="rr-file" title="${escapeHtml(vm.fileName)}">${escapeHtml(vm.fileName)}</span>` : ""}</div>
</header>
<section class="rr-empty rr-unsupported">
  <div class="rr-empty-title">这份 JSON 不是 experiment-repro-audit 的泄漏扫描报告</div>
  <p>本预览只解析 <code>${escapeHtml(EXPECTED_SCHEMA)}</code> 结构的 <code>leakage_scan.json</code>。${schemaLine}</p>
  ${keys}
  <div class="rr-label">原始内容预览</div>
  <pre class="rr-code rr-excerpt"><code>${escapeHtml(vm.preview)}${vm.preview.length >= 900 ? "…" : ""}</code></pre>
</section>
<footer class="rr-foot">repro-report-preview</footer>
</div>`;
}

function renderError(vm: ErrorViewModel): string {
  return `<div class="rr-inner">
<header class="rr-head">
  <div class="rr-title-row"><h1>${escapeHtml(vm.title)}</h1>${vm.fileName ? `<span class="rr-file" title="${escapeHtml(vm.fileName)}">${escapeHtml(vm.fileName)}</span>` : ""}</div>
</header>
<section class="rr-empty rr-error">
  <p>${escapeHtml(vm.detail)}</p>
  <p class="rr-muted">可重新运行 experiment-repro-audit 的 leakage_scan.py 生成完整报告后再打开；以下是文件开头内容（已转义展示）：</p>
  ${vm.excerpt ? `<pre class="rr-code rr-excerpt"><code>${escapeHtml(vm.excerpt)}</code></pre>` : ""}
</section>
<footer class="rr-foot">repro-report-preview</footer>
</div>`;
}

export function renderReportHtml(vm: ViewModel, options: RenderOptions = {}): string {
  const filter: SeverityFilter =
    options.filter === "high" || options.filter === "medium" || options.filter === "low"
      ? options.filter
      : "all";
  const mode = options.mode === "dark" ? "dark" : "light";
  let inner: string;
  if (vm.kind === "report") {
    inner = renderReport(vm.report, vm.fileName, vm.warnings, filter);
  } else if (vm.kind === "unsupported") {
    inner = renderUnsupported(vm);
  } else {
    inner = renderError(vm);
  }
  return `<div class="rr rr-${mode}">${inner}</div>`;
}
