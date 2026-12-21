import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

const SERVER_NAME = "learn-mcp-step-01";
const SERVER_VERSION = "1.0.0";

const greetInput = z.object({
	name: z
		.string()
		.trim()
		.min(1, "Name cannot be empty.")
		.max(100, "Name must be 100 characters or fewer.")
		.describe("The name of the person to greet."),
});

const greetOutput = z.object({
	greeting: z.string().describe("A friendly greeting that includes the person's name."),
});

const getTimeInput = z.object({
	timezone: z
		.string()
		.trim()
		.min(1, "Time zone cannot be empty.")
		.max(64, "Time zone must be 64 characters or fewer.")
		.optional()
		.describe(
			"An IANA time zone name, such as Asia/Karachi or Europe/London. Defaults to UTC when omitted.",
		),
});

const getTimeOutput = z.object({
	timezone: z.string().describe("The IANA time zone used to format the time."),
	iso: z.string().describe("The current time as an ISO 8601 timestamp in UTC."),
	local: z.string().describe("The current time formatted for the requested time zone."),
});

function createServer() {
	const server = new McpServer({
		name: SERVER_NAME,
		version: SERVER_VERSION,
	});

	server.registerTool(
		"greet",
		{
			title: "Greet a person",
			description:
				"Return a short friendly greeting for a named person. Use it when the user asks to greet someone or wants a hello message. Do not use it for time or date questions.",
			inputSchema: greetInput,
			outputSchema: greetOutput,
			annotations: { readOnlyHint: true, openWorldHint: false },
		},
		async ({ name }) => {
			const greeting = `Hello, ${name}! Welcome aboard.`;
			return {
				content: [{ type: "text", text: greeting }],
				structuredContent: { greeting },
			};
		},
	);

	server.registerTool(
		"get_time",
		{
			title: "Get the current time",
			description:
				"Return the current date and time in an IANA time zone, such as Asia/Karachi or Europe/London, defaulting to UTC. Use it for any question about the current time or date in a place, for example 'what time is it in Lahore?'.",
			inputSchema: getTimeInput,
			outputSchema: getTimeOutput,
			annotations: { readOnlyHint: true, openWorldHint: false },
		},
		async ({ timezone }) => {
			const zone = timezone ?? "UTC";
			const now = new Date();

			let formatter: Intl.DateTimeFormat;
			try {
				formatter = new Intl.DateTimeFormat("en-GB", {
					timeZone: zone,
					dateStyle: "full",
					timeStyle: "long",
				});
			} catch {
				// A bad time zone is a recoverable input mistake, so tell the model how to retry.
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Unknown time zone "${zone}". Use an IANA time zone name such as "Europe/London" or "Asia/Karachi", or omit it for UTC.`,
						},
					],
				};
			}

			const result = {
				timezone: zone,
				iso: now.toISOString(),
				local: formatter.format(now),
			};
			return {
				content: [{ type: "text", text: `${result.local} (${result.iso}) in ${zone}` }],
				structuredContent: result,
			};
		},
	);

	return server;
}

// Built once per isolate; the factory gives every request its own server, so no request state is shared.
const handler = createMcpHandler(createServer, { route: "/mcp" });

export default {
	fetch(request, env, ctx) {
		return handler(request, env, ctx);
	},
} satisfies ExportedHandler;
