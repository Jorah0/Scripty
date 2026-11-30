# Using AI plans instead of API calls: design

Status: approved by the owner on 2026-11-30 ("do the full list under 4", which was this design and the MIT LICENSE file). Two independent parts, built in
this order: A, then B.

## Intent

The owner pays for AI plans (Claude Max, ChatGPT) and wants Scripty to use those allowances instead of paid API calls, as "a completely separate
method of use". The existing API path stays as it is.

## Goals

- A: an AI app on the same PC (Claude desktop, Claude Code, ChatGPT desktop / Codex) can read the brief and scripts, and send drafts that the user
  applies with one click.
- B: "Continue with ChatGPT" in Scripty, so Generate, rewrite, tools, brainstorm and sound design can run on the ChatGPT plan.
- Neither silently falls back to an API key. The user always sees which one is in use.

## Non-goals and anti-goals

- No running of `claude` or `codex` by Scripty, and no reading of any other program's sign-in. Anthropic's rules do not permit products to route
  requests through plan credentials; Google's forbid it for Gemini CLI.
- No Claude or Google sign-in inside Scripty. No Gemini in this work.
- An AI app never gets: API keys or tokens, settings, files, the sound library, other programs, deleting, or Scripty's own paid Generate.
- Losing user work, or a plan limit turning into an API bill, would make this a failure even if everything else works.

## Approaches

1. The AI app connects to Scripty (MCP). Both plans, no sign-in in Scripty; the user works in the AI app. **Chosen (A).**
2. Sign in with ChatGPT in Scripty, OpenAI's documented route for open-source apps. Generate works as today; ChatGPT only; a preview. **Chosen (B).**
3. Scripty runs the vendor's command-line program. Rejected for the reasons under anti-goals.

The owner chose 1 and 2 on 2026-11-29 ("Allow for a and b").

## Constraints

- Everything in CLAUDE.md, in particular: keys only to their vendor; no path or address from outside; `esc()` on outside text; a snapshot before every
  AI change; no paid call in tests. No new runtime dependency.
- The contract line "Send an API key to anything but its vendor's own URL" also covers B's tokens and A's connection secret.

## Part A: AI apps

**User's view.** A new page, "AI apps", off by default:

    AI apps                                                  [ off | ON ]
    Use your Claude or ChatGPT plan from its own app. No API key needed.

    Claude desktop     [Save extension...]  then double-click the file     [Disconnect]
    ChatGPT / Codex    [Copy setup]         paste into the app's MCP setup  [Disconnect]
    Claude Code        [Copy setup]                                         [Disconnect]

    Last draft: from Claude desktop, 2 minutes ago, for "Rainy library"

**How it connects.** `src/core/aiapps.js`, separate from Remote Link: an HTTP server in the main process on 127.0.0.1 only, one path `/mcp`, POST only
(GET and DELETE answer 405).
- A random 256-bit secret per app, so the caller is known and each can be disconnected alone, in `Authorization: Bearer`, compared in constant time.
  Scripty keeps only a hash. It is made when the setup is saved or copied, and making it again disconnects the old one.
- Claude desktop's end is our own bridge, so nothing reusable is sent: it asks who is there (`/hello`), Scripty proves it knows the key for this port, and each
  request is signed for its own body, once. The key is kept encrypted. ChatGPT / Codex and Claude Code can only send a fixed header: the port is random for each
  installation, a setup is made only while Scripty holds it, and if another program is found on it those setups end. What remains: a program of the same PC
  that takes the port while Scripty is closed and leaves before it opens could see that header.
- The secret is not an API key: it lets a program on this PC read scripts and send drafts, nothing that costs money. It has to be readable by the AI
  app, so it is in clear in the extension file, on the clipboard and in that app's settings, and the page says so. This is a deliberate, stated exception
  to the "never in clear" rule, which stays in force for API keys and for B's tokens.
- `Host` must be `127.0.0.1:<port>` or `localhost:<port>`; any `Origin` header is refused (403). Body at most 1 MB, 60 requests a minute, 10 s to
  receive a request, at most 4 at once.
- Port: a fixed default, changeable only if taken; stored in settings. The server runs only while Scripty is open and the switch is on.
- Claude desktop takes local programs, not local addresses, so "Save extension" writes `Scripty.mcpb`: a manifest plus one small bridge script that
  passes messages between the app and the address above, run by the app's own Node.
- Documented for ChatGPT desktop / Codex: HTTP servers with static headers in their shared config. Not yet tried on this PC; checked first when building.
- Both generations of MCP: the current one (2026-07-28, no session, `server/discover`) and the older `initialize` one (2025-11-25 and 2025-06-18).

**Tools the AI app sees.** Fixed list; unknown arguments are refused; every text is length-limited.

| Tool | Does |
|---|---|
| `list_scripts` | id, title, type and word count of every script |
| `read_script` | text of one script (open one by default), with a `version` |
| `get_brief` | the same writing instructions Scripty would send to an API for the open script: type, length, tone, cast, scene, lore, sound cue rules |
| `send_draft` | a finished text for one script, with a short title; appears in that script's AI Runs list |
| `new_script` | creates a script with a title, type and optional first draft, without opening it |

**Protecting the user's work.** An AI app never changes the editor, the open script, the view or the focus.
- A draft is added to AI Runs, marked with the app's name, with the same Compare, Append, Insert and Replace buttons as today (a snapshot first, Undo
  after). It is never applied automatically, whatever the settings say.
- Drafts have their own limit of 10 per script and never push out a run of the user's. The oldest unapplied draft goes first, and the app is told.
- The target script is named by the id the app read, so switching scripts in between cannot send a draft to the wrong one. For a script that is not
  open, main adds the draft to its file with the same safe save as today.
