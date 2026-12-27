#!/usr/bin/env python3
"""Zero-dependency Python statement coverage runner using Python 3.12 sys.monitoring.

Measures executable bytecode line coverage across ``app.py`` and ``core/`` while
running ``unittest discover -s tests``.

Usage:
    python scripts/run_coverage.py
    python scripts/run_coverage.py --min 75
    python scripts/run_coverage.py --show-missing
"""
from __future__ import annotations

import argparse
import os
import sys
import types
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _target_files() -> list[Path]:
    files = [ROOT / "app.py"]
    core_dir = ROOT / "core"
    for path in sorted(core_dir.rglob("*.py")):
        if "__pycache__" in path.parts:
            continue
        files.append(path)
    return files


def _executable_lines(path: Path) -> set[int]:
    """Return exact line numbers with emitted bytecode from Python's compiler."""
    source = path.read_text("utf-8")
    code = compile(source, str(path), "exec")
    lines: set[int] = set()

    def walk(co: types.CodeType) -> None:
        for _start, _end, lineno in co.co_lines():
            if lineno is not None and lineno > 0:
                lines.add(lineno)
        for const in co.co_consts:
            if isinstance(const, types.CodeType):
                walk(const)

    walk(code)
    return lines


def _format_ranges(lines: list[int]) -> str:
    if not lines:
        return ""
    ranges: list[str] = []
    start = prev = lines[0]
    for ln in lines[1:]:
        if ln == prev + 1:
            prev = ln
        else:
            ranges.append(f"{start}" if start == prev else f"{start}-{prev}")
            start = prev = ln
    ranges.append(f"{start}" if start == prev else f"{start}-{prev}")
    return ", ".join(ranges)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--min",
        type=float,
        default=0.0,
        help="Minimum total line coverage percentage required to exit 0.",
    )
    parser.add_argument(
        "--show-missing",
        action="store_true",
        help="Display uncovered line ranges for each module.",
    )
    parser.add_argument(
        "-v",
        "--verbose",
        action="store_true",
        help="Verbose unittest output.",
    )
    args = parser.parse_args(argv)

    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))

    targets = _target_files()
    norm_to_path: dict[str, Path] = {
        os.path.normcase(str(p.resolve())): p for p in targets
    }
    executed: dict[str, set[int]] = {k: set() for k in norm_to_path}

    tool_id = sys.monitoring.COVERAGE_ID
    sys.monitoring.use_tool_id(tool_id, "xboard-coverage")

    def on_line(code: types.CodeType, line_number: int):
        key = os.path.normcase(code.co_filename)
        bucket = executed.get(key)
        if bucket is not None:
            bucket.add(line_number)
        return sys.monitoring.DISABLE

    sys.monitoring.register_callback(tool_id, sys.monitoring.events.LINE, on_line)
    sys.monitoring.set_events(tool_id, sys.monitoring.events.LINE)

    try:
        suite = unittest.defaultTestLoader.discover(str(ROOT / "tests"))
        runner = unittest.TextTestRunner(verbosity=2 if args.verbose else 1)
        result = runner.run(suite)
    finally:
        sys.monitoring.set_events(tool_id, 0)
        sys.monitoring.register_callback(tool_id, sys.monitoring.events.LINE, None)
        sys.monitoring.free_tool_id(tool_id)

    total_stmts = 0
    total_hit = 0

    print("\nCoverage Report (Python backend)")
    print("-" * 72)
    print(f"{'Module':<38} {'Stmts':>6} {'Miss':>6} {'Cover':>8}")
    print("-" * 72)

    for path in targets:
        key = os.path.normcase(str(path.resolve()))
        exec_lines = _executable_lines(path)
        hit_lines = executed[key] & exec_lines
        stmts = len(exec_lines)
        hit = len(hit_lines)
        miss = stmts - hit
        pct = 100.0 if stmts == 0 else (hit / stmts) * 100.0
        total_stmts += stmts
        total_hit += hit
        rel = path.relative_to(ROOT).as_posix()
        row = f"{rel:<38} {stmts:>6} {miss:>6} {pct:>7.1f}%"
        if args.show_missing and miss:
            missing_list = sorted(exec_lines - hit_lines)
            row += f"  [{_format_ranges(missing_list)}]"
        print(row)

    total_miss = total_stmts - total_hit
    total_pct = 100.0 if total_stmts == 0 else (total_hit / total_stmts) * 100.0
    print("-" * 72)
    print(f"{'TOTAL':<38} {total_stmts:>6} {total_miss:>6} {total_pct:>7.1f}%")

    if not result.wasSuccessful():
        return 1
    if total_pct < args.min:
        print(
            f"\nCoverage {total_pct:.1f}% is below required minimum {args.min:.1f}%",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
