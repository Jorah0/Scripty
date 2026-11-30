"""One command for "is this change done?" (engineering loop, definition of done). Runs the checks this repository
actually uses, in order, and prints one line per step plus a summary; exit 1 when any required step fails.

  python scripts/verify.py           secret scan, JS syntax, unit tests, the app's own smoke check (npm run verify)
  python scripts/verify.py --full    + the Android companion app in an emulator
  python scripts/verify.py --json R  also write the results to R

A step whose tool is missing is SKIPPED and said so, never reported as a pass."""
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VENV = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
PY = str(VENV) if VENV.is_file() else sys.executable


def steps(full: bool) -> list[tuple[str, list[str] | None, dict, str]]:
    """(name, command or None when skipped, extra env, why skipped)."""
    node, npm = shutil.which("node"), shutil.which("npm")
    electron = (ROOT / "node_modules" / "electron" / "dist").is_dir()
    check = ("const fs=require('fs'),cp=require('child_process');for(const f of ['main.js','preload.js',...['src','src/core','src/remote','src/route','src/bridge','build','test']"
             ".flatMap(d=>fs.readdirSync(d).filter(x=>x.endsWith('.js')).map(x=>d+'/'+x))])cp.execFileSync(process.execPath,['--check',f])")
    out = [
        ("secret scan", [PY, "scripts/secret_scan.py"], {}, ""),
        ("JS syntax", [node, "-e", check] if node else None, {}, "node not installed"),
        ("unit tests", [node, "--test", "--test-timeout=60000", "test/*.test.js"] if node else None, {}, "node not installed"),
        ("app smoke (reader, clips, sound engine, remote)", [npm, "run", "smoke"] if npm and electron else None, {}, "run npm install first"),
    ]
    if full:
        sdk = Path(os.environ.get("USERPROFILE", Path.home())) / "Android"
        out.append(("android e2e", [node, "test/android.e2e.js"] if node and sdk.is_dir() else None, {}, "no Android toolchain (npm run emulator)"))
    return out


def nothing_ran(text: str) -> str:
    """Why a run that exited 0 tested nothing ('' when it did): unittest 'Ran 0 tests' or every test skipped (a missing
    browser makes the browser suite skip itself), node --test 'tests 0'."""
    import re

    ran = re.findall(r"^Ran (\d+) tests?", text, re.M)
    skipped = re.findall(r"OK \(skipped=(\d+)\)", text)
    if ran and int(ran[-1]) == 0:
        return "ran 0 tests"
    if ran and skipped and int(skipped[-1]) >= int(ran[-1]):
        return f"all {ran[-1]} tests skipped (a tool or browser is missing)"
    if re.search(r"^\W*tests 0\s*$", text, re.M):
        return "ran 0 tests"
    total, skip = re.findall(r"^\W*tests (\d+)\s*$", text, re.M), re.findall(r"^\W*skipped (\d+)\s*$", text, re.M)
    if total and skip and int(skip[-1]) >= int(total[-1]):
        return f"all {total[-1]} tests skipped"
    return ""


def run(full: bool = False) -> list[dict]:
    results = []
    for name, cmd, env, why in steps(full):
        if cmd is None:
            results.append({"step": name, "status": "SKIPPED", "seconds": 0, "detail": why})
            print(f"SKIPPED  {name}: {why}", flush=True)
            continue
        t = time.time()
        p = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace",
                           env=os.environ | env)
        lines = [l for l in (p.stdout + "\n" + p.stderr).strip().splitlines() if l.strip()]
        tail = [l for l in lines[:-6] if l.startswith("SMOKE ")] + lines[-6:]  # the self-check says what is wrong in that line
        ok = p.returncode == 0
        if ok and (why := nothing_ran(p.stdout + "\n" + p.stderr)):  # exit 0 but nothing tested: never a pass
            results.append({"step": name, "status": "SKIPPED", "seconds": round(time.time() - t, 1), "detail": why})
            print(f"SKIPPED  {name}: {why}", flush=True)
            continue
        results.append({"step": name, "status": "PASS" if ok else "FAIL", "seconds": round(time.time() - t, 1),
                        "detail": " | ".join(tail[-2:] if ok else tail)})
        print(f"{'PASS' if ok else 'FAIL'}     {name} ({results[-1]['seconds']} s)" + ("" if ok else "\n    " + "\n    ".join(tail)),
              flush=True)
    return results


def _git(*args) -> bytes:
    p = subprocess.run(["git", *args], cwd=ROOT, capture_output=True)
    return p.stdout if p.returncode == 0 else b""


def fingerprint() -> str:
    """Hash of the tree beyond HEAD (tracked changes + untracked, not-ignored files). The Stop hook
    ~/.claude/hooks/engineering-loop-gate.py computes the same value and lets Claude finish only when it matches the
    last passing run's: keep the two identical."""
    import hashlib

    h = hashlib.sha256(_git("diff", "HEAD", "--binary", "--no-ext-diff", "--no-color"))
    for rel in sorted(p for p in _git("ls-files", "-o", "--exclude-standard", "-z").decode("utf-8", "replace").split("\0") if p):
        h.update(rel.encode() + b"\0")
        try:
            h.update((ROOT / rel).read_bytes())
        except OSError:
            pass
    return h.hexdigest()


def record(fp: str, results: list[dict]) -> str:
    """Write .verify/last.json for the gate: passed only when every step passed (a SKIPPED step is not a pass) on a
    tree the run did not change under it."""
    failed = any(r["status"] != "PASS" for r in results)
    moved = fingerprint() != fp
    (ROOT / ".verify").mkdir(exist_ok=True)
    (ROOT / ".verify" / "last.json").write_text(json.dumps({
        "fingerprint": fp, "passed": not failed and not moved, "tree_changed_during_run": moved,
        "skipped": [r["step"] for r in results if r["status"] == "SKIPPED"], "at": time.strftime("%Y-%m-%dT%H:%M:%S")}),
        encoding="utf-8")
    return "the tree changed while verify ran: run it again" if moved else ""


def main(argv: list[str]) -> int:
    try:
        sys.stdout.reconfigure(errors="replace")  # a Windows console cannot print every character a tool writes
    except (AttributeError, ValueError):
        pass
    fp = fingerprint()
    results = run("--full" in argv)
    if note := record(fp, results):
        print(f"\nverify: {note}")
    if "--json" in argv:
        Path(argv[argv.index("--json") + 1]).write_text(json.dumps(results, indent=1), encoding="utf-8")
    failed = [r["step"] for r in results if r["status"] == "FAIL"]
    skipped = [r["step"] for r in results if r["status"] == "SKIPPED"]
    print(f"\nverify: {len(results) - len(failed) - len(skipped)} passed, {len(failed)} failed, {len(skipped)} skipped"
          + (f" (failed: {', '.join(failed)})" if failed else ""))
    return 1 if failed else 2 if skipped else 0  # a skipped step is not a pass, for a script reading the exit code too


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
