"""Secret scan (engineering loop, P2): no credential may sit in a tracked file. Scans every file git tracks (and,
with --staged, the staged diff before a commit) for the shapes real keys take. Stdlib only, so it runs in CI and in
scripts/verify.py with no install. Exit 1 with file:line for each hit; the value itself is never printed.

usage: python scripts/secret_scan.py [--staged] [paths...]"""
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# Not \b: it counts a letter of any language as part of the word, so a key next to one would be missed. No open-ended
# repeat before a keyword either: on one long line that takes hours.
PATTERNS = {
    "Anthropic key": r"sk-ant-[A-Za-z0-9_-]{20,}",
    "OpenAI key": r"(?<![A-Za-z0-9_])sk-(?!ant-|or-v1-)(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}",
    "OpenRouter key": r"sk-or-v1-[a-f0-9]{40,}",
    "Groq key": r"(?<![A-Za-z0-9_])gsk_[A-Za-z0-9]{40,}",
    "xAI key": r"(?<![A-Za-z0-9_])xai-[A-Za-z0-9]{40,}",
    "Hugging Face token": r"(?<![A-Za-z0-9_])hf_[A-Za-z0-9]{30,}",
    "AWS access key": r"(?<![A-Za-z0-9_])AKIA[0-9A-Z]{16}(?![A-Za-z0-9_])",
    "GitHub token": r"(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})",
    "Slack token": r"(?<![A-Za-z0-9_])xox[abprs]-[A-Za-z0-9-]{10,}",
    "Google API key": r"(?<![A-Za-z0-9_])AIza[0-9A-Za-z_-]{35}(?:(?<=-)|(?![A-Za-z0-9_]))",
    "Google OAuth client secret": r"(?<![A-Za-z0-9_])GOCSPX-[A-Za-z0-9_-]{20,}",
    "private key": r"-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED )?PRIVATE KEY-----",
    # NAME_PASSWORD="..." / password: '...' anywhere (a quoted literal of 8+ characters, not a __PLACEHOLDER__), and an
    # .env-style line SMTP_PASS=value (the name is the first thing on the line anyone can see: [^!-~] skips the rest). A variable, a call or an env lookup is no literal.
    "password assignment": r"(?i)(?:password|passwd|_pass|secret|api_key|apikey|token)"
                           r"[\"']?\s*[=:]\s*[\"'](?!__\w+__[\"'])[^\"'\s]{8,}[\"']",
    "env secret": r"^[^!-~]*(?:export\s+)?[A-Z0-9_]*(?:PASSWORD|PASSWD|_PASS|SECRET|_KEY|TOKEN)\s*=\s*(?![\"'$%<])[^\s()\[\]{}]{8,}\s*$",
    "app password": r"(?i)(?:app[_ ]?password|smtp_pass)(?:(?!app[_ ]?password|smtp_pass)\w)*\s*[=:]\s*[\"']?[a-z]{4} [a-z]{4} [a-z]{4} [a-z]{4}",
}
RX = {k: re.compile(v) for k, v in PATTERNS.items()}
# a test fixture holding a fake key on purpose: allowed only under test/ and only with this marker on the line
ALLOW = "secret-scan: fake"
ALLOW_UNDER = ("test/", "test\\")
SKIP_SUFFIX = (".png", ".jpg", ".ico", ".gz", ".zip", ".pdf", ".docx", ".apk", ".jar", ".woff2")


def scan_text(name: str, text: str) -> list[str]:
    hits = []
    fixture = name.replace("\\", "/").startswith("test/")
    for i, line in enumerate(text.splitlines(), 1):
        if ALLOW in line and fixture:
            continue
        for kind, rx in RX.items():
            if rx.search(line):
                hits.append(f"{name}:{i}: {kind}")
    return hits


def git(*args) -> bytes:
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, check=True).stdout  # git failing is an error, never "clean"


def scan_bytes(name: str, b: bytes) -> list[str]:
    # Every way the bytes could be read. A hit in any view counts, so none can hide one.
    texts = [b.decode("utf-8", "replace"), b.replace(b"\0", b"").decode("utf-8", "replace")]
    if b"\0" in b or b[:2] in (b"\xff\xfe", b"\xfe\xff"):
        texts += [b.decode("utf-16-le", "replace"), b.decode("utf-16-be", "replace")]
    return list(dict.fromkeys(h for t in texts for h in scan_text(name, t)))


def tracked() -> list[Path]:
    # tracked and new files alike (never ignored ones): a key is caught before `git add`, not after
    return [ROOT / os.fsdecode(p) for p in git("ls-files", "-co", "--exclude-standard", "-z").split(b"\0") if p]


def staged() -> list[tuple[str, bytes]]:
    """Every file about to be committed, as it is staged (not as it is on disk, and not through a diff that can hide it)."""
    names = [os.fsdecode(p) for p in git("diff", "--cached", "--name-only", "--no-renames", "--diff-filter=ACMRT", "-z").split(b"\0") if p]
    return [(n, git("show", ":" + n)) for n in names if Path(n).suffix.lower() not in SKIP_SUFFIX]


def main(argv: list[str]) -> int:
    hits = []
    if "--staged" in argv:
        for name, data in staged():
            hits += scan_bytes(name, data)
    else:
        files = [Path(a) for a in argv if not a.startswith("--")] or tracked()
        for f in files:
            if f.suffix.lower() in SKIP_SUFFIX or not f.is_file():
                continue
            try:
                data = f.read_bytes()
            except OSError as e:
                hits.append(f"{f.name}: could not be read ({type(e).__name__})")
                continue
            hits += scan_bytes(str(f.relative_to(ROOT)) if f.is_absolute() else str(f), data)
    for h in hits:
        print(h.encode("ascii", "backslashreplace").decode())  # any file name, on any console
    print(f"secret scan: {len(hits)} finding(s)" if hits else "secret scan: clean")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
