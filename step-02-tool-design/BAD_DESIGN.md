# Before and after: a bad notes tool vs a good one

This comparison supports Step 02's instruction 6. The bad tool lives in `src/bad-design.ts` and is **not registered** by the server. The good delete tool is registered in `src/index.ts`.

## Side by side

| Aspect       | Bad: `manage_notes` (`src/bad-design.ts`)                                           | Good: `delete_note` (`src/index.ts`)                                                                                              |
| ------------ | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Name         | `manage_notes` says nothing about a single action.                                  | `delete_note` names the exact user task.                                                                                          |
| Description  | None. The model has to guess what the tool does.                                    | Says it permanently deletes one saved note, when to use it, that it cannot be undone, and what to do when the ID is unknown.      |
| Input schema | `{ action?: string, data?: unknown }`: the model can send any action and any shape. | `{ id: UUID }`: only a real note ID is accepted, and invalid input fails early with a clear validation message.                   |
| Annotations  | None, so the host cannot tell it changes data or is destructive.                    | `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: true`, `openWorldHint: false`, so hosts can ask before a delete. |
| Output       | A bare text `"Done"`, with no IDs or data for a widget or follow-up call.           | A short readable text plus structured content `{ deleted: true, deletedNote: … }` that matches an output schema.                  |
| Errors       | Says `"Done"` even when nothing matched.                                            | A recoverable `isError` result says nothing was deleted and suggests `list_notes` to find the right ID.                           |

## Why the good version is called correctly more often

1. **Selection.** The model and clients that load tools on demand search names and descriptions. Words like "delete", "remove", "note" and "permanently" in `delete_note` match a user's request ("delete the Karachi Foods note"); `manage_notes` matches almost anything and tells the model nothing.
2. **Correct arguments.** A tight schema has one obvious field, `id`, with its format and meaning described. `manage_notes` leaves the model to invent both an `action` value and the shape of `data`.
3. **Safe permission handling.** `destructiveHint: true` lets Claude and ChatGPT warn or ask before running the call. Without annotations, the host may let a destructive action look as harmless as a list request.
4. **Recovery.** When the ID is wrong, the good tool returns an actionable error that tells the model to call `list_notes`; the bad tool falsely reports success, so the model tells the user the note was deleted when it was not.
5. **Reuse of the result.** Structured output with a schema lets the client and the model rely on the same IDs and fields without parsing prose.
