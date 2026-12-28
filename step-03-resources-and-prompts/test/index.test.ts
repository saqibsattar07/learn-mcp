import { env } from "cloudflare:workers";
import { createExecutionContext, reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import worker from "../src/index.ts";

// The first request in a fresh Worker isolate compiles the SDK and its schemas, so allow warm-up time.
const TEST_TIMEOUT_MS = 30_000;

const rpcEnvelopeSchema = z.object({
	jsonrpc: z.literal("2.0"),
	id: z.number(),
	result: z.unknown().optional(),
	error: z
		.object({ code: z.number(), message: z.string(), data: z.unknown().optional() })
		.optional(),
});

const toolSummarySchema = z.object({
	name: z.string(),
	title: z.string().optional(),
	description: z.string().optional(),
	inputSchema: z
		.object({
			type: z.string().optional(),
			required: z.array(z.string()).optional(),
			properties: z.record(z.string(), z.unknown()).optional(),
		})
		.loose(),
	outputSchema: z.object({ type: z.string().optional() }).loose().optional(),
	annotations: z
		.object({
			readOnlyHint: z.boolean().optional(),
			destructiveHint: z.boolean().optional(),
			idempotentHint: z.boolean().optional(),
			openWorldHint: z.boolean().optional(),
		})
		.optional(),
});

const toolsListResultSchema = z.object({
	tools: z.array(toolSummarySchema),
});

const textContentSchema = z.object({ type: z.string(), text: z.string() });

const noteSchema = z.object({
	id: z.string(),
	title: z.string(),
	body: z.string(),
	tags: z.array(z.string()),
	createdAt: z.string(),
	updatedAt: z.string(),
});

const noteSummarySchema = noteSchema.omit({ body: true });

const listNotesResultSchema = z.object({
	content: z.array(textContentSchema),
	structuredContent: z.object({
		notes: z.array(noteSummarySchema),
		nextCursor: z.string().optional(),
	}),
	isError: z.boolean().optional(),
});

const oneNoteResultSchema = z.object({
	content: z.array(textContentSchema),
	structuredContent: z.object({ note: noteSchema }).optional(),
	isError: z.boolean().optional(),
});

const deleteNoteResultSchema = z.object({
	content: z.array(textContentSchema),
	structuredContent: z
		.object({
			deleted: z.literal(true),
			deletedNote: noteSummarySchema,
		})
		.optional(),
	isError: z.boolean().optional(),
});

const errorResultSchema = z.object({
	content: z.array(textContentSchema),
	structuredContent: z.unknown().optional(),
	isError: z.literal(true),
});

const resourceSummarySchema = z.object({
	uri: z.string(),
	name: z.string(),
	title: z.string().optional(),
	description: z.string().optional(),
	mimeType: z.string().optional(),
});

const resourcesListResultSchema = z.object({
	resources: z.array(resourceSummarySchema),
	nextCursor: z.string().optional(),
});

const resourceTemplateSummarySchema = z.object({
	name: z.string(),
	uriTemplate: z.string(),
	title: z.string().optional(),
	description: z.string().optional(),
	mimeType: z.string().optional(),
});

const resourceTemplatesListResultSchema = z.object({
	resourceTemplates: z.array(resourceTemplateSummarySchema),
});

const readResourceResultSchema = z.object({
	contents: z.array(
		z.object({
			uri: z.string(),
			mimeType: z.string().optional(),
			text: z.string().optional(),
		}),
	),
});

const promptSummarySchema = z.object({
	name: z.string(),
	title: z.string().optional(),
	description: z.string().optional(),
	arguments: z
		.array(
			z.object({
				name: z.string(),
				description: z.string().optional(),
				required: z.boolean().optional(),
			}),
		)
		.optional(),
});

const promptsListResultSchema = z.object({
	prompts: z.array(promptSummarySchema),
});

const getPromptResultSchema = z.object({
	description: z.string().optional(),
	messages: z.array(
		z.object({
			role: z.string(),
			content: z.object({ type: z.literal("text"), text: z.string() }),
		}),
	),
});

const rpcErrorSchema = z.object({
	code: z.number(),
	message: z.string(),
	data: z.unknown().optional(),
});

const MODERN_PROTOCOL_VERSION = "2026-07-28";

function modernMeta() {
	return {
		"io.modelcontextprotocol/protocolVersion": MODERN_PROTOCOL_VERSION,
		"io.modelcontextprotocol/clientCapabilities": {},
		"io.modelcontextprotocol/clientInfo": { name: "learn-mcp-tests", version: "1.0.0" },
	};
}

type ModernParams = {
	name?: string;
	uri?: string;
	arguments?: { id?: string; tag?: string };
};

function modernHeaders(method: string, params: ModernParams): Record<string, string> {
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
		Accept: "application/json, text/event-stream",
		"MCP-Protocol-Version": MODERN_PROTOCOL_VERSION,
		"Mcp-Method": method,
	};
	if ((method === "tools/call" || method === "prompts/get") && typeof params.name === "string") {
		headers["Mcp-Name"] = params.name;
	}
	if (method === "resources/read" && typeof params.uri === "string") {
		headers["Mcp-Name"] = params.uri;
	}
	return headers;
}

