# Step 01 notes: Hello World: A Minimal Remote MCP Server on Cloudflare

Live server: https://learn-mcp-step-01.saqibsattar.workers.dev/mcp
Route: On my own
Hours: in class 2 · at home 1 · total 3

## What I built and how to run it

I built a minimal remote MCP server for Stockroom named `learn-mcp-step-01` and deployed it to Cloudflare Workers. It serves Streamable HTTP at `/mcp` and exposes two read-only tools:

- `greet` takes a required `name` (1 to 100 characters) and returns a friendly greeting as text and structured content (`{ "greeting": "…" }`).
- `get_time` takes an optional IANA `timezone` (defaults to `UTC`) and returns the current time as text and structured content (`timezone`, `iso`, `local`). An unknown time zone returns a recoverable tool error explaining how to retry.

Run these commands from `step-01-hello-world/`:

```bash
npm install          # install dependencies
npm run dev          # local Worker at http://localhost:5173/mcp
npm test             # run the Vitest suite in the Workers runtime
npm run typecheck    # cf workers types && tsc (TypeScript 7, noEmit)
npm run check        # cf workers types && vp check (lint and format check)
npm run build        # bundle with the Cloudflare Vite plugin
npx cf deploy        # deploy to Cloudflare (after npx cf auth login)
```

The public MCP URL to add as a connector is:

```text
https://learn-mcp-step-01.saqibsattar.workers.dev/mcp
```

## My decisions

- Used Cloudflare Workers with the Cloudflare CLI (`cf` 1.2.0) and a typed `cloudflare.config.ts` naming the Worker `learn-mcp-step-01`, with `compatibilityDate` set to `2026-12-20` (the UTC date at setup). No `nodejs_compat` flag, because Node.js compatibility is on by default from 2026-08-04.
- Used the stateless `createMcpHandler` from `agents/mcp/server` (created once at module level with `{ route: "/mcp" }`) and MCP SDK v2 (`@modelcontextprotocol/server` 2.4.0). The handler's factory builds a fresh `McpServer` for every request, so there is no request state in module scope. I avoided the deprecated `McpAgent` class and the v1 `@modelcontextprotocol/sdk` package.
- Described both tools for the model with clear names, titles, descriptions, tight Zod 4 (`4.6.7`) input/output schemas wrapped in `z.object(...)`, `readOnlyHint: true` annotations, and text plus structured content in the replies. `get_time`'s description names the time-zone input and gives an example question so the model chooses it over `greet` for time questions.
- Used TypeScript 7.1.2 only for type-checking (`noEmit`), because `cf` builds and bundles the code with Cloudflare's Vite plugin. `tsconfig.json` uses strict mode, `moduleResolution: "bundler"`, `isolatedModules`, and includes `.cloudflare/types`.
- Removed the scaffold's temporary `WORLD` binding and paid-risk observability (logs, traces, issues). The server has no bindings, routes, secrets or paid services; step 17 adds observability.
- Added Vitest with the Cloudflare Vitest plugin (`@cloudflare/vitest-plugin`) and Zod parsing in tests. The suite covers tool listing, `greet`, `get_time` in UTC and `Asia/Karachi`, an invalid time zone, and 20 concurrent `greet` calls to show requests stay separate.

## Technical explanations

- **MCP roles:** Claude or ChatGPT is the host. Its built-in MCP client calls our Worker, the remote MCP server, over HTTPS. The server publishes tools; the model decides when to call them.
- **Remote server and Streamable HTTP:** Streamable HTTP carries MCP requests and responses over the `/mcp` URL. A remote server added once as a custom connector to a Claude account works in claude.ai, Claude Desktop and the Claude mobile apps with nothing installed on each computer; ChatGPT connects to the same remote URL as a custom MCP server. A local stdio server only runs on one machine.
- **Stateless handler:** `createMcpHandler` is created once, but it calls `createServer()` for every request, so each request gets a fresh `McpServer` with its own tools. Module-level objects such as the handler and constants last for the isolate's lifetime and are shared by requests, so request data must never be stored in them. Any data that must persist belongs in a store such as KV, D1, Neon or a Durable Object, which later steps add.
- **Tools and schemas:** A tool is a function the model can call. Its name, description and input schema help the model choose it and supply valid arguments; the output schema describes the structured result. `readOnlyHint: true` says a tool does not change data, and `openWorldHint: false` says it does not reach external systems. Zod validates arguments at runtime and generates the JSON Schema shown to clients; TypeScript checks the code at build time only (`noEmit`), while the Cloudflare Vite plugin bundles the Worker.
- **`compatibilityDate`:** This selects the Workers runtime behavior. Cloudflare compares it with the current UTC date, so a date ahead of UTC is rejected. Node.js compatibility is on by default for dates from 2026-08-04, so no `nodejs_compat` flag is needed.
- **No bindings or secrets:** The server uses no KV, D1, Neon, Durable Object, queue or secret bindings yet, so the deploy shows no bindings. Later steps add auth, databases, state and observability.

