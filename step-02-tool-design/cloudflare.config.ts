import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-02",
		compatibilityDate: "2026-12-21",
		entrypoint,
		env: {
			NOTES: bindings.kv({ id: "ff3076ac3d5542648a9ccffdd6131948" }),
		},
	},
});