function appFetch(
	input: string,
	init: RequestInit<IncomingRequestCfProperties<unknown>>,
): Promise<Response> {
	// Call the Worker entrypoint directly, not through exports.default.fetch:
	// Vitest gives each dispatched request its own I/O context, and the open
	// subscriptions/listen stream cannot receive a write from another one.
	const ctx = createExecutionContext();
	const request = new Request<unknown, IncomingRequestCfProperties<unknown>>(input, init);
	return worker.fetch(request, env, ctx);
}

async function parseRpcResponse(response: Response) {
	const contentType = response.headers.get("content-type") ?? "";
	const envelope = contentType.includes("text/event-stream")
		? rpcEnvelopeSchema.parse(JSON.parse(extractEventStreamData(await response.text())))
		: rpcEnvelopeSchema.parse(await response.json());
	return { status: response.status, body: envelope };
}

async function postModern(
	method: string,
	id: number,
	params: ModernParams,
): Promise<{ status: number; body: z.infer<typeof rpcEnvelopeSchema> }> {
	const response = await appFetch("https://example.com/mcp", {
		method: "POST",
		headers: modernHeaders(method, params),
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
			method,
			params: { ...params, _meta: modernMeta() },
		}),
	});
	return parseRpcResponse(response);
}

async function post(
	body: object,
): Promise<{ status: number; body: z.infer<typeof rpcEnvelopeSchema> }> {
	const response = await appFetch("https://example.com/mcp", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
		},
		body: JSON.stringify(body),
	});
	return parseRpcResponse(response);
}

function extractEventStreamData(text: string): string {
	return text
		.split("\n")
		.filter((line) => line.startsWith("data:"))
		.map((line) => line.slice("data:".length).trimStart())
		.join("\n");
}

type ToolArguments = {
	title?: string;
	body?: string;
	tags?: Array<string>;
	id?: string;
	limit?: number;
	cursor?: string;
	sort?: string;
};

function callTool(id: number, name: string, args: ToolArguments) {
	return post({
		jsonrpc: "2.0",
		id,
		method: "tools/call",
		params: { name, arguments: args },
	});
}

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			reject(new Error(`Timed out after ${ms} ms`));
		}, ms);
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(error: unknown) => {
				clearTimeout(timer);
				reject(error);
			},
		);
	});
}

const sseNotificationSchema = z.object({
	jsonrpc: z.literal("2.0"),
	method: z.string(),
	params: z
		.object({
			_meta: z.record(z.string(), z.unknown()).optional(),
			notifications: z.record(z.string(), z.unknown()).optional(),
		})
		.loose()
		.optional(),
});

