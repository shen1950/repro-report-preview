import type { WidgetContext, FileReference, FileReadInput } from "@dp-bohrium/widget-sdk";
import { collectFileText } from "./file-loader.ts";
import {
  escapeHtml,
  parseReportText,
  renderReportHtml,
  type SeverityFilter,
  type ViewModel,
} from "./report-core.ts";

const STYLE_ID = "repro-report-preview-style";

function installStyle(context: WidgetContext) {
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
* { box-sizing: border-box; }
html, body { height: 100%; min-height: 0; margin: 0; }
body { font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; overflow: hidden; }
#repro-report-root { height: 100%; min-height: 0; min-width: 0; overflow: auto; -webkit-overflow-scrolling: touch; }
#repro-report-root * { min-width: 0; }
.rr { min-height: 100%; width: 100%; background: var(--rr-bg); color: var(--rr-fg); font-size: 14px; line-height: 1.55; }
.rr-light { --rr-high: #b42318; --rr-high-bg: #fdecea; --rr-medium: #9a5b00; --rr-medium-bg: #fff4e0; --rr-low: #1f6b3a; --rr-low-bg: #e8f5ec; }
.rr-dark { --rr-high: #ff8a80; --rr-high-bg: rgba(255, 99, 71, 0.16); --rr-medium: #ffc46b; --rr-medium-bg: rgba(255, 180, 70, 0.16); --rr-low: #8fd19e; --rr-low-bg: rgba(110, 200, 130, 0.16); }
.rr-inner { max-width: 920px; margin: 0 auto; padding: 16px 16px 24px; display: flex; flex-direction: column; gap: 14px; }
.rr-head { display: flex; flex-direction: column; gap: 8px; }
.rr-title-row { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.rr-title-row h1 { margin: 0; font-size: 20px; line-height: 1.3; font-weight: 650; }
.rr-file { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; color: var(--rr-muted-fg); overflow-wrap: anywhere; }
.rr-meta { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 12px; color: var(--rr-muted-fg); }
.rr-meta span { overflow-wrap: anywhere; }
.rr-disclaimer { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--rr-border); border-left: 4px solid var(--rr-primary); background: var(--rr-muted); font-size: 13px; }
.rr-disclaimer strong { font-size: 13px; }
.rr-warnings { padding: 10px 12px; border-radius: 8px; border: 1px solid var(--rr-border); background: var(--rr-medium-bg); color: var(--rr-fg); font-size: 13px; }
.rr-warnings ul { margin: 4px 0 0; padding-left: 18px; }
.rr-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(108px, 1fr)); gap: 8px; }
.rr-stat { border: 1px solid var(--rr-border); border-radius: 8px; padding: 10px 12px; background: var(--rr-bg); display: flex; flex-direction: column; gap: 2px; }
.rr-stat-value { font-size: 22px; font-weight: 650; line-height: 1.2; }
.rr-stat-label { font-size: 12px; color: var(--rr-muted-fg); }
.rr-stat-high .rr-stat-value { color: var(--rr-high); }
.rr-stat-medium .rr-stat-value { color: var(--rr-medium); }
.rr-stat-low .rr-stat-value { color: var(--rr-low); }
.rr-filters { display: flex; flex-wrap: wrap; gap: 6px; }
.rr-filter { appearance: none; font: inherit; font-size: 13px; padding: 5px 12px; border-radius: 999px; border: 1px solid var(--rr-border); background: var(--rr-bg); color: var(--rr-fg); cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
.rr-filter:hover { background: var(--rr-muted); }
.rr-filter.is-active { background: var(--rr-primary); border-color: var(--rr-primary); color: var(--rr-bg); }
.rr-filter-count { font-size: 12px; opacity: 0.85; }
.rr-body { display: flex; flex-direction: column; gap: 14px; }
.rr-group { display: flex; flex-direction: column; gap: 8px; }
.rr-group-title { display: flex; align-items: center; gap: 8px; margin: 4px 0 0; font-size: 15px; font-weight: 650; }
.rr-group-count { font-size: 12px; font-weight: 400; color: var(--rr-muted-fg); }
.rr-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 22px; padding: 1px 7px; border-radius: 6px; font-size: 12px; font-weight: 650; line-height: 1.5; }
.rr-badge-high { background: var(--rr-high-bg); color: var(--rr-high); }
.rr-badge-medium { background: var(--rr-medium-bg); color: var(--rr-medium); }
.rr-badge-low { background: var(--rr-low-bg); color: var(--rr-low); }
.rr-card { border: 1px solid var(--rr-border); border-left: 4px solid var(--rr-border); border-radius: 8px; padding: 12px 14px; background: var(--rr-bg); display: flex; flex-direction: column; gap: 8px; }
.rr-sev-high { border-left-color: var(--rr-high); }
.rr-sev-medium { border-left-color: var(--rr-medium); }
.rr-sev-low { border-left-color: var(--rr-low); }
.rr-card-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rr-rule { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; padding: 1px 6px; border-radius: 5px; background: var(--rr-muted); color: var(--rr-fg); overflow-wrap: anywhere; }
.rr-rule-title { font-weight: 600; overflow-wrap: anywhere; }
.rr-confidence { font-size: 12px; color: var(--rr-muted-fg); margin-left: auto; }
.rr-loc { font-size: 12px; color: var(--rr-muted-fg); overflow-wrap: anywhere; }
.rr-loc code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.rr-field { display: flex; flex-direction: column; gap: 2px; }
.rr-label { font-size: 12px; color: var(--rr-muted-fg); font-weight: 600; margin-top: 2px; }
.rr-reason, .rr-suggestion { margin: 0; overflow-wrap: anywhere; }
.rr-code { margin: 0; padding: 8px 10px; border-radius: 6px; background: var(--rr-muted); border: 1px solid var(--rr-border); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; overflow-x: auto; }
.rr-section { display: flex; flex-direction: column; gap: 8px; }
.rr-section-title { margin: 4px 0 0; font-size: 15px; font-weight: 650; display: flex; align-items: center; gap: 8px; }
.rr-count-pill { font-size: 12px; font-weight: 400; color: var(--rr-muted-fg); }
.rr-error-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.rr-error-list li { border: 1px solid var(--rr-border); border-radius: 8px; padding: 8px 10px; display: flex; flex-wrap: wrap; gap: 4px 10px; overflow-wrap: anywhere; }
.rr-error-list code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; color: var(--rr-high); }
.rr-kv { border: 1px solid var(--rr-border); border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
.rr-kv > div { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: baseline; }
.rr-kv code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; overflow-wrap: anywhere; }
.rr-muted { color: var(--rr-muted-fg); font-size: 13px; margin: 0; }
.rr-empty { border: 1px dashed var(--rr-border); border-radius: 10px; padding: 18px 16px; display: flex; flex-direction: column; gap: 8px; background: var(--rr-muted); }
.rr-empty-title { font-size: 16px; font-weight: 650; }
.rr-empty p { margin: 0; overflow-wrap: anywhere; }
.rr-details { border: 1px solid var(--rr-border); border-radius: 8px; padding: 8px 12px; font-size: 13px; }
.rr-details summary { cursor: pointer; font-weight: 600; }
.rr-details-body { display: flex; flex-direction: column; gap: 4px; padding-top: 8px; }
.rr-file-list { margin: 0 0 6px; padding-left: 18px; display: flex; flex-direction: column; gap: 2px; }
.rr-file-list code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; overflow-wrap: anywhere; }
.rr-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.rr-chip { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; padding: 1px 6px; border-radius: 5px; background: var(--rr-muted); border: 1px solid var(--rr-border); }
.rr-excerpt { max-height: 320px; overflow: auto; }
.rr-foot { font-size: 12px; color: var(--rr-muted-fg); padding-top: 4px; }
.rr-loading { display: flex; align-items: center; justify-content: center; min-height: 160px; padding: 24px; font-size: 14px; color: var(--rr-muted-fg); text-align: center; }
.rr-action { appearance: none; font: inherit; font-size: 13px; padding: 6px 14px; border-radius: 6px; border: 1px solid var(--rr-primary); background: var(--rr-primary); color: var(--rr-bg); cursor: pointer; align-self: flex-start; }
.rr-action:hover { opacity: 0.9; }
@media (max-width: 520px) {
  .rr-inner { padding: 12px 10px 20px; }
  .rr-title-row h1 { font-size: 18px; }
  .rr-stats { grid-template-columns: repeat(auto-fit, minmax(92px, 1fr)); }
  .rr-stat-value { font-size: 19px; }
  .rr-confidence { margin-left: 0; }
}
`;
  document.head.append(style);
  context.subscriptions.add(() => style.remove());
}

type ContentState =
  | { phase: "loading"; fileName: string }
  | { phase: "ready"; fileName: string; vm: ViewModel }
  | { phase: "read-error"; fileName: string; reason: string; message: string; retryable: boolean };

function activate(context: WidgetContext) {
  installStyle(context);
  const root = document.createElement("div");
  root.id = "repro-report-root";
  document.body.replaceChildren(root);
  context.subscriptions.add(() => root.remove());

  let gridFilter: SeverityFilter = "all";
  let themeMode: "light" | "dark" = "light";
  let current: ContentState | null = null;
  let loadController: AbortController | null = null;
  let lastKey = "";

  const applyTheme = () => {
    const tokens = context.theme.tokens;
    document.body.style.background = tokens.background;
    document.body.style.color = tokens.foreground;
    root.style.setProperty("--rr-bg", tokens.background);
    root.style.setProperty("--rr-fg", tokens.foreground);
    root.style.setProperty("--rr-muted", tokens.muted);
    root.style.setProperty("--rr-muted-fg", tokens.mutedForeground);
    root.style.setProperty("--rr-border", tokens.border);
    root.style.setProperty("--rr-primary", tokens.primary);
    root.style.setProperty("--rr-danger", tokens.danger);
  };

  const shell = (inner: string) => `<div class="rr rr-${themeMode}">${inner}</div>`;

  const paint = () => {
    if (!current) {
      root.innerHTML = shell(`<div class="rr-loading">等待 Host 提供文件引用…</div>`);
      return;
    }
    if (current.phase === "loading") {
      root.innerHTML = shell(
        `<div class="rr-loading">正在读取 ${escapeHtml(current.fileName || "报告文件")} …</div>`,
      );
      return;
    }
    if (current.phase === "read-error") {
      const denied = current.reason === "permission-denied";
      const hint = denied
        ? "没有获得读取该文件的授权（files.read）。请在 Host 的授权提示中允许读取后重试。"
        : "无法从 Host 读取当前文件内容。";
      root.innerHTML = shell(`<div class="rr-inner">
