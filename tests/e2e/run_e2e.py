#!/usr/bin/env python3
"""CLI runner for the UMBRAL NEXUS opaque-box Playwright E2E test suite.

Usage:
    PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright /opt/pyenv/shims/python3 tests/e2e/run_e2e.py --all
    PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright /opt/pyenv/shims/python3 tests/e2e/run_e2e.py --tier 1 --out-dir tests/e2e/out
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import List

# Allow running directly as `python3 tests/e2e/run_e2e.py` without installing package.
SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT_DEFAULT = SCRIPT_DIR.parent.parent
if str(SCRIPT_DIR.parent.parent) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR.parent.parent))

from tests.e2e.fixtures import E2EConfig, launch_chromium
from tests.e2e.helpers import TestRecord
from tests.e2e.server import StaticDistServer
from tests.e2e.tier1_features import run_tier1
from tests.e2e.tier2_boundaries import run_tier2
from tests.e2e.tier3_pairwise import run_tier3
from tests.e2e.tier4_scenarios import run_tier4


def parse_args(argv: List[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="UMBRAL NEXUS Playwright E2E Test Runner")
    parser.add_argument(
        "--tier",
        type=int,
        choices=[1, 2, 3, 4],
        action="append",
        help="Run specific tier(s) (repeatable). Defaults to all tiers if omitted.",
    )
    parser.add_argument(
        "--all",
        action="store_true",
        help="Run all 4 tiers (default when --tier is not provided).",
    )
    parser.add_argument(
        "--project-root",
        type=Path,
        default=PROJECT_ROOT_DEFAULT,
        help="Path to umbral-nexus project root.",
    )
    parser.add_argument(
        "--dist-dir",
        type=Path,
        default=None,
        help="Path to built Vite dist/ directory (defaults to <project-root>/dist).",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=None,
        help="Directory for screenshots and e2e_report.json (defaults to <project-root>/tests/e2e/results).",
    )
    parser.add_argument(
        "--headed",
        action="store_true",
        help="Run Chromium headed instead of headless.",
    )
    parser.add_argument(
        "--timeout-scale",
        type=float,
        default=1.0,
        help="Multiplier for Playwright timeouts (e.g. 1.5 on slow hosts).",
    )
    return parser.parse_args(argv)


def _print_record(rec: TestRecord) -> None:
    tag = {"PASS": "[PASS]", "FAIL": "[FAIL]", "SKIP": "[SKIP]"}.get(rec.status, f"[{rec.status}]")
    msg = f" — {rec.message}" if rec.message else ""
    print(f"  {tag} T{rec.tier} {rec.name} ({rec.feature}, {rec.duration_sec:.2f}s){msg}", flush=True)


def main(argv: List[str] | None = None) -> int:
    args = parse_args(argv)
    os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", "/opt/ms-playwright")

    project_root = args.project_root.resolve()
    dist_dir = (args.dist_dir or (project_root / "dist")).resolve()
    out_dir = (args.out_dir or (project_root / "tests" / "e2e" / "results")).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    selected_tiers = sorted(set(args.tier)) if (args.tier and not args.all) else [1, 2, 3, 4]
    config = E2EConfig(
        project_root=project_root,
        dist_dir=dist_dir,
        out_dir=out_dir,
        headless=not args.headed,
        timeout_scale=max(0.25, args.timeout_scale),
    )

    started_at = datetime.now(timezone.utc).isoformat()
    t0 = time.monotonic()
    records: List[TestRecord] = []

    print(f"UMBRAL NEXUS E2E Runner — Tiers: {selected_tiers}")
    print(f"  Project root: {project_root}")
    print(f"  Dist dir:     {dist_dir}")
    print(f"  Output dir:   {out_dir}")

    dist_exists = dist_dir.is_dir() and (dist_dir / "index.html").is_file()
    if not dist_exists:
        print(f"  [ERROR] Built dist/ not found at {dist_dir}/index.html")
        # Tier 1 still checks docs/ deliverables genuinely, while browser tests FAIL honestly.
        if 1 in selected_tiers:
            t1_static = run_tier1(None, config)
            for r in t1_static:
                _print_record(r)
                records.append(r)
        missing_rec = TestRecord(
            tier=min(selected_tiers),
            name="dist_build_present",
            feature="Build",
            status="FAIL",
            duration_sec=0.0,
            message=f"Missing {dist_dir / 'index.html'} — run `npm run build` before E2E browser tiers",
        )
        _print_record(missing_rec)
        records.append(missing_rec)
    else:
        with StaticDistServer(dist_dir=dist_dir) as srv:
            config.base_url = srv.base_url
            print(f"  Static HTTP:  {srv.base_url} (loopback, application/wasm enabled)")
            with launch_chromium(headless=config.headless) as browser:
                tier_runners = {
                    1: run_tier1,
                    2: run_tier2,
                    3: run_tier3,
                    4: run_tier4,
                }
                for tier in selected_tiers:
                    print(f"\n--- Running Tier {tier} ---", flush=True)
                    tier_records = tier_runners[tier](browser, config)
                    for r in tier_records:
                        _print_record(r)
                        records.append(r)
            if srv.http_errors:
                print(f"  [NOTE] Static server recorded {len(srv.http_errors)} HTTP >= 400 responses: {srv.http_errors[:5]}")

    duration = round(time.monotonic() - t0, 3)
    passed = sum(1 for r in records if r.status == "PASS")
    failed = sum(1 for r in records if r.status == "FAIL")
    skipped = sum(1 for r in records if r.status == "SKIP")

    report = {
        "suite": "umbral-nexus-e2e",
        "started_at": started_at,
        "duration_sec": duration,
        "selected_tiers": selected_tiers,
        "summary": {
            "total": len(records),
            "passed": passed,
            "failed": failed,
            "skipped": skipped,
        },
        "environment": {
            "python": sys.version,
            "playwright_browsers_path": os.environ.get("PLAYWRIGHT_BROWSERS_PATH", ""),
            "dist_dir": str(dist_dir),
            "out_dir": str(out_dir),
        },
        "tests": [
            {
                "tier": r.tier,
                "name": r.name,
                "feature": r.feature,
                "status": r.status,
                "duration_sec": r.duration_sec,
                "message": r.message,
                "details": r.details,
            }
            for r in records
        ],
    }
    report_path = out_dir / "e2e_report.json"
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"\n=== E2E Summary: {passed} PASS, {failed} FAIL, {skipped} SKIP ({duration:.2f}s) ===")
    print(f"Report written to: {report_path}")
    return 0 if (failed == 0 and len(records) > 0) else 1


if __name__ == "__main__":
    raise SystemExit(main())