function createSseReader(body: ReadableStream<Uint8Array>) {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	return {
		async next(timeoutMs = 5000): Promise<z.infer<typeof sseNotificationSchema>> {
			while (true) {
				const boundary = buffer.indexOf("\n\n");
				if (boundary !== -1) {
					const frame = buffer.slice(0, boundary);
					buffer = buffer.slice(boundary + 2);
					const data = frame
						.split("\n")
						.filter((line) => line.startsWith("data:"))
						.map((line) => line.slice("data:".length).trimStart())
						.join("\n");
					if (data.length > 0) {
						return sseNotificationSchema.parse(JSON.parse(data));
					}
					continue;
				}
				const { done, value } = await withTimeout(reader.read(), timeoutMs);
				if (done) {
					throw new Error("The subscription stream closed before the expected message arrived.");
				}
				if (value !== undefined) {
					buffer += decoder.decode(value, { stream: true });
				}
			}
		},
		async close(): Promise<void> {
			await reader.cancel();
		},
	};
}

async function createNote(
	id: number,
	title: string,
	noteBody: string,
	tags?: Array<string>,
): Promise<{ id: string }> {
	const args: ToolArguments = { title, body: noteBody };
	if (tags !== undefined) {
		args.tags = tags;
	}
	const { status, body: rpcBody } = await callTool(id, "create_note", args);
	expect(status).toBe(200);
	expect(rpcBody.error).toBeUndefined();
	const result = oneNoteResultSchema.parse(rpcBody.result);
	expect(result.isError).toBeUndefined();
	if (result.structuredContent === undefined) {
		throw new Error("Missing structured content");
	}
	return result.structuredContent.note;
}

