#!/usr/bin/env python3
"""把 rule-template.md 的占位符替换为 answers JSON 的值并输出规则正文。

用法:
  python render.py --values answers.json [--template references/rule-template.md]
  python render.py --list
answers.json 形如 {"TARGET_SCENE": "...", ...}，12 个占位符必须全部为非空字符串。
"""
import argparse
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_TEMPLATE = HERE.parent / "references" / "rule-template.md"
PLACEHOLDERS = [
    "TARGET_SCENE", "TECH_STACK", "TECH_STACK_ITEMS", "TECH_STACK_PENDING_LABEL",
    "REVIEW_TYPES", "REVIEW_TARGET_FIELDS", "RELATED_CONTEXT_FIELDS", "HARD_CONSTRAINTS",
    "REVIEW_DIMENSIONS", "LOCATION_FORMAT", "PRESERVE_IDENTIFIERS", "FORBIDDEN_FABRICATION_ITEMS",
]
PAT = re.compile(r"\{\{([A-Z0-9_]+)\}\}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--values", help="answers JSON 文件路径")
    ap.add_argument("--template", default=str(DEFAULT_TEMPLATE))
    ap.add_argument("--list", action="store_true", help="只列出占位符")
    args = ap.parse_args()

    if args.list:
        for name in PLACEHOLDERS:
            print(name)
        return 0

    if not args.values:
        print("missing --values answers.json", file=sys.stderr)
        return 2

    tpl = Path(args.template).read_text(encoding="utf-8")
    found = set(PAT.findall(tpl))
    if found != set(PLACEHOLDERS):
        print(f"template placeholders mismatch: {sorted(found ^ set(PLACEHOLDERS))}", file=sys.stderr)
        return 1

    data = json.loads(Path(args.values).read_text(encoding="utf-8"))
    missing = [k for k in PLACEHOLDERS if not isinstance(data.get(k), str) or not data[k].strip()]
    if missing:
        print("missing required placeholders: " + ", ".join(missing), file=sys.stderr)
        return 3

    def repl(m):
        return data[m.group(1)].strip()

    out = PAT.sub(repl, tpl)
    if "{{" in out or "}}" in out:
        print("unresolved placeholder remains", file=sys.stderr)
        return 4
    sys.stdout.reconfigure(encoding="utf-8")
    print(out, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
