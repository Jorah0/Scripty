# 0011: An override answers for everything it replaces
Status: proposed
Date: 2026-12-01
Area: Windows build (build/sign.js, test/branding.test.js)

Observed failure: none shipped. Before the first commit a review found that a build with the usual `CSC_LINK` would have logged that certificate
and been signed with this PC's self-signed one, and that eight broken versions of the signing rules passed every test.
Root cause: electron-builder hands a certificate named its own way to a custom sign hook, uses nothing of it itself and counts any hook that returns
as signed. The hook ignored that input. Its tests covered only "no certificate".
Evidence: the real WindowsSignToolManager run with a recording hook; mutations of the hook on a green baseline.
Correction: the hook refuses every certificate option it does not use, and fails when signing is required and did not happen. The tests replace
PowerShell's certificate commands, so wrong signer, invalid, tampered, untimestamped, expired and foreign certificates are each tried, next to one accepted.
Lesson: a hook that replaces a tool's default takes over all of its inputs and its failure: use each input or refuse it, and test each refusal.
Promoted to: test (test/branding.test.js)
Approved by:
