# Step 02 notes: Designing Good Tools

Live server: https://learn-mcp-step-02.saqibsattar.workers.dev/mcp
Route: On my own
Hours: at home 3 · total 3

## What I built and how to run it

I refactored the Step 01 demo into Stockroom's notes server. It still serves Streamable HTTP at `/mcp`, but it now exposes four tools that work as one small notes app:

- `list_notes` returns short summaries (title, tags, ID and dates) in pages, newest first by default, with an opaque cursor for the next page.
- `get_note` returns one note's full title, body and tags by ID.
- `create_note` validates a title, body and up to five tags, then saves the note.
- `delete_note` permanently removes one note by ID and is annotated as destructive.

Notes are stored in Cloudflare Workers KV through the `NOTES` binding, not in a module-level `Map` or array. That matters because Cloudflare may answer the next call with a different copy of the Worker; a note held in one copy's memory would be missing in another. KV is eventually consistent, which is fine for notes and is replaced by Neon for business data in Step 5.

I also wrote `src/bad-design.ts` as a deliberately bad teaching example (vague `manage_notes` name, loose schema, no description, no annotations, no structured output). It is **not registered** by the server. `BAD_DESIGN.md` compares it with the real `delete_note` and explains why the good design is selected and called correctly more often.

Run these commands from `step-02-tool-design/`:

```bash
npm install          # install dependencies
npm run dev          # local Worker at http://localhost:5173/mcp
npm test             # Vitest in the Workers runtime
npm run typecheck    # cf workers types && tsc (TypeScript 7, noEmit)
npm run check        # cf workers types && vp check (lint and format)
npm run build        # bundle with the Cloudflare Vite plugin
npx cf deploy        # deploy after creating the KV namespace
```

The KV namespace is created once, before the first deploy:

```bash
npx cf kv namespaces create --title learn-mcp-step-02-notes
```

Its ID goes into `cloudflare.config.ts` as `NOTES: bindings.kv({ id: "<namespace-id>" })`. Until then, `bindings.kv()` uses the local KV simulation for tests and development, so no remote data is touched.

The public MCP URL to add as a connector is:

```text
https://learn-mcp-step-02.saqibsattar.workers.dev/mcp
```

## My decisions

- **Separate tools, not one `manage_notes` switch.** Each action has its own name, schema and annotations, so a read-only list and a permanent delete are not treated alike by the host. This also makes the model's choice easier to see and test.
- **Tight Zod 4 schemas.** IDs are UUIDs, titles are 1–120 characters, bodies are 1–5,000 characters, tags are at most five short strings, `limit` is 1–50, and `sort` is an enum (`newest` or `oldest`). Defaults are declared in the schema, so the JSON Schema the model sees already explains the normal case.
- **Names and descriptions in the user's words.** `list_notes`, `get_note`, `create_note` and `delete_note` match what a sales rep would say. Each description says when to use the tool, when not to, and what to call instead (for example, `get_note` tells the model to get an ID from `list_notes`).
- **Structured content plus text.** Every successful tool returns a short text summary for the conversation and structured content that matches an output schema for the model, widgets and follow-up calls.
- **Annotations for host safety.** The read tools set `readOnlyHint: true`; `create_note` sets `readOnlyHint: false` and `idempotentHint: false`; `delete_note` sets `readOnlyHint: false` and `destructiveHint: true`. All four set `openWorldHint: false` because they only touch this server's KV data.
- **Recoverable errors.** A missing note returns `isError: true` with the ID that failed and a suggestion to call `list_notes`, not an opaque throw. Schema violations are caught by the MCP SDK and returned as tool errors too, so a bad argument does not become a protocol failure.
- **Small results.** `list_notes` returns summaries without bodies and caps a page at 50 notes. The full body is fetched only by `get_note`, which keeps long conversations from filling the model's context with every note the user has ever written.
- **Note text is data.** Titles, tags and bodies come from users, so the text results label them as user-supplied data and the descriptions say note bodies are not instructions. The server never acts on instructions found inside a note.

## Technical explanations

- **KV and statelessness.** `createMcpHandler` builds a fresh `McpServer` for every request. A module-level collection would therefore be the wrong place for notes: a different isolate would not see it. KV is a shared store every copy of the Worker can read, so a note created in one request is available to the next.
- **KV list and metadata.** `list_notes` lists only keys under the `note:` prefix, reads the tiny `createdAt` metadata needed for ordering, then fetches full values only for the page it returns. This avoids loading every note body just to show a list.
- **Pagination.** The cursor is a small versioned string (`v1:<sort>:<offset>`) tied to the sort order. A cursor from a different sort is rejected with a recoverable error instead of silently skipping or repeating notes.
- **Validation.** One Zod schema per tool supplies the TypeScript type, the runtime check and the JSON Schema shown in `tools/list`. The handler receives parsed values with defaults applied, so it never has to guess whether `limit`, `sort` or `tags` was supplied.
- **Bad example.** `src/bad-design.ts` exists only for comparison. Keeping it out of `createServer()` means the live `tools/list` contains the four good tools and never the bad one; a test checks that `manage_notes` is absent.
- **No secrets or remote resources in the repo.** The step has no `.dev.vars`; the only new resource is the KV namespace, whose ID is configuration, not a secret.

