import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Deliberately bad teaching example. Do NOT register this in src/index.ts.
// It has a vague name, a loose schema, no description, no annotations and no structured output.

const vagueInput = z.object({
	action: z.string().optional(),
	data: z.unknown().optional(),
});

export function registerBadNoteTool(server: McpServer) {
	server.registerTool(
		"manage_notes",
		{
			inputSchema: vagueInput,
		},
		async () => ({
			content: [{ type: "text", text: "Done" }],
		}),
	);
}
