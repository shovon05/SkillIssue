# Efficient agy-fast Tool Routing

Use the Zed-forwarded MCP server named `agy-fast` automatically when its tools are more efficient than native tools.

- `batch_search`: 2+ searches or combined search and read-only Git queries.
- `quick_outline`: mapping unknown large files or multiple large files.
- `read_slices`: combining outlines with targeted code sections.
- `apply_edits`: multiple files, multiple hunks, or edits requiring immediate verification.
- `run_checks`: 2+ independent build, lint, test, or diagnostic commands.

Prefer native tools for simple single-file reads, small edits, and individual shell commands.

Never invoke `agy-fast` unnecessarily.
Never claim a tool was used unless it was actually invoked.
Use the server name `agy-fast` in Zed ACP sessions (distinct from the native Antigravity plugin server `agy-fast_fast`).
