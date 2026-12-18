#!/usr/bin/env python3
"""重建 Widget 样例与 preview/fixtures.json。

只读调用同级的 experiment-repro-audit/scripts/leakage_scan.py 与 tests/fixtures，
把扫描输出写到本工程 samples/ 与 preview/fixtures.json（不写回源项目）。
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT.parent / "experiment-repro-audit"
SCANNER = SRC / "scripts" / "leakage_scan.py"
SAMPLES_DIR = ROOT / "samples"
PREVIEW_DIR = ROOT / "preview"

THEME_TOKENS = {
    "background": "#ffffff",
    "foreground": "#1f2328",
    "muted": "#f3f4f6",
    "mutedForeground": "#6b7280",
    "border": "#d0d7de",
    "primary": "#0969da",
    "danger": "#cf222e",
}


def sample_request(request_id: str, file_id: str, file_name: str) -> dict:
    return {
        "schemaVersion": 1,
        "requestId": request_id,
        "instanceId": "repro-report-preview",
        "revision": 1,
        "contribution": "file-preview",
        "state": "complete",
        "content": {
            "contribution": "file-preview",
            "file": {
                "id": file_id,
                "kind": "file",
                "name": file_name,
                "extension": "json",
            },
            "preview": {"format": "text"},
        },
        "context": {
            "locale": "zh-CN",
            "theme": {"mode": "light", "tokens": THEME_TOKENS},
            "viewport": {"width": 640, "height": 480},
            "capabilities": [],
            "correlationId": request_id,
        },
    }


def run_scan(target: str, out_dir: Path, csv_pair: bool) -> str:
    out_dir.mkdir(parents=True, exist_ok=True)
    cmd = [
        sys.executable,
        str(SCANNER),
        "--target",
        target,
        "--out-dir",
        str(out_dir),
        "--format",
        "md",
    ]
    if csv_pair:
        cmd += [
            "--train-csv",
            f"{target}/train.csv",
            "--test-csv",
            f"{target}/test.csv",
        ]
    proc = subprocess.run(cmd, cwd=SRC, capture_output=True, text=True, encoding="utf-8")
    if proc.returncode != 0:
        raise SystemExit(f"leakage_scan failed ({proc.returncode}): {proc.stderr}")
    return (out_dir / "leakage_scan.json").read_text(encoding="utf-8")


def main() -> int:
    gen = ROOT / "_scratch" / "gen"
    report_leaky = run_scan("tests/fixtures/leaky_project", gen / "leaky", csv_pair=True)
    report_clean = run_scan("tests/fixtures/clean_project", gen / "clean", csv_pair=False)

    malformed = (
        '{\n  "schema": "experiment-repro-audit/leakage-scan/v1",\n'
        '  "findings": [\n    { "rule": "<script>alert(1)</script>", '
        '"severity": "high", "file": "demo.py", "line": 3,\n'
        '      "reason": "截断的 JSON <img src=x onerror=alert(1)>"\n'
    )
    legacy = json.dumps(
        {
            "summary": {"high": 1, "medium": 0, "low": 0},
            "findings": [
                {
                    "rule": "custom_rule",
                    "severity": "high",
                    "file": "src/old.py",
                    "line": 12,
                    "reason": "旧版报告只包含必要字段，没有 schema 与扫描范围。",
                    "suggestion": "重新运行 leakage_scan.py 生成完整报告，以获取规则说明、证据与扫描范围。",
                }
            ],
        },
        ensure_ascii=False,
        indent=2,
    )
    other_json = json.dumps(
        {
            "name": "demo-project",
            "version": "1.2.3",
            "dependencies": {"numpy": "^1.26.0", "pandas": "^2.2.0"},
            "scripts": {"train": "python train.py"},
        },
        ensure_ascii=False,
        indent=2,
    )

    samples = [
        ("default", "泄漏问题报告样例", "sample-report", "leakage_scan.json", report_leaky),
        ("empty", "零问题报告样例", "sample-empty", "leakage_scan_clean.json", report_clean),
        ("legacy", "旧版/缺字段报告样例", "sample-legacy", "old_leakage_report.json", legacy),
        ("malformed", "畸形 JSON 降级样例", "sample-malformed", "broken_report.json", malformed),
        ("other-json", "非审查报告 JSON 样例", "sample-other", "package.json", other_json),
    ]

    SAMPLES_DIR.mkdir(parents=True, exist_ok=True)
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    fixtures_read: dict[str, dict[str, str]] = {}
    for sample_id, _, file_id, file_name, content in samples:
        request = sample_request(f"repro-report-preview-{sample_id}", file_id, file_name)
        (SAMPLES_DIR / f"{sample_id}.json").write_text(
            json.dumps(request, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        fixtures_read[file_id] = {"content": content, "encoding": "utf8"}
    fixtures = {"schemaVersion": 1, "files": {"read": fixtures_read}}
    (PREVIEW_DIR / "fixtures.json").write_text(
        json.dumps(fixtures, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"wrote {len(samples)} samples and preview/fixtures.json ({len(fixtures_read)} files)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