- Text from the AI app is script text only: never run, never HTML, never a path.
- Undo after an empty script is tied to the script it was made in (today it would blank whichever script is open). Opening another script stops when
  saving the current one failed (today it goes on and the changes are lost). Both are existing faults, fixed first with their own tests.

**Flow.** Request -> checks in main -> for the open script, main asks the window through one allow-listed channel with a request id and a 10 s limit ->
the window acts on its own state -> answer. A draft carries an id made by main, so one that was late or sent twice is stored once.

## Part B: ChatGPT plan

**User's view.** On the Providers page, a separate card "ChatGPT plan" above the API providers: [Continue with ChatGPT] -> the browser opens -> first time
only: "You're using your ChatGPT plan. Eligible AI requests in Scripty use it. [Got it] [Manage usage]". Then the account's email, [Sign out] and
[Manage usage] (https://chatgpt.com/settings/usage). It can be picked as a writer like any provider; where it is picked, "Using ChatGPT plan" is shown.
The API provider's name on screen becomes "ChatGPT API", so the two cannot be confused; nothing else about it changes.

**Sign-in** (`src/core/chatgpt.js`), exactly as documented: system browser, loopback listener on 127.0.0.1 with path `/auth/callback`, fresh `state`,
`nonce` and PKCE S256, first registration with `dynamic_agent_client` and the name "Scripty", a `urn:uuid:` host id created once, one account at a time.
- The listener exists only during a sign-in, 5 minutes at most, takes one callback and checks `state` before anything else.
- The ID token's RS256 signature, issuer, audience, expiry and nonce are verified with Node's crypto against OpenAI's published keys. Permission
  `chatgpt.tokens.use.direct` must be granted, otherwise: signed in, plan use off, with a button to allow it.
- Tokens are stored encrypted and only if OS encryption is available; they never reach the window, a log, a URL or an error message (the ID token goes
  into the authorization URL as a hint only to auth.openai.com; that URL is never logged). Redirects are not followed.
- Refresh near expiry, one at a time, replacement saved before use. Unusable refresh token: cleared, "sign in again". Network trouble: kept.
- Sign out revokes, then clears; if revoking failed, the user is told to disconnect in ChatGPT settings.
- Endpoints are constants: auth.openai.com and api.openai.com. Nothing in settings or the window can change them.

**Requests.** A provider `chatgpt` of kind `responses` in `src/core/providers.js`: POST https://api.openai.com/v1/responses with `store: false`,
`stream: true`, `instructions`, `input`. Reasoning effort is sent only if the model accepts it. Temperature, top-p, output limit, stop, seed and penalties
are not accepted on this route: Settings says so, and the user is told once per session, only about settings they changed from the default. Success only on
`response.completed`; `response.incomplete` with a length reason is shown as cut off; `response.failed` or a stream that just ends is an error, with the
text so far kept. Model list from `/v1/models` with the same token (`models[].slug`, shown when `visibility` is `list`).

**Limits and errors.** Plan limit (429 `subscription_sharing_usage_limit_exceeded`): stop, say so, [Manage usage]. Not eligible (403): say so, no retry
loop. Temporarily unavailable (503): say so, keep the sign-in. Never another provider, never an API key in its place. In a writers' room the other
writers the user picked still run, as today; the ChatGPT one shows the error.

Text from the ChatGPT plan and drafts from AI apps are excluded from the Model Lab: not a teacher, not learned automatically, not offered for Teach.
Vendors do not allow plan output to train other models. Text the user then edits by hand is theirs; it is not tracked further.

## Testing

- A: the real server driven over HTTP in unit tests (both MCP generations; every refusal above), the bridge script run as a child process, the extension
  file opened by an independent unzip, and the self-check doing read, draft, apply, undo, limits and a draft for a script that is not open in the real
  window. Then by hand with Claude Code against the running app: a call on the owner's plan, so ask first.
- B: the whole sign-in and generation against a fake OpenAI on this PC (good path, wrong state / nonce / signature / audience / issuer, expired token,
  declined permission, refresh race, revocation failure, each error code, truncated stream). The addresses can be replaced only by the test through the
  module's constructor. A real sign-in can only be done by the owner; until then it is reported as not checked.
- Each security rule is broken on purpose once, from a green baseline, to prove its test notices.

## Left to the builder

File layout inside the two modules, wording, port number, icon, exact limits where marked "at most".

## Sources

Read on 2026-11-29; read again before building, as B is a preview.
- B: https://developers.openai.com/siwc/llms-full.txt (sign-in, sessions, errors, models, limits, UI)
- A: https://modelcontextprotocol.io/specification/2026-07-28 and /2025-11-25 ; https://learn.chatgpt.com/docs/extend/mcp.md ;
  https://github.com/modelcontextprotocol/mcpb/blob/main/MANIFEST.md
- Rules: https://code.claude.com/docs/en/legal-and-compliance ; https://www.geminicli.com/docs/resources/tos-privacy

## Changed while building

- The sign-in's addresses are constants; OpenAI's discovery document is not read at run time. No `id_token_hint`: only the email goes along as a hint.
- Sign out clears here first and revokes after that, so nothing more is sent; when revoking failed the user is told to disconnect in ChatGPT's settings.
- A run that ends after its script was closed is written into the file as it is then, on its own: a stale copy is never saved over a newer one.
- The official ChatGPT logo is not shipped; the buttons use OpenAI's wording without it.
- Writers' rooms with a plan writer are not learned from at all, because the merged text holds plan text.

## For the owner to decide

- B is for open-source apps. `package.json` says MIT, but the public repository has no LICENSE file. Adding one (MIT, "Jorah") makes that true and lets
  anyone reuse the code. Without it, B is built and tested but stays hidden in the app.
- OpenAI's consent screen, terms and preview limits are theirs and can change.
