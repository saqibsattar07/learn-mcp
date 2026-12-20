# Step 00 notes: Are You Ready? Readiness Check

Checked: 2026-12-21 (UTC) · Windows 11 · Windows CMD + OpenCode Desktop
Route: On my own
Hours: in class 2 · at home 0 · total 2

## Tool versions (fresh terminal environment)

Checked with the Machine and User PATH read from the Windows registry — the environment a newly opened CMD inherits. The long-running OpenCode shell still had its pre-upgrade PATH (see below).

| Tool | Result |
| --- | --- |
| `git` | `git version 2.43.0.windows.1` |
| `node` | `v26.15.1` (`E:\node.exe`) — meets 24.22.1+ |
| `npm` | `11.14.1` (`E:\npm.cmd`) |
| `npx` | `11.14.1` (`E:\npx.cmd`) |
| `curl.exe` | `curl 8.13.0 (Windows)` |
| Python | `Python 3.13.7` (needed by the bootcamp's Python skill scripts) |
| OpenCode | `1.18.32` (V1 config syntax: `permission`, not `permissions`) |
| `npx cf` | `cf v1.2.0` via `npx cf --version` (not installed globally on PATH) |

### Why the earlier report said Node was missing

The earlier report checked two stale things:

1. The environment inherited by this long-running OpenCode session, whose PATH still contains `C:\Program Files\nodejs\` (that folder no longer exists).
2. The old default install folder `C:\Program Files\nodejs`, instead of checking where Node.js 26.15.1 was actually installed.

Windows Installer events show Node.js 26.15.1 installed successfully on 2026-12-20 from `node-v26.15.1-x64.msi`. It is installed at `E:\`: `E:\node.exe`, `E:\npm.cmd`, `E:\npx.cmd`, `E:\nodevars.bat`. The current Machine PATH includes `E:\`, so a fresh CMD finds it. Confirmed with the registry PATH in a fresh child process:

```text
node --version  -> v26.15.1
npm --version   -> 11.14.1
npx --version   -> 11.14.1
where node      -> E:\node.exe
where npm       -> E:\npm, E:\npm.cmd (before the old AppData shims)
where cf        -> not found
```

This OpenCode session's shell still has the old PATH; close and reopen OpenCode Desktop so its commands also see `E:\`.

## Check results

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | **Failed (incomplete)** | Fork and clone confirmed: `origin` is `saqibsattar07/learn-mcp`, `upstream` is `panaversity/learn-mcp`, branch `main` tracks `origin/main`. The test also requires reviewing the diffs, committing `step-00: readiness check`, tagging `step-00-done`, and pushing in GitHub Desktop. Those actions were not performed because they need my own action in GitHub Desktop / explicit approval. |
| 2. The terminal | **Passed** | Environment-variable test passed in CMD (`set STOCKROOM_ENV=dev` → `echo %STOCKROOM_ENV%` shows `dev`; a new CMD window shows `%STOCKROOM_ENV%`). Git and `curl.exe` work. Fresh-terminal PATH finds Node `v26.15.1`, npm `11.14.1` and npx `11.14.1`. `npx cf --version` → `cf v1.2.0`. |
| 3. Reading TypeScript | **Passed** | Read `checkStock`; answered all three questions correctly in the evidence below. |
| 4. HTTP, JSON and APIs | **Passed** | `curl.exe -i https://api.github.com/repos/panaversity/learn-mcp` returned `HTTP/1.1 200 OK`, `Content-Type: application/json; charset=utf-8`, and `"default_branch": "main"`. A missing repo would give `404`. |
| 5. SQL basics | **Passed** | Read the query and verified it in SQLite: one row, `Karachi Foods | 500`. Explained primary key and foreign key. |
| 6. Keeping secrets safe | **Passed** | Read `.gitignore`; `.dev.vars` is ignored while `.dev.vars.example` is allowed. Explained local vs production secrets and rotating a pushed key first. |
| 7. Working with OpenCode (OpenCode-route equivalent of the Claude project) | **Passed on the OpenCode route (configuration validated; reopen OpenCode to load it)** | `AGENTS.md` loads and all five skills are discoverable; `build-mcp-server` loaded and recommends remote streamable HTTP for Claude + ChatGPT. OpenCode Desktop substitutes for the Claude project on this route; uploading skills to a Claude account is not part of it. `opencode.jsonc` is created and validated with command/file permission rules. The approved Windows skill-script fixes are applied to the skill source and synced copies, and both self-tests now pass: `work-checker` 38/38 and `practice-questions` 29/29. Reopen OpenCode Desktop so a new session loads the fresh PATH and permission rules. |

## Evidence and answers

### 1. Git and GitHub

- Repository: `E:\learn-mcp`, branch `main`, tracking `origin/main`; working tree initially clean.
- `origin`: `https://github.com/saqibsattar07/learn-mcp.git` (my fork).
- `upstream`: `https://github.com/panaversity/learn-mcp.git`.
- Existing tags: `deadline-extended` only; no `step-00-done` yet.
- New/changed files awaiting my manual review: new `opencode.jsonc` and `step-00-readiness-check/NOTES.md`; modified `skills/work-checker/scripts/check.py`, `skills/practice-questions/scripts/practice.py`, their copies under `.claude/skills/`, and rebuilt `skills/work-checker-skill.zip` and `skills/practice-questions-skill.zip`.
- Pending manual GitHub Desktop test:
  1. Review the diffs of all pending files listed above, including the updated skill scripts and rebuilt zips.
  2. Commit to `main` with summary `step-00: readiness check`.
  3. **History** → right-click that commit → **Create Tag…** → `step-00-done`.
  4. **Push origin** and confirm the commit and tag appear on the fork's GitHub page.

### 2. The terminal

Environment-variable test in CMD:

```cmd
set STOCKROOM_ENV=dev
echo %STOCKROOM_ENV%
```

Printed `dev`. In a new Command Prompt, `echo %STOCKROOM_ENV%` printed `%STOCKROOM_ENV%`, not `dev`, because each CMD window is a separate process; the variable was set only for the first process and is not inherited by a new window.

Fresh-terminal version check (using the registry PATH a new CMD receives):

- `node --version` → `v26.15.1`
- `npm --version` → `11.14.1`
- `npx --version` → `11.14.1`
- `npx cf --version` → `cf v1.2.0`
- `git --version` → `git version 2.43.0.windows.1`
- `curl.exe --version` → `curl 8.13.0 (Windows)`

`where cf` found nothing because `cf` is run through `npx`, not installed globally on PATH.

### 3. Reading TypeScript

1. `checkStock({ sku: "A-1", quantity: 2.5 }, url)` returns `{ ok: false, message: "sku and a positive whole quantity are required" }`. Zod's `.int()` rejects `2.5`, so `safeParse` fails before `fetch` runs.
2. There is an `await` before `fetch` because `fetch` returns a Promise; `await` waits for the response before the code reads `res.ok`.
3. If the stock service answers 404, `res.ok` is `false`, so it returns `{ ok: false, message: "Stock service answered 404" }`.

### 4. HTTP, JSON and APIs

CMD request:

```cmd
curl.exe -i https://api.github.com/repos/panaversity/learn-mcp
```

Observed:

- Status line: `HTTP/1.1 200 OK`
- Header: `Content-Type: application/json; charset=utf-8`
- JSON body value: `"default_branch": "main"`

A repository that does not exist would return `404 Not Found`. `Authorization: Bearer` is used to send a caller's token with a request so the API can identify and authorize that caller.

### 5. SQL basics

Result:

```text
Karachi Foods | 500
```

`WHERE o.total > 100` removes order `12` (total `50`) before grouping. Lahore Traders has no remaining orders, so it is not in the result. Karachi Foods has orders `300` and `200`, totaling `500`.

`customers.id` is a primary key: it uniquely identifies each customer row. `orders.customer_id` is a foreign key referencing `customers.id`: it links each order to a customer and prevents an order from pointing at a nonexistent customer.

### 6. Keeping secrets safe

From `.gitignore`:

```text
.dev.vars
.dev.vars.*
!.dev.vars.example
.env
.env.*
!.env.example
```

- Locally, a Worker reads `NEON_URL` from `.dev.vars` (ignored by Git; commit `.dev.vars.example` with placeholders instead).
- In production, set it with `cf workers secrets update NEON_URL`.
- If a real key was pushed to a public fork, **rotate/revoke it first**; deleting the commit is not enough because the key may already be copied. Then remove it from history if needed.

### 7. Working with OpenCode (OpenCode-route equivalent of the Claude project)

- This route uses OpenCode Desktop instead of a Claude project: the local folder is the repo, the fork is configured as `origin`, and the bootcamp rules are in `AGENTS.md`. Uploading skills to a Claude account is not part of this route; OpenCode loads the repo skills from `.claude/skills/`.
- OpenCode loads `AGENTS.md` from the repo root; `CLAUDE.md` only imports it with `@AGENTS.md`, so the bootcamp rules are available.
- The five skills are present under `.claude/skills/` and discoverable by OpenCode: `build-mcp-server`, `build-mcp-app`, `build-mcpb`, `work-checker`, `practice-questions`.
- Loading `build-mcp-server` in this session worked with no file edits. Its answer for a server that Claude and ChatGPT reach over the internet: **a remote streamable-HTTP MCP server** (in this bootcamp, on Cloudflare Workers). Local stdio/MCPB is not the right default because users would have to install and run it locally.
- **Permissions configuration created:** `opencode.jsonc` at the fork root. OpenCode 1.18.32 rejected the newer V2 `permissions` array (`V2 permissions are not supported by OpenCode V1`), so the file uses V1 syntax: ordered rules under `permission`, with `bash`, `read` and `edit` objects (last matching rule wins).
  - `bash`: `*` asks by default; read-only Git inspection and routine local dev/build/test commands are allowed; deploy, rollback, delete and D1 migration commands ask; `git commit`, `git tag`, `git push`, and `cf`/`wrangler` secret commands are hard-denied.
  - `read`/`edit`: real `.env`, `.env.*`, `.dev.vars` and `.dev.vars.*` files are denied; `.env.example` and `.dev.vars.example` are allowed.
  - Validated with `opencode debug config` (exit 0, `permission` keys `bash`, `read`, `edit`) and `opencode debug agent build` (exit 0, all 58 bash rules and secret-file rules resolved in order).
  - Never start OpenCode sessions with `--auto`, which bypasses `ask` rules.
- **Windows skill compatibility fixes applied (approved) and self-tests passing:**

  **`work-checker`** — `skills/work-checker/scripts/check.py` and its synced copy `.claude/skills/work-checker/scripts/check.py`:

  - `run_findings()` now resolves npm with `shutil.which("npm") or "npm"` before calling `subprocess.run`, so on Windows it launches `npm.cmd` instead of failing on bare `"npm"` with `WinError 2` and exit code 127.
  - The selftest's seal checks now open the saved UTF-8 `step-check.md` with `encoding="utf-8"` (one write and two reads), avoiding cp1252 corruption before hash verification.
  - Verified: **38 of 38 tests passed** (exit 0) from both the source script and the synced `.claude` copy.

  **`practice-questions`** — `skills/practice-questions/scripts/practice.py` and its synced copy `.claude/skills/practice-questions/scripts/practice.py`:

  - `answers_file()` now strips both slash kinds and normalizes separators before checking for `"/work/"`, so Windows paths write to `.../work/<mock>/my-answers.md` instead of nesting `work/work/...`.
  - The selftest's fixture reads and writes now use `encoding="utf-8"` throughout, avoiding cp1252 `UnicodeEncodeError` on the emoji fixture and mismatched reads of the middle dot.
  - Verified: **29 of 29 tests passed** (exit 0) from both the source script and the synced `.claude` copy.

  **Packaging:** the source files were copied to `.claude/skills/`; `skills/work-checker-skill.zip` and `skills/practice-questions-skill.zip` were rebuilt from `skills/`, preserving entry names and order and updating only `scripts/check.py` and `scripts/practice.py` respectively. Source and synced trees are identical, and zip CRC/content checks passed.

## Remaining before Step 00 is complete

1. **OpenCode fresh environment:** reopen OpenCode Desktop so its shell gets the updated PATH (`E:\`) and the validated `opencode.jsonc` permission rules; the running session still has the old environment.
2. **GitHub Desktop (Check 1):** review the final diffs (including the skill fixes and rebuilt zips), commit to `main` with `step-00: readiness check`, tag `step-00-done`, and push `origin`.

## Next step

After my review and the GitHub Desktop commit/tag/push, reopen OpenCode Desktop to load the fresh PATH and rules, then proceed to Step 01: Hello World, a minimal remote MCP server on Cloudflare. Do not skip Check 1's manual Git test.

## Reflection

- What I learned: a long-running agent can keep a stale PATH after an upgrade, so "command not found" can mean the shell's environment is old rather than the tool being absent; and OpenCode 1.18 needs V1 `permission` rules, not the newer V2 `permissions` array.
- What was hard, and how I got past it: Windows exposed tool and script assumptions (Node installed at `E:\`, Python not resolving `npm.cmd`, path separators, and cp1252 file encoding); I isolated each failure, verified fixes in temporary copies first, and then applied them to the skill source, synced copies, and rebuilt zips after approval.
- What I will learn next on my own: restart OpenCode to load the fresh PATH and permission rules, finish the Step 00 review and commit, then build and test the minimal remote MCP server in Step 01.
