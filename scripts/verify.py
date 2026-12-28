"""One command for "is this change done?" (engineering loop, definition of done). Runs the checks this repository
actually uses and prints one line per step, in order, plus a summary; exit 1 when any required step fails.

  python scripts/verify.py           secret scan, JS syntax, unit tests, the app's own smoke check (npm run verify)
  python scripts/verify.py --full    + the Android companion app in an emulator
  python scripts/verify.py --json R  also write the results to R

A step whose tool is missing is SKIPPED and said so, never reported as a pass."""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VENV = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
PY = str(VENV) if VENV.is_file() else sys.executable
LIMIT = 600  # seconds for one step; the self-check, the longest, needs up to 4 minutes
UNIT_LIMIT = 300  # the unit tests take about a minute; longer means that a test file left something open
TOGETHER = 3  # the first steps run at the same time; the self-check is sensitive to timing, so it gets the PC to itself


def steps(full: bool) -> list[tuple[str, list[str] | None, str]]:
    """(name, command or None when skipped, why skipped)."""
    node, npm = shutil.which("node"), shutil.which("npm")
    electron = (ROOT / "node_modules" / "electron" / "dist").is_dir()
    # Compiled in one process with the CommonJS wrapper node uses, instead of one node per file (6 s -> 0.2 s).
    check = ("const fs=require('fs'),vm=require('vm');let bad=0;for(const f of ['main.js','preload.js',...['src','src/core','src/remote','src/route','src/bridge','build','scripts','test']"
             ".flatMap(d=>fs.readdirSync(d).filter(x=>x.endsWith('.js')).map(x=>d+'/'+x))])try{vm.compileFunction(fs.readFileSync(f,'utf8').replace(/^#!.*/,''),"
             "['exports','require','module','__filename','__dirname'],{filename:f})}catch(e){bad=1;console.error(e.stack.split('\\n')[0]+': '+e.message)}process.exit(bad)")
    out = [
        ("secret scan", [PY, "scripts/secret_scan.py"], ""),
        ("JS syntax", [node, "-e", check] if node else None, "node not installed"),
        # No --test-force-exit: it would hide what goes wrong, or stays open, after a file's last test. TAP gives the
        # reason of a failure at once; the default report only at the end, which a step that is stopped never reaches.
        ("unit tests", [node, "--test", "--test-timeout=60000", "--test-reporter=tap", "test/*.test.js"] if node else None, "node not installed"),
        ("app smoke (reader, clips, sound engine, remote)", [npm, "run", "smoke"] if npm and electron else None, "run npm install first"),
    ]
    if full:
        adb = Path(os.environ.get("LOCALAPPDATA", "")) / "ScriptyToolchain/sdk/platform-tools/adb.exe"  # the one the test itself uses
        out.append(("android e2e", [node, "test/android.e2e.js"] if node and adb.is_file() else None,
                    "no Android toolchain (npm run android, then npm run emulator)"))
    return out


def nothing_ran(text: str) -> str:
    """Why a node --test run that exited 0 tested nothing ('' when it did): 'tests 0', or every test skipped."""
    if re.search(r"^\W*tests 0\s*$", text, re.M):
        return "ran 0 tests"
    total, skip = re.findall(r"^\W*tests (\d+)\s*$", text, re.M), re.findall(r"^\W*skipped (\d+)\s*$", text, re.M)
    if total and skip and int(skip[-1]) >= int(total[-1]):
        return f"all {total[-1]} tests skipped"
    return ""


def failures(text: str) -> list[str]:
    """The failing tests in the TAP of node --test, each with where it is and its reason, and what went wrong after a test."""
    out = []
    for pad, name, info in re.findall(r"^( *)not ok \d+ - ([^\n]*)\n\1  ---\n(.*?)^\1  \.\.\.$", text, re.M | re.S):
        if "failureType: 'subtestsFailed'" in info:  # only says that a test inside it failed
            continue
        where = re.search(r"^ *location: '(.*)'$", info, re.M)
        out.append(f"FAILED {name}" + (f"  ({Path(where[1].replace(chr(92) * 2, '/')).name})" if where else ""))
        why = re.search(rf"^{pad}  error: (?:\|-\n((?:{pad}    .*\n| *\n)+)|(.*)\n)", info, re.M)
        lines = [l for l in (why[1] or why[2] or "").splitlines() if l.strip()] if why else []
        out += ["  " + l for l in lines[:15]]
    return out + re.findall(r"^ *# (.* asynchronous activity after the test ended\..*)$", text, re.M)


def execute(cmd: list[str], env: dict, limit: float) -> tuple[bool, str]:
    """(exited 0 in time, everything it printed)."""
    p = subprocess.Popen(cmd, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8",
                         errors="replace", env=os.environ | env)
    try:
        out, err = p.communicate(timeout=limit)
        return p.returncode == 0, out + "\n" + err
    except subprocess.TimeoutExpired:
        # npm is a chain of programs: ending only the first leaves Electron running, holding the output open.
        if os.name == "nt":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True)
        p.kill()
        try:
            out, err = p.communicate(timeout=10)
        except subprocess.TimeoutExpired:  # something that outlived its parent still holds the output
            out = err = ""
        return False, f"{out}\n{err}\nstopped: not finished after the time limit of {limit} s"


def one(step: tuple, temp: str) -> tuple[dict, str]:
    """(the result of a step, what to print about it)."""
    name, cmd, why = step
    if cmd is None:
        return {"step": name, "status": "SKIPPED", "seconds": 0, "detail": why}, f"SKIPPED  {name}: {why}"
    t = time.time()
    if name == "android e2e":  # keeps the real temp folder, where it leaves a picture of a failure; may boot a phone for 15 minutes
        ok, text = execute(cmd, {}, 3 * LIMIT)
    else:
        ok, text = execute(cmd, dict.fromkeys(("TEMP", "TMP", "TMPDIR"), temp), min(LIMIT, UNIT_LIMIT) if name == "unit tests" else LIMIT)
    seconds = round(time.time() - t, 1)
    if ok and (why := nothing_ran(text)):  # exit 0 but nothing tested: never a pass
        return {"step": name, "status": "SKIPPED", "seconds": seconds, "detail": why}, f"SKIPPED  {name}: {why}"
    lines = [l for l in text.strip().splitlines() if l.strip()]
    tail = [l for l in lines[:-6] if l.startswith("SMOKE ")] + ([] if ok else failures(text)) + lines[-6:]  # the self-check says what is wrong in that line
    status = "PASS" if ok else "FAIL"
    return ({"step": name, "status": status, "seconds": seconds, "detail": " | ".join(tail[-2:] if ok else tail)},
            f"{status}     {name} ({seconds} s)" + ("" if ok else "\n    " + "\n    ".join(tail)))


def run(full: bool = False) -> list[dict]:
    results, todo = [], steps(full)
    # The self-check's profile (9 MB) and what tests leave behind go with this folder. A program that is still closing
    # can hold a file a moment longer: what cannot be removed stays, and is no failure.
    with tempfile.TemporaryDirectory(prefix="scripty-verify-", ignore_cleanup_errors=True) as temp, ThreadPoolExecutor() as pool:
        for group in (todo[:TOGETHER], *([s] for s in todo[TOGETHER:])):
            for result, line in pool.map(one, group, [temp] * len(group)):  # in the order of the list, whichever ends first
                results.append(result)
                print(line, flush=True)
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
