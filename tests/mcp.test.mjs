import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const MCP_SERVER_PATH = path.join(REPO_ROOT, "plugins", "agy-fast", "dist", "mcp-server.mjs");

test("standalone agy-fast MCP server completes initialize & tools/list cleanly with zero stdout noise", () => {
  const requests = [
    JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "skillissue-test", version: "1.0.0" },
      },
    }),
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
  ].join("\n") + "\n";

  const res = spawnSync(process.execPath, [MCP_SERVER_PATH], {
    cwd: REPO_ROOT,
    input: requests,
    encoding: "utf8",
    timeout: 15_000,
  });

  assert.equal(res.status, 0, `MCP server exited ${res.status}: ${res.stderr}`);
  assert.equal(res.stderr.trim(), "", `Expected empty stderr on clean handshake, got: ${res.stderr}`);

  const lines = res.stdout.trim().split(/\r?\n/).filter(Boolean);
  assert.equal(lines.length, 2, `Expected exactly 2 JSON-RPC responses on stdout, got ${lines.length}:\n${res.stdout}`);

  const initResp = JSON.parse(lines[0]);
  assert.equal(initResp.id, 1);
  assert.equal(initResp.result.serverInfo.name, "agy-fast");
  assert.equal(initResp.result.serverInfo.version, "0.3.4");

  const listResp = JSON.parse(lines[1]);
  assert.equal(listResp.id, 2);
  const tools = listResp.result.tools;
  const toolNames = tools.map((t) => t.name).sort();
  assert.deepEqual(toolNames, [
    "apply_edits",
    "batch_search",
    "quick_outline",
    "read_slices",
    "run_checks",
  ]);

  // Verify schema shapes match documentation
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  assert.ok(byName.batch_search.inputSchema.properties.queries);
  assert.ok(byName.quick_outline.inputSchema.properties.paths);
  assert.ok(byName.read_slices.inputSchema.properties.lineRanges);
  assert.ok(byName.read_slices.inputSchema.properties.slices);
  assert.ok(byName.apply_edits.inputSchema.properties.edits);
  assert.ok(byName.run_checks.inputSchema.properties.commands);
});

test("agy-fast MCP server writes CLI errors to stderr and nothing to stdout", () => {
  const res = spawnSync(process.execPath, [MCP_SERVER_PATH, "--unknown-flag-for-test"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 10_000,
  });

  assert.notEqual(res.status, 0);
  assert.equal(res.stdout, "");
  assert.match(res.stderr, /Error:/);
});
