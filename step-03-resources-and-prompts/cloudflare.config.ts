import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-03",
		compatibilityDate: "2026-12-22",
		entrypoint,
		env: {
			NOTES: bindings.kv({ id: "71ab5ea7643a4f7f96acb2b2e6c5ca6f" }),
		},
	},
});
