import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  EXPECTED_SCHEMA,
  parseReportText,
  renderReportHtml,
  escapeHtml,
} from "../src/report-core.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const fixtures = JSON.parse(readFileSync(join(root, "preview", "fixtures.json"), "utf8"));
const readFixture = (id) => fixtures.files.read[id].content;

test("正常报告：解析计数、条目、解析错误与 CSV 检查", () => {
  const vm = parseReportText(readFixture("sample-report"), "leakage_scan.json");
  assert.equal(vm.kind, "report");
  assert.equal(vm.compat, false);
  assert.deepEqual(vm.warnings, []);
  assert.equal(vm.report.schema, EXPECTED_SCHEMA);
  assert.deepEqual(vm.report.counts, { high: 6, medium: 1, low: 2 });
  assert.equal(vm.report.findings.length, 9);
  assert.equal(vm.report.fileCount, 3);
  assert.deepEqual(vm.report.scannedFiles, ["baseline.py", "broken_syntax.py", "train_leaky.py"]);
  assert.equal(vm.report.parseErrors.length, 1);
  assert.equal(vm.report.parseErrors[0].file, "broken_syntax.py");
  assert.equal(vm.report.parseErrors[0].line, 1);
  assert.equal(vm.report.csvCheck.duplicateRows, 2);
  assert.equal(vm.report.csvCheck.distinctDuplicateRows, 2);
  assert.equal(vm.report.csvCheck.trainRows, 5);
  const first = vm.report.findings.find((f) => f.rule === "target_leakage_feature");
  assert.equal(first.severity, "high");
  assert.equal(first.file, "train_leaky.py");
  assert.equal(first.line, 28);
  assert.match(first.suggestion, /移除标签列/);
});

test("正常报告：渲染总览、分组、声明、解析错误与扫描范围", () => {
  const vm = parseReportText(readFixture("sample-report"), "leakage_scan.json");
  const html = renderReportHtml(vm, { filter: "all", mode: "light" });
  assert.match(html, /启发式初检/);
  assert.match(html, /需人工确认/);
  assert.match(html, /不能替代代码审查/);
  assert.match(html, /train_leaky\.py:28/);
  assert.match(html, /疑似目标泄漏特征/);
  assert.match(html, /修改建议/);
  assert.match(html, /解析失败的文件/);
  assert.match(html, /broken_syntax\.py:1/);
  assert.match(html, /跨集合重复行检查/);
  assert.match(html, /tests\\fixtures\\leaky_project/);
  assert.match(html, /扫描范围（3 个文件/);
  assert.match(html, /rr-group-high/);
  assert.match(html, /rr-group-medium/);
  assert.match(html, /rr-group-low/);
  assert.match(html, /data-filter="high"/);
  assert.match(html, /rr rr-light/);
});

test("严重度筛选：只保留所选分组并标记按钮", () => {
  const vm = parseReportText(readFixture("sample-report"), "leakage_scan.json");
  const highOnly = renderReportHtml(vm, { filter: "high", mode: "dark" });
  assert.match(highOnly, /rr rr-dark/);
  assert.match(highOnly, /rr-group-high/);
  assert.doesNotMatch(highOnly, /rr-group-medium/);
  assert.doesNotMatch(highOnly, /rr-group-low/);
  assert.match(highOnly, /class="rr-filter rr-filter-high is-active" data-filter="high" aria-pressed="true"/);
  const bogus = renderReportHtml(vm, { filter: "drop table", mode: "neon" });
  assert.match(bogus, /rr rr-light/);
  assert.match(bogus, /class="rr-filter rr-filter-all is-active" data-filter="all" aria-pressed="true"/);
});

test("零问题报告：明确未命中展示与声明", () => {
  const vm = parseReportText(readFixture("sample-empty"), "leakage_scan_clean.json");
  assert.equal(vm.kind, "report");
  assert.deepEqual(vm.report.counts, { high: 0, medium: 0, low: 0 });
  assert.equal(vm.report.findings.length, 0);
  const html = renderReportHtml(vm);
  assert.match(html, /未命中任何规则/);
  assert.match(html, /未命中不等于不存在泄漏/);
  assert.match(html, /启发式初检/);
  assert.match(html, /1 个文件/);
  assert.doesNotMatch(html, /rr-card/);
});