<header class="rr-head"><div class="rr-title-row"><h1>无法读取报告文件</h1>${current.fileName ? `<span class="rr-file">${escapeHtml(current.fileName)}</span>` : ""}</div></header>
<section class="rr-empty"><p>${escapeHtml(hint)}</p><p class="rr-muted">错误原因：${escapeHtml(current.reason)}${current.message ? ` · ${escapeHtml(current.message)}` : ""}</p><button type="button" class="rr-action" data-action="retry">重试读取</button></section>
<footer class="rr-foot">repro-report-preview</footer>
</div>`);
      return;
    }
    root.innerHTML = renderReportHtml(current.vm, { filter: gridFilter, mode: themeMode });
  };

  root.addEventListener("click", (event) => {
    const target = event.target as Element | null;
    if (!target || typeof target.closest !== "function") return;
    const filterButton = target.closest("[data-filter]") as HTMLElement | null;
    if (filterButton) {
      const value = filterButton.getAttribute("data-filter");
      gridFilter = value === "high" || value === "medium" || value === "low" ? value : "all";
      paint();
      return;
    }
    const actionButton = target.closest("[data-action]") as HTMLElement | null;
    if (actionButton && actionButton.getAttribute("data-action") === "retry") {
      lastKey = "";
      void loadLastFile?.();
    }
  });

  let loadLastFile: (() => Promise<void>) | null = null;

  const loadFile = async (requestId: string, file: FileReference, key: string) => {
    loadController?.abort();
    const controller = new AbortController();
    loadController = controller;
    lastKey = key;
    current = { phase: "loading", fileName: file.name ?? "" };
    paint();
    const read = (input: { offset: number; length: number; encoding: "base64"; expectedRevision?: string }) =>
      context.files.read({ ...input, file } as FileReadInput, { signal: controller.signal });
    const result = await collectFileText(read, { signal: controller.signal });
    if (controller.signal.aborted || requestId !== currentRequestId) return;
    if (!result.ok) {
      current = {
        phase: "read-error",
        fileName: file.name ?? "",
        reason: result.reason,
        message: result.message,
        retryable: result.retryable,
      };
      paint();
      return;
    }
    const vm = parseReportText(result.text, file.name ?? "");
    if (result.truncated && vm.kind === "report") {
      vm.warnings.push(result.notice);
    }
    current = { phase: "ready", fileName: file.name ?? "", vm };
    paint();
  };

  let currentRequestId = "";
  let lastFile: { requestId: string; file: FileReference; key: string } | null = null;

  loadLastFile = async () => {
    if (!lastFile) return;
    await loadFile(lastFile.requestId, lastFile.file, lastFile.key);
  };

  context.render((request) => {
    themeMode = request.context.theme.mode === "dark" ? "dark" : "light";
    applyTheme();
    currentRequestId = request.requestId;
    const content = request.content;
    if (!content || content.contribution !== "file-preview" || !content.file) {
      current = {
        phase: "ready",
        fileName: "",
        vm: {
          kind: "error",
          fileName: "",
          title: "缺少文件引用",
          detail: "当前渲染请求不是 file-preview 或缺少 content.file，无法定位要预览的 JSON 文件。",
          excerpt: "",
        },
      };
      paint();
      return;
    }
    const file = content.file;
    const key = [request.requestId, request.revision, file.id, file.revision ?? "", file.name ?? ""].join("|");
    lastFile = { requestId: request.requestId, file, key };
    if (key === lastKey) {
      paint();
      return;
    }
    void loadFile(request.requestId, file, key);
  });

  context.subscriptions.add(() => {
    loadController?.abort();
  });
}

export { activate };