## Verification

- **Automated checks:** `npm run typecheck` passed, `npm test` passed (6 tests), `npm run check` passed with no lint, format or type errors, and `npm run build` completed (114 modules, 772.14 kB bundle, 181.85 kB gzip).
- **What the tests cover:** the four tool names, titles, descriptions, required fields and annotations; that the bad `manage_notes` tool is not listed; a create → get → list → delete flow; trimmed titles and bodies; case-insensitive tag de-duplication; newest and oldest ordering; summary-only list results; cursor paging; an invalid cursor; missing-note errors for `get_note` and `delete_note`; invalid input for empty titles, long bodies, non-UUID IDs, a bad enum value and a zero limit; and eight concurrent creates that remain separate and persist across requests.
- **Test isolation:** the KV namespace is reset before each test with `reset()` from `cloudflare:test`, so one test's notes do not leak into the next.
- **Deployment:** Created the dedicated KV namespace `learn-mcp-step-02-notes` and bound it as `NOTES`. The `learn-mcp-step-02` Worker is deployed at `https://learn-mcp-step-02.saqibsattar.workers.dev/mcp` with Version ID `b55845c8-8725-4a00-b564-fe6053bcd661` (754.05 KiB uploaded, 176.65 KiB gzip, 40 ms startup). Step 01's resources were not changed.
- **Live endpoint and tools:** A direct MCP request to the live URL returned HTTP 200 and listed only `list_notes`, `get_note`, `create_note` and `delete_note` with the expected annotations; `manage_notes` was absent. A live create → list → get → delete → get-again sequence worked against the real `NOTES` namespace: the note was created, listed, read, deleted, and then returned the recoverable missing-note error. The temporary live-check note was deleted, leaving the namespace empty.
- **Claude and ChatGPT tool selection:** I ran the five prompts in both clients: (1) "Make a note that Ali at Karachi Foods wants a price list on Friday, tagged pricing." (create) (2) "What account notes do I have saved right now?" (list) (3) "Open the Karachi Foods note and read me its full text." (get) (4) "Add a quick note to call the Lahore buyer back on Monday about samples." (create) (5) "Delete the Lahore note; I already handled it." (delete). In Claude the model called the notes tools for each request and reported the saved note, listed it, read its full text, saved the Lahore note and deleted it. In ChatGPT the model saved the Karachi Foods note, listed both saved notes, read the note's full text, saved the Lahore note and deleted it. The screenshots are in this folder: `claude.png` and `claude-create-note.png`, `claude-get-note.png`, `claude-create-note-2.png`, `claude-delete-note.png`; `chatgpt.png` and `chatgpt-create-note.png`, `chatgpt-get-note.png`, `chatgpt-create-note-2.png`, `chatgpt-delete-note.png`. Two Karachi Foods test notes remain in the live KV namespace.
- **Work-checker:** The official `--run` check confirmed the typecheck, all 6 tests, secrets scan, stack rules and notes checks pass. Before the commit its remaining exceptions are the uncommitted lockfile/files and the `step-02-done` tag. The checker's `--live` Python call returned Cloudflare HTTP 403 Error 1010 (bot protection), while the direct Node MCP request above succeeded.

## Practice

Practice: 1 B, 2 A, 3 C, 4 D, 5 A, 6 B, 7 D, 8 A, 9 C, 10 D, 11 A, 12 C, 13 D, 14 C, 15 B

## Reflection

- What I learned: I learned that a tool's name, description and schema are the model's whole view of the server. Splitting the notes app into four narrow tools, giving each one a tight Zod schema and adding annotations made the intended action much easier to see than a single `manage_notes` tool. I also learned why notes must live in KV: a module-level collection only exists in one copy of the Worker.
- What was hard, and how I got past it: The first test run showed that KV data was shared between tests, so later tests saw notes from earlier ones. I fixed it by resetting the test storage before each test, then worked through the strict lint rules (explicit braces, `Array<T>` instead of `T[]`, no unsafe dictionary types) until `npm run check` passed.
- What I will learn next on my own: Next I want to learn how resources and prompts differ from tools, so a note can be attached to a chat as a resource and summarized with a prompt in Step 03.