## Verification

- **Local development:** `npm run dev` served `http://localhost:5173/mcp`. The MCP Inspector CLI listed both tools and returned the expected results for `greet` (`Saqib`) and `get_time` (`Asia/Karachi`, GMT+5). The dev server was stopped after testing.
- **Automated checks:** `npm run typecheck`, `npm test` (6 passing tests), `npm run check`, `npm run build`, and `npx cf deploy --dry-run` all passed before deployment.
- **Deployment:** `npx cf deploy` uploaded 747.47 KiB (174.79 KiB gzip) with a 43 ms Worker startup time. Current Version ID: `b954b555-51fb-4cdc-b0f8-0c06c1bc67a5`. The live URL is `https://learn-mcp-step-01.saqibsattar.workers.dev/mcp`. (The account's `workers.dev` subdomain `saqibsattar.workers.dev` was registered once in the Cloudflare dashboard before this successful deploy.)
- **Live endpoint:** A `POST` to `/mcp` returned HTTP 200 with `text/event-stream`. The MCP Inspector CLI against the live URL returned both tools in `tools/list`.
- **Live tool calls:**
  - `greet` with `name=Saqib` returned text `Hello, Saqib! Welcome aboard.` and structured content `{ "greeting": "Hello, Saqib! Welcome aboard." }`.
  - `get_time` with `timezone=Asia/Karachi` returned text `Monday, 21 December 2026 at 10:40:07 GMT+5 (2026-12-21T05:40:07.781Z) in Asia/Karachi` and structured content with `timezone`, `iso` and `local`.
  - One very first direct Node request hit a transient TLS handshake failure while the new hostname was propagating; the immediate retry returned HTTP 200 and all later Inspector calls succeeded.
- **Client screenshots:** `claude.png` (1365 × 595, 67,800 bytes, SHA-256 `7B3518958027D5C173351093FCEFEEE204EF8BC066AC15F5A70665C590F8C8C7`) shows Claude calling the MCP tool to greet Saqib and replying `Hello, Saqib! Welcome aboard.`. `chatgpt.png` (1365 × 440, 43,273 bytes, SHA-256 `F324FF04A8629329DBC13D320A8B4A2601430B339B69FAA73F011429492493C1`) shows ChatGPT calling the tool to greet Saqib and replying `Hello, Saqib! Welcome aboard. 👋🎉`. Both were copied byte-for-byte from the original screenshots without re-encoding.
- **Final checks (21 December 2026):** `npm run typecheck` passed, `npm test` passed (6 tests), `npm run build` passed (114 modules, 765.40 kB bundle), and `npx vp check --no-fmt` passed with no lint or type errors. The MCP Inspector CLI against the live URL returned both `greet` and `get_time`. The work-checker's `--live` call returned Cloudflare HTTP 403 Error 1010, likely because its Python `urllib` client is blocked by bot protection; the Inspector call succeeds, so the deployed endpoint is reachable. `npx vp fmt --check` flags only the sealed checker reports (`step-check.md` and `step-check-final.md`), which must not be reformatted because that breaks their seals. The final code report's remaining items are the uncommitted files (including `package-lock.json`), the three blank reflection lines left for me to fill, and the `--live` 403.

## Practice

Practice: 1 B, 2 D, 3 A, 4 C, 5 A, 6 C, 7 B, 8 D, 9 B, 10 C, 11 D, 12 C, 13 A, 14 A, 15 D

## Reflection

- What I learned: I learned how a remote MCP server works: the Worker exposes tools over Streamable HTTP at `/mcp`, and Claude and ChatGPT connect to it by URL. I also learned why the server must be stateless—creating one `McpServer` at module level shares state across requests, so I used `createMcpHandler` with a factory that builds a fresh server for every request and verified it with 20 concurrent `greet` calls.
- What was hard, and how I got past it: Two things were hard: getting the local Workers runtime working on Windows, which needed the Microsoft Visual C++ Redistributable, and my first deploy being blocked until I registered a `workers.dev` subdomain. I got past both by fixing the local setup and registering `saqibsattar.workers.dev` in the Cloudflare dashboard, then redeploying and checking the live endpoint with the MCP Inspector.
- What I will learn next on my own: Next I want to learn how to design better MCP tools—clearer names, descriptions, and input schemas—starting with Step 02, so the model reliably chooses the right tool.