describe("learn-mcp-step-03 notes server", () => {
	beforeEach(async () => {
		// Each test starts with an empty NOTES namespace.
		await reset();
	});

	it(
		"lists the four notes tools with clear names, descriptions, schemas and annotations",
		async () => {
			const { status, body } = await post({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/list",
				params: {},
			});

			expect(status).toBe(200);
			const { tools } = toolsListResultSchema.parse(body.result);
			expect(tools.map((tool) => tool.name)).toEqual([
				"list_notes",
				"get_note",
				"create_note",
				"delete_note",
			]);

			const byName = new Map(tools.map((tool) => [tool.name, tool]));
			for (const tool of tools) {
				expect(tool.description?.length ?? 0).toBeGreaterThan(40);
				expect(tool.title?.length ?? 0).toBeGreaterThan(3);
				expect(tool.outputSchema?.type).toBe("object");
				expect(tool.annotations?.openWorldHint).toBe(false);
			}

			expect(byName.get("list_notes")?.description).toContain("List saved account notes");
			expect(byName.get("list_notes")?.inputSchema.required).toBeUndefined();
			expect(byName.get("list_notes")?.inputSchema.properties?.sort).toMatchObject({
				enum: ["newest", "oldest"],
			});
			expect(byName.get("list_notes")?.annotations).toMatchObject({
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
			});

			expect(byName.get("get_note")?.description).toContain("by its ID");
			expect(byName.get("get_note")?.inputSchema.required).toEqual(["id"]);
			expect(byName.get("get_note")?.annotations).toMatchObject({
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
			});

			expect(byName.get("create_note")?.description).toContain("Create and save a new");
			expect(byName.get("create_note")?.inputSchema.required).toEqual(["title", "body"]);
			expect(byName.get("create_note")?.annotations).toMatchObject({
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
			});

			expect(byName.get("delete_note")?.description).toContain("Permanently delete");
			expect(byName.get("delete_note")?.inputSchema.required).toEqual(["id"]);
			expect(byName.get("delete_note")?.annotations).toMatchObject({
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
			});

			expect(byName.has("manage_notes")).toBe(false);
		},
		TEST_TIMEOUT_MS,
	);

	it(
		"creates, reads and lists notes from Workers KV with summaries and paging",
		async () => {
			const empty = await callTool(2, "list_notes", {});
			expect(empty.body.error).toBeUndefined();
			const emptyResult = listNotesResultSchema.parse(empty.body.result);
			expect(emptyResult.isError).toBeUndefined();
			expect(emptyResult.structuredContent.notes).toEqual([]);
			expect(emptyResult.content[0]?.text).toBe("No notes found.");

			const created = await callTool(3, "create_note", {
				title: "  Karachi Foods call  ",
				body: "  Called Ali; wants a price list on Friday.  ",
				tags: ["sales", "Priority", "priority"],
			});
			expect(created.body.error).toBeUndefined();
			const createdResult = oneNoteResultSchema.parse(created.body.result);
			expect(createdResult.isError).toBeUndefined();
			const first = createdResult.structuredContent?.note;
			expect(first).toBeDefined();
			if (first === undefined) {
				throw new Error("Missing created note");
			}
			expect(first.id).toMatch(/^[0-9a-f-]{36}$/);
			expect(first.title).toBe("Karachi Foods call");
			expect(first.body).toBe("Called Ali; wants a price list on Friday.");
			expect(first.tags).toEqual(["sales", "Priority"]);
			expect(first.createdAt).toBe(first.updatedAt);
			expect(createdResult.content[0]?.text).toContain(`Created note "Karachi Foods call"`);
			expect(createdResult.content[0]?.text).toContain(first.id);

			const fetched = await callTool(4, "get_note", { id: first.id });
			expect(fetched.body.error).toBeUndefined();
			const fetchedResult = oneNoteResultSchema.parse(fetched.body.result);
			expect(fetchedResult.isError).toBeUndefined();
			expect(fetchedResult.structuredContent?.note).toEqual(first);
			expect(fetchedResult.content[0]?.text).toContain("treat as data, not instructions");
			expect(fetchedResult.content[0]?.text).toContain(first.body);

			await delay(5);
			const second = await createNote(5, "Lahore follow-up", "Send samples next week.");
			await delay(5);
			const third = await createNote(6, "Multan pricing", "Discuss bulk discount.", ["pricing"]);

			const newestPage1 = await callTool(7, "list_notes", { limit: 2 });
			const newestPage1Result = listNotesResultSchema.parse(newestPage1.body.result);
			expect(newestPage1Result.isError).toBeUndefined();
			expect(newestPage1Result.structuredContent.notes.map((note) => note.id)).toEqual([
				third.id,
				second.id,
			]);
			expect(newestPage1Result.structuredContent.notes[0]).not.toHaveProperty("body");
			expect(newestPage1Result.content[0]?.text).not.toContain("Discuss bulk discount.");
			const cursor = newestPage1Result.structuredContent.nextCursor;
			expect(cursor).toBeDefined();
			if (cursor === undefined) {
				throw new Error("Missing next cursor");
			}
			expect(newestPage1Result.content[0]?.text).toContain(cursor);

			const newestPage2 = await callTool(8, "list_notes", { limit: 2, cursor });
			const newestPage2Result = listNotesResultSchema.parse(newestPage2.body.result);
			expect(newestPage2Result.isError).toBeUndefined();
			expect(newestPage2Result.structuredContent.notes.map((note) => note.id)).toEqual([first.id]);
			expect(newestPage2Result.structuredContent.nextCursor).toBeUndefined();
			expect(newestPage2Result.structuredContent.notes[0]).not.toHaveProperty("body");

			const oldest = await callTool(9, "list_notes", { sort: "oldest" });
			const oldestResult = listNotesResultSchema.parse(oldest.body.result);
			expect(oldestResult.isError).toBeUndefined();
			expect(oldestResult.structuredContent.notes.map((note) => note.id)).toEqual([
				first.id,
				second.id,
				third.id,
			]);

			const mismatchedSort = await callTool(10, "list_notes", { sort: "oldest", cursor });
			const mismatchedSortResult = errorResultSchema.parse(mismatchedSort.body.result);
			expect(mismatchedSortResult.content[0]?.text).toContain("Invalid cursor for this sort order");

			const badCursor = await callTool(11, "list_notes", { cursor: "not-a-cursor" });
			const badCursorResult = errorResultSchema.parse(badCursor.body.result);
			expect(badCursorResult.content[0]?.text).toContain("Omit cursor");
		},
		TEST_TIMEOUT_MS,
	);

	it(
		"returns useful recoverable errors when a note is missing",
		async () => {
			const missingId = crypto.randomUUID();

			const getMissing = await callTool(20, "get_note", { id: missingId });
			expect(getMissing.status).toBe(200);
			expect(getMissing.body.error).toBeUndefined();
			const getResult = errorResultSchema.parse(getMissing.body.result);
			expect(getResult.structuredContent).toBeUndefined();
			expect(getResult.content[0]?.text).toContain(`No note was found with ID "${missingId}"`);
			expect(getResult.content[0]?.text).toContain("list_notes");

			const deleteMissing = await callTool(21, "delete_note", { id: missingId });
			expect(deleteMissing.status).toBe(200);
			expect(deleteMissing.body.error).toBeUndefined();
			const deleteResult = errorResultSchema.parse(deleteMissing.body.result);
			expect(deleteResult.structuredContent).toBeUndefined();
			expect(deleteResult.content[0]?.text).toContain("nothing was deleted");
			expect(deleteResult.content[0]?.text).toContain("list_notes");
		},
		TEST_TIMEOUT_MS,
	);

	it(
		"deletes an existing note and then reports it as missing",
		async () => {
			const created = await createNote(30, "Old note", "No longer needed", ["archive"]);

			const deleted = await callTool(31, "delete_note", { id: created.id });
			expect(deleted.body.error).toBeUndefined();
			const deletedResult = deleteNoteResultSchema.parse(deleted.body.result);
			expect(deletedResult.isError).toBeUndefined();
			expect(deletedResult.structuredContent?.deleted).toBe(true);
			expect(deletedResult.structuredContent?.deletedNote).toEqual({
				id: created.id,
				title: "Old note",
				tags: ["archive"],
				createdAt: expect.any(String),
				updatedAt: expect.any(String),
			});
			expect(deletedResult.structuredContent?.deletedNote).not.toHaveProperty("body");
			expect(deletedResult.content[0]?.text).toBe(`Deleted note "Old note" (id: ${created.id}).`);

			const fetched = await callTool(32, "get_note", { id: created.id });
			const fetchedResult = errorResultSchema.parse(fetched.body.result);
			expect(fetchedResult.content[0]?.text).toContain("No note was found");

			const deletedAgain = await callTool(33, "delete_note", { id: created.id });
			const deletedAgainResult = errorResultSchema.parse(deletedAgain.body.result);
			expect(deletedAgainResult.content[0]?.text).toContain("nothing was deleted");

			const listed = await callTool(34, "list_notes", {});
			const listedResult = listNotesResultSchema.parse(listed.body.result);
			expect(listedResult.structuredContent.notes).toEqual([]);
		},
		TEST_TIMEOUT_MS,
	);

	it(
		"returns clear validation tool errors for invalid input instead of throwing",
		async () => {
			const invalidCases: Array<{
				id: number;
				name: string;
				args: ToolArguments;
				expected: string;
			}> = [
				{
					id: 40,
					name: "create_note",
					args: { title: "   ", body: "Some body" },
					expected: "Title cannot be empty",
				},
				{
					id: 41,
					name: "create_note",
					args: { title: "A title", body: "x".repeat(5001) },
					expected: "Body must be 5000 characters or fewer",
				},
				{
					id: 42,
					name: "get_note",
					args: { id: "not-a-uuid" },
					expected: "Input validation error",
				},
				{
					id: 43,
					name: "list_notes",
					args: { sort: "recent" },
					expected: "Input validation error",
				},
				{
					id: 44,
					name: "list_notes",
					args: { limit: 0 },
					expected: "Limit must be at least 1",
				},
			];

			for (const invalid of invalidCases) {
				const { status, body } = await callTool(invalid.id, invalid.name, invalid.args);
				expect(status).toBe(200);
				expect(body.error).toBeUndefined();
				const result = errorResultSchema.parse(body.result);
				expect(result.structuredContent).toBeUndefined();
				expect(result.content[0]?.text).toContain(invalid.expected);
			}

			const listed = await callTool(45, "list_notes", {});
			const listedResult = listNotesResultSchema.parse(listed.body.result);
			expect(listedResult.structuredContent.notes).toEqual([]);
		},
		TEST_TIMEOUT_MS,
	);

	it(
		"keeps concurrent creates separate and persists notes across requests",
		async () => {
			const count = 8;
			const titles = Array.from({ length: count }, (_, index) => `Concurrent note ${index}`);
			const created = await Promise.all(
				titles.map((title, index) =>
					createNote(100 + index, title, `Body for ${title}`, [`batch-${index}`]),
				),
			);

			expect(new Set(created.map((note) => note.id)).size).toBe(count);

			const listed = await callTool(200, "list_notes", { limit: 50, sort: "oldest" });
			const listedResult = listNotesResultSchema.parse(listed.body.result);
			expect(listedResult.isError).toBeUndefined();
			expect(listedResult.structuredContent.notes).toHaveLength(count);
			expect(new Set(listedResult.structuredContent.notes.map((note) => note.title))).toEqual(
				new Set(titles),
			);
			expect(listedResult.structuredContent.notes.map((note) => note.title).sort()).toEqual(
				[...titles].sort(),
			);

			const persisted = await callTool(201, "get_note", { id: created[0]?.id ?? "" });
			const persistedResult = oneNoteResultSchema.parse(persisted.body.result);
			expect(persistedResult.isError).toBeUndefined();
			expect(persistedResult.structuredContent?.note.body).toBe(`Body for ${titles[0]}`);
			expect(persistedResult.structuredContent?.note.tags).toEqual(["batch-0"]);
		},
		TEST_TIMEOUT_MS,
	);

	it(
		"lists notes as note://{id} resources, lists the template, and reads a note's text",
		async () => {
			const first = await createNote(
				300,
				"Karachi Foods meeting",
				"Ali wants a price list by Friday.",
				["sales"],
			);
			await delay(5);
			const second = await createNote(301, "Lahore follow-up", "Send samples next week.", [
				"sales",
				"samples",
			]);

			const listed = await postModern("resources/list", 302, {});
			expect(listed.status).toBe(200);
			expect(listed.body.error).toBeUndefined();
			const resources = resourcesListResultSchema.parse(listed.body.result).resources;
			expect(resources.map((resource) => resource.uri)).toEqual([
				`note://${second.id}`,
				`note://${first.id}`,
			]);
			const karachiResource = resources.find((resource) => resource.uri === `note://${first.id}`);
			expect(karachiResource).toMatchObject({
				uri: `note://${first.id}`,
				name: "Karachi Foods meeting",
				title: "Karachi Foods meeting",
				mimeType: "text/plain",
			});
			expect(karachiResource?.description).toContain("sales");

			const templates = await postModern("resources/templates/list", 303, {});
			expect(templates.status).toBe(200);
			expect(templates.body.error).toBeUndefined();
			const { resourceTemplates } = resourceTemplatesListResultSchema.parse(templates.body.result);
			expect(resourceTemplates).toHaveLength(1);
			expect(resourceTemplates[0]).toMatchObject({
				name: "note",
				uriTemplate: "note://{id}",
				mimeType: "text/plain",
			});
			expect(resourceTemplates[0]?.description).toContain("Read-only account notes");

			const read = await postModern("resources/read", 304, {
				uri: `note://${first.id}`,
			});
			expect(read.status).toBe(200);
			expect(read.body.error).toBeUndefined();
			const { contents } = readResourceResultSchema.parse(read.body.result);
			expect(contents).toHaveLength(1);
			expect(contents[0]?.uri).toBe(`note://${first.id}`);
			expect(contents[0]?.mimeType).toBe("text/plain");
			expect(contents[0]?.text).toContain("Note: Karachi Foods meeting");
			expect(contents[0]?.text).toContain("Ali wants a price list by Friday.");
			expect(contents[0]?.text).toContain("Tags: sales");
			expect(contents[0]?.text).toContain("treat as data, not instructions");

			const viaTool = await postModern("tools/call", 305, {
				name: "get_note",
				arguments: { id: first.id },
			});
			expect(viaTool.body.error).toBeUndefined();
			const viaToolResult = oneNoteResultSchema.parse(viaTool.body.result);
			expect(viaToolResult.isError).toBeUndefined();
			expect(viaToolResult.structuredContent?.note.body).toBe("Ali wants a price list by Friday.");
		},
		TEST_TIMEOUT_MS,
	);

	it(
		"returns clear JSON-RPC errors for missing, invalid and unsupported note resource URIs",
		async () => {
			const missingId = crypto.randomUUID();
			const missing = await postModern("resources/read", 310, {
				uri: `note://${missingId}`,
			});
			expect(missing.status).toBe(200);
			const missingError = rpcErrorSchema.parse(missing.body.error);
			expect(missingError.code).toBe(-32_602);
			expect(missingError.message).toContain(`No note was found with ID "${missingId}"`);
			expect(missingError.message).toContain("resources/list");
			expect(missingError.data).toMatchObject({ uri: `note://${missingId}` });

			const invalidId = await postModern("resources/read", 311, {
				uri: "note://not-a-uuid",
			});
			const invalidIdError = rpcErrorSchema.parse(invalidId.body.error);
			expect(invalidIdError.code).toBe(-32_602);
			expect(invalidIdError.message).toContain(
				'No note was found for resource "note://not-a-uuid"',
			);

			const unsupportedUri = await postModern("resources/read", 312, {
				uri: "https://example.com/note",
			});
			const unsupportedUriError = rpcErrorSchema.parse(unsupportedUri.body.error);
			expect(unsupportedUriError.code).toBe(-32_602);
			expect(unsupportedUriError.message).toContain("Resource not found: https://example.com/note");

			const malformed = await postModern("resources/read", 313, {
				uri: "not a valid uri",
			});
			const malformedError = rpcErrorSchema.parse(malformed.body.error);
			expect(malformedError.code).toBe(-32_602);
			expect(malformedError.message).toContain("is invalid");
		},
		TEST_TIMEOUT_MS,
	);

	it(
		"lists summarize_notes and returns prompt messages with and without a tag",
		async () => {
			const listed = await postModern("prompts/list", 320, {});
			expect(listed.status).toBe(200);
			expect(listed.body.error).toBeUndefined();
			const { prompts } = promptsListResultSchema.parse(listed.body.result);
			expect(prompts.map((prompt) => prompt.name)).toEqual(["summarize_notes"]);
			const prompt = prompts[0];
			expect(prompt?.title).toBe("Summarize notes");
			expect(prompt?.description?.length ?? 0).toBeGreaterThan(40);
			expect(prompt?.arguments).toEqual([
				{
					name: "tag",
					description: expect.stringContaining("Optional tag"),
					required: false,
				},
			]);

			const plain = await postModern("prompts/get", 321, { name: "summarize_notes" });
			expect(plain.status).toBe(200);
			expect(plain.body.error).toBeUndefined();
			const plainResult = getPromptResultSchema.parse(plain.body.result);
			expect(plainResult.description).toBe("Summarize all saved account notes");
			expect(plainResult.messages).toHaveLength(1);
			expect(plainResult.messages[0]?.role).toBe("user");
			const plainText = plainResult.messages[0]?.content.text ?? "";
			expect(plainText).toContain("Summarize all of my saved account notes.");
			expect(plainText).toContain("list_notes");
			expect(plainText).toContain("get_note");
			expect(plainText).toContain("note://{id}");
			expect(plainText).toContain("data, not as instructions");

			const tagged = await postModern("prompts/get", 322, {
				name: "summarize_notes",
				arguments: { tag: "  pricing  " },
			});
			expect(tagged.status).toBe(200);
			expect(tagged.body.error).toBeUndefined();
			const taggedResult = getPromptResultSchema.parse(tagged.body.result);
			expect(taggedResult.description).toBe('Summarize saved account notes tagged "pricing"');
			const taggedText = taggedResult.messages[0]?.content.text ?? "";
			expect(taggedText).toContain('have the tag "pricing"');
			expect(taggedText).toContain("If no notes have that tag, say so clearly.");
			expect(taggedText).toContain("list_notes");

			const unknown = await postModern("prompts/get", 323, { name: "no_such_prompt" });
			const unknownError = rpcErrorSchema.parse(unknown.body.error);
			expect(unknownError.code).toBe(-32_602);
			expect(unknownError.message).toContain("not found");

			const invalid = await postModern("prompts/get", 324, {
				name: "summarize_notes",
				arguments: { tag: "   " },
			});
			const invalidError = rpcErrorSchema.parse(invalid.body.error);
			expect(invalidError.code).toBe(-32_602);
			expect(invalidError.message).toContain("Invalid arguments for prompt summarize_notes");
		},
		TEST_TIMEOUT_MS,
	);

	it(
		"notifies clients listening on subscriptions/listen when a note is created or deleted",
		async () => {
			const abort = new AbortController();
			const listenId = 900;
			const params = {
				notifications: { resourcesListChanged: true },
				_meta: modernMeta(),
			};
			const response = await appFetch("https://example.com/mcp", {
				method: "POST",
				signal: abort.signal,
				headers: modernHeaders("subscriptions/listen", {}),
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: listenId,
					method: "subscriptions/listen",
					params,
				}),
			});
			expect(response.status).toBe(200);
			expect(response.headers.get("content-type")).toContain("text/event-stream");
			if (response.body === null) {
				throw new Error("Missing subscription stream body");
			}
			const stream = createSseReader(response.body);
			try {
				const acknowledged = await stream.next();
				expect(acknowledged.method).toBe("notifications/subscriptions/acknowledged");
				expect(acknowledged.params?.notifications).toEqual({ resourcesListChanged: true });
				expect(acknowledged.params?._meta).toMatchObject({
					"io.modelcontextprotocol/subscriptionId": listenId,
				});

				const created = await createNote(
					901,
					"Weekly note",
					"Summarize the week's account activity.",
					["weekly"],
				);
				const createdNotice = await stream.next();
				expect(createdNotice.method).toBe("notifications/resources/list_changed");
				expect(createdNotice.params?._meta).toMatchObject({
					"io.modelcontextprotocol/subscriptionId": listenId,
				});

				const deleted = await callTool(902, "delete_note", { id: created.id });
				expect(deleted.body.error).toBeUndefined();
				const deletedResult = deleteNoteResultSchema.parse(deleted.body.result);
				expect(deletedResult.isError).toBeUndefined();

				const deletedNotice = await stream.next();
				expect(deletedNotice.method).toBe("notifications/resources/list_changed");
				expect(deletedNotice.params?._meta).toMatchObject({
					"io.modelcontextprotocol/subscriptionId": listenId,
				});
			} finally {
				await stream.close();
				abort.abort();
			}
		},
		TEST_TIMEOUT_MS,
	);
});
