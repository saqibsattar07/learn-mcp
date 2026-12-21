import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

// The first request in a fresh Worker isolate compiles the SDK and its schemas, so allow warm-up time.
const TEST_TIMEOUT_MS = 30_000;

const rpcEnvelopeSchema = z.object({
	jsonrpc: z.literal("2.0"),
	id: z.number(),
	result: z.unknown().optional(),
	error: z.object({ code: z.number(), message: z.string() }).optional(),
});

const toolSummarySchema = z.object({
	name: z.string(),
	description: z.string().optional(),
	inputSchema: z
		.object({
			type: z.string().optional(),
			required: z.array(z.string()).optional(),
			properties: z.object({ timezone: z.unknown() }).partial().optional(),
		})
		.loose(),
	annotations: z.object({ readOnlyHint: z.boolean().optional() }).optional(),
});

const toolsListResultSchema = z.object({
	tools: z.array(toolSummarySchema),
});

const textContentSchema = z.object({ type: z.string(), text: z.string() });

const greetResultSchema = z.object({
	content: z.array(textContentSchema),
	structuredContent: z.object({ greeting: z.string() }).optional(),
	isError: z.boolean().optional(),
});

const getTimeResultSchema = z.object({
	content: z.array(textContentSchema),
	structuredContent: z
		.object({ timezone: z.string(), iso: z.string(), local: z.string() })
		.optional(),
	isError: z.boolean().optional(),
});

async function post(
	body: object,
): Promise<{ status: number; body: z.infer<typeof rpcEnvelopeSchema> }> {
	const response = await exports.default.fetch("https://example.com/mcp", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
		},
		body: JSON.stringify(body),
	});
	const contentType = response.headers.get("content-type") ?? "";
	const envelope = contentType.includes("text/event-stream")
		? rpcEnvelopeSchema.parse(JSON.parse(extractEventStreamData(await response.text())))
		: rpcEnvelopeSchema.parse(await response.json());
	return { status: response.status, body: envelope };
}

function extractEventStreamData(text: string): string {
	return text
		.split("\n")
		.filter((line) => line.startsWith("data:"))
		.map((line) => line.slice("data:".length).trimStart())
		.join("\n");
}

type ToolArguments = { name: string } | { timezone?: string } | Record<never, never>;

function callTool(id: number, name: string, args: ToolArguments) {
	return post({
		jsonrpc: "2.0",
		id,
		method: "tools/call",
		params: { name, arguments: args },
	});
}

describe("learn-mcp-step-01 server", () => {
	it(
		"lists greet and get_time with descriptions, schemas and read-only annotations",
		async () => {
			const { status, body } = await post({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/list",
				params: {},
			});

			expect(status).toBe(200);
			const { tools } = toolsListResultSchema.parse(body.result);
			expect(tools.map((tool) => tool.name)).toEqual(["greet", "get_time"]);

			const greet = tools.find((tool) => tool.name === "greet");
			expect(greet?.description).toContain("greeting");
			expect(greet?.inputSchema.required).toEqual(["name"]);
			expect(greet?.annotations?.readOnlyHint).toBe(true);

			const getTime = tools.find((tool) => tool.name === "get_time");
			expect(getTime?.description).toContain("time zone");
			expect(getTime?.inputSchema.required).toBeUndefined();
			expect(getTime?.inputSchema.properties).toHaveProperty("timezone");
			expect(getTime?.annotations?.readOnlyHint).toBe(true);
		},
		TEST_TIMEOUT_MS,
	);

	it(
		"greets the requested name with text and structured content",
		async () => {
			const { status, body } = await callTool(2, "greet", { name: "Ada" });

			expect(status).toBe(200);
			expect(body.error).toBeUndefined();
			const result = greetResultSchema.parse(body.result);
			expect(result.isError).toBeUndefined();
			expect(result.structuredContent).toEqual({
				greeting: "Hello, Ada! Welcome aboard.",
			});
			expect(result.content[0]?.text).toBe("Hello, Ada! Welcome aboard.");
		},
		TEST_TIMEOUT_MS,
	);

	it(
		"defaults get_time to UTC",
		async () => {
			const { body } = await callTool(3, "get_time", {});
			const result = getTimeResultSchema.parse(body.result);

			expect(result.isError).toBeUndefined();
			expect(result.structuredContent?.timezone).toBe("UTC");
			expect(Number.isNaN(Date.parse(result.structuredContent?.iso ?? ""))).toBe(false);
			expect(result.structuredContent?.local).toContain("UTC");
		},
		TEST_TIMEOUT_MS,
	);

	it(
		"returns the time in a requested IANA time zone",
		async () => {
			const { body } = await callTool(4, "get_time", { timezone: "Asia/Karachi" });
			const result = getTimeResultSchema.parse(body.result);

			expect(result.isError).toBeUndefined();
			expect(result.structuredContent?.timezone).toBe("Asia/Karachi");
			expect(result.structuredContent?.local).toContain("GMT+5");
		},
		TEST_TIMEOUT_MS,
	);

	it(
		"returns a recoverable error for an invalid time zone",
		async () => {
			const { body } = await callTool(5, "get_time", { timezone: "Mars/Olympus_Mons" });
			const result = getTimeResultSchema.parse(body.result);

			expect(result.isError).toBe(true);
			expect(result.structuredContent).toBeUndefined();
			expect(result.content[0]?.text).toContain("Unknown time zone");
			expect(result.content[0]?.text).toContain("Asia/Karachi");
		},
		TEST_TIMEOUT_MS,
	);

	it(
		"keeps 20 concurrent greet calls separate",
		async () => {
			const names = Array.from(
				{ length: 20 },
				(_, index) => `Guest${String(index).padStart(2, "0")}`,
			);

			const responses = await Promise.all(
				names.map((name, index) => callTool(100 + index, "greet", { name })),
			);

			responses.forEach(({ status, body }, index) => {
				expect(status).toBe(200);
				expect(body.id).toBe(100 + index);
				const result = greetResultSchema.parse(body.result);
				expect(result.isError).toBeUndefined();
				expect(result.structuredContent).toEqual({
					greeting: `Hello, ${names[index]}! Welcome aboard.`,
				});
				expect(result.content[0]?.text).toBe(`Hello, ${names[index]}! Welcome aboard.`);
			});
		},
		TEST_TIMEOUT_MS,
	);
});