test("畸形 JSON：友好降级并转义原始片段", () => {
  const vm = parseReportText(readFixture("sample-malformed"), "broken_report.json");
  assert.equal(vm.kind, "error");
  assert.equal(vm.title, "无法解析为 JSON");
  const html = renderReportHtml(vm);
  assert.match(html, /无法解析为 JSON/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(html, /<img /);
  assert.match(html, /broken_report\.json/);
});

test("非审查报告 JSON：说明支持范围并展示顶层字段", () => {
  const vm = parseReportText(readFixture("sample-other"), "package.json");
  assert.equal(vm.kind, "unsupported");
  assert.ok(vm.topKeys.includes("dependencies"));
  const html = renderReportHtml(vm);
  assert.match(html, /不是审查报告/);
  assert.match(html, /experiment-repro-audit\/leakage-scan\/v1/);
  assert.match(html, /dependencies/);
});

test("旧版/缺字段报告：兼容模式提示且不白屏", () => {
  const vm = parseReportText(readFixture("sample-legacy"), "old_leakage_report.json");
  assert.equal(vm.kind, "report");
  assert.equal(vm.compat, true);
  assert.ok(vm.warnings.some((w) => w.includes("schema")));
  assert.equal(vm.warnings.length, 1);
  assert.deepEqual(vm.report.counts, { high: 1, medium: 0, low: 0 });
  const html = renderReportHtml(vm);
  assert.match(html, /解析提示/);
  assert.match(html, /自定义\/未知规则/);
  assert.match(html, /src\/old\.py:12/);
  assert.match(html, /旧版报告只包含必要字段/);
});

test("summary 与 findings 不一致：按实际条目统计并给出提示", () => {
  const text = JSON.stringify({
    schema: EXPECTED_SCHEMA,
    summary: { high: 99, medium: 0, low: 0 },
    file_count: 1,
    findings: [
      {
        rule: "missing_seed",
        severity: "high",
        file: "a.py",
        line: 0,
        reason: "未设置随机种子",
        suggestion: "设置随机种子",
      },
    ],
  });
  const vm = parseReportText(text, "mismatch.json");
  assert.equal(vm.kind, "report");
  assert.deepEqual(vm.report.counts, { high: 1, medium: 0, low: 0 });
  assert.ok(vm.warnings.some((w) => w.includes("不一致")));
  const html = renderReportHtml(vm);
  assert.match(html, /<code>a\.py<\/code>/);
  assert.doesNotMatch(html, /a\.py:0/);
});

test("字段缺失与异常类型：空文本、非对象、BOM、未知严重度、非对象条目", () => {
  assert.equal(parseReportText("", "x.json").kind, "error");
  assert.equal(parseReportText("   \n", "x.json").title, "文件内容为空");
  const arr = parseReportText("[1,2,3]", "x.json");
  assert.equal(arr.kind, "error");
  assert.equal(arr.title, "不是审查报告");
  assert.match(arr.detail, /数组/);

  const bom = parseReportText("\uFEFF" + readFixture("sample-empty"), "bom.json");
  assert.equal(bom.kind, "report");

  const messy = JSON.stringify({
    findings: [
      "not-an-object",
      { rule: "missing_seed", severity: "严重", file: "b.py", line: "7", reason: 123, suggestion: null },
    ],
  });
  const vm = parseReportText(messy, "messy.json");
  assert.equal(vm.kind, "report");
  assert.equal(vm.report.findings.length, 1);
  assert.equal(vm.report.findings[0].severity, "low");
  assert.equal(vm.report.findings[0].line, null);
  assert.equal(vm.report.findings[0].reason, "123");
  assert.equal(vm.report.findings[0].suggestion, "");
  assert.ok(vm.warnings.some((w) => w.includes("不是对象")));
  assert.ok(vm.warnings.some((w) => w.includes("severity")));
  assert.match(renderReportHtml(vm), /报告未提供修改建议/);

  const issuesAlias = parseReportText(
    JSON.stringify({
      schema: EXPECTED_SCHEMA,
      summary: { high: 0, medium: 1, low: 0 },
      issues: [{ rule: "single_seed", severity: "medium", file: "c.py", line: 5, reason: "只跑了一个 seed" }],
    }),
    "issues.json",
  );
  assert.equal(issuesAlias.kind, "report");
  assert.equal(issuesAlias.compat, true);
  assert.deepEqual(issuesAlias.report.counts, { high: 0, medium: 1, low: 0 });
  assert.ok(issuesAlias.warnings.some((w) => w.includes("issues")));

  const summaryOnly = parseReportText(
    JSON.stringify({ schema: EXPECTED_SCHEMA, summary: { high: 2, medium: 1, low: 0 } }),
    "summary-only.json",
  );
  assert.equal(summaryOnly.kind, "report");
  assert.deepEqual(summaryOnly.report.counts, { high: 2, medium: 1, low: 0 });
  assert.ok(summaryOnly.warnings.some((w) => w.includes("缺少 findings")));
});

test("XSS：所有报告文本与文件名都转义", () => {
  const payload = {
    schema: EXPECTED_SCHEMA,
    generated_at: "<script>alert('time')</script>",
    targets: ["<img src=x onerror=alert(1)>"],
    file_count: 1,
    scanned_files: ["</details><script>alert('s')</script>"],
    skipped_files: ['"><svg onload=alert(9)>'],
    parse_errors: [{ file: "<b>pe.py</b>", line: 2, message: "<script>alert('pe')</script>" }],
    csv_check: {
      train_csv: "<script>t</script>",
      test_csv: "<script>v</script>",
      train_rows: 1,
      test_rows: 1,
      duplicate_rows: 0,
      distinct_duplicate_rows: 0,
    },
    summary: { high: 1, medium: 0, low: 0 },
    findings: [
      {
        rule: "<img src=x onerror=alert(1)>",
        severity: "high",
        file: 'a.py" onmouseover="alert(2)',
        line: 3,
        reason: "<script>alert('reason')</script>",
        suggestion: "</p><script>alert('sug')</script>",
        confidence: "<script>alert('c')</script>",
        evidence: "<svg onload=alert(3)>",
      },
    ],
  };
  const vm = parseReportText(JSON.stringify(payload), '</span><script>alert("name")</script>.json');
  const html = renderReportHtml(vm);
  for (const forbidden of [
    "<script>",
    "<img ",
    "<svg ",
    "</details><script>",
    'onmouseover="alert',
    "<b>pe.py",
  ]) {
    assert.equal(html.includes(forbidden), false, `输出不应包含未转义的 ${forbidden}`);
  }
  assert.match(html, /&lt;script&gt;alert\(&#39;reason&#39;\)&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /a\.py&quot; onmouseover=&quot;alert\(2\):3/);
});

test("escapeHtml 覆盖五种特殊字符", () => {
  assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
  assert.equal(escapeHtml(null), "");
  assert.equal(escapeHtml(42), "42");
});
