import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { WebSocket } from "ws";

const entrypoint = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const sdkRequire = createRequire(import.meta.resolve("@modelcontextprotocol/sdk/validation/ajv"));
const Ajv = sdkRequire("ajv");
const requestOptions = { timeout: 5_000 };
const fileKey = "unsaved-integration";
const restKey = "IntegrationFixture";
const fileName = "Integration Fixture";
const nodeId = "12:34";

async function allocatePort() {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  await new Promise((resolve, reject) =>
    probe.close((error) => (error ? reject(error) : resolve()))
  );
  assert.ok(port !== 1994 && port !== 1995);
  return port;
}

async function connectMcp(t, port, directory, role) {
  const client = new Client({ name: "figma-integration-test", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", join(directory, "mock-rest.mjs"), entrypoint],
    cwd: directory,
    stderr: "pipe",
    env: {
      FIGMA_BRIDGE_HOST: "127.0.0.1",
      FIGMA_BRIDGE_PORT: String(port),
      FIGMA_BRIDGE_ENABLE_RUN_SCRIPT: "0",
      FIGMA_PAT: "synthetic-integration-fixture",
      FIGMA_MCP_BINDINGS_PATH: join(directory, "bindings.json"),
    },
  });
  let diagnostics = "";
  transport.stderr.setEncoding("utf8").on("data", (chunk) => (diagnostics += chunk));
  t.after(() => client.close());
  await client.connect(transport, requestOptions);
  assert.equal(client.getServerVersion()?.name, "figma-bridge");
  assert.ok(client.getServerCapabilities()?.tools);
  assert.ok(diagnostics.includes(`Starting MCP server (role: ${role})`), diagnostics);
  return client;
}

async function callTool(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args }, undefined, requestOptions);
  assert.notEqual(result.isError, true, `${name}: ${JSON.stringify(result)}`);
  assert.equal(result.content[0]?.type, "text");
  return JSON.parse(result.content[0].text);
}

async function mockRest(directory, port) {
  // Only election and follower RPC may use the real network. REST requests must
  // match the synthetic fixtures even on machines with a configured Figma PAT.
  await writeFile(
    join(directory, "mock-rest.mjs"),
    [
      'import assert from "node:assert/strict";',
      "const realFetch = globalThis.fetch;",
      "globalThis.fetch = async (input, init) => {",
      "  const url = new URL(input);",
      `  if (url.origin === "http://localhost:${port}") return realFetch(input, init);`,
      '  assert.equal(url.origin, "https://api.figma.com");',
      '  assert.equal(new Headers(init.headers).get("X-Figma-Token"), "synthetic-integration-fixture");',
      `  if (url.pathname === "/v1/files/${restKey}/meta") return Response.json({ file: { name: "${fileName}" } });`,
      `  if (url.pathname === "/v1/files/${restKey}/comments") return Response.json({ comments: [] });`,
      "  assert.fail(`Unexpected REST request: ${url.pathname}`);",
      "};",
    ].join("\n")
  );
}

function startPlugin(t, port, responses) {
  const params = new URLSearchParams({ fileKey, fileName });
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?${params}`, { handshakeTimeout: 5_000 });
  const requests = [];
  socket.on("message", (message) => {
    const { requestId, ...request } = JSON.parse(message.toString());
    requests.push(request);
    const data = responses.get(request.type);
    socket.send(JSON.stringify({ requestId, data, ...(data ? {} : { error: "Unexpected tool" }) }));
  });
  t.after(() => socket.terminate());
  return { socket, requests };
}

test(
  "built MCP bridge: 98 tool schemas, WebSocket and follower RPC round-trips",
  { timeout: 20_000 },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), "figma-integration-"));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const port = await allocatePort();
    await mockRest(directory, port);
    const leader = await connectMcp(t, port, directory, "LEADER");

    const { tools, nextCursor } = await leader.listTools(undefined, requestOptions);
    assert.equal(nextCursor, undefined);
    assert.equal(tools.length, 98);
    assert.equal(new Set(tools.map(({ name }) => name)).size, 98);
    assert.ok(!tools.some(({ name }) => name === "run_script"));
    const ajv = new Ajv({ strict: false, validateFormats: false });
    for (const { name, inputSchema } of tools) {
      assert.equal(inputSchema.type, "object", name);
      assert.doesNotThrow(() => ajv.compile(inputSchema), `${name}: invalid inputSchema`);
    }

    const document = { id: "0:1", type: "PAGE", name: "Fixture Page" };
    const css = { nodeId, css: { display: "flex" } };
    const reorder = { nodeId, previousIndex: 0, index: 2 };
    const { socket, requests } = startPlugin(
      t,
      port,
      new Map([
        ["get_document", document],
        ["get_node_css", css],
        ["reorder_node", reorder],
      ])
    );
    await once(socket, "open");
    assert.deepEqual(await callTool(leader, "list_files"), [{ fileKey, fileName }]);
    assert.deepEqual(await callTool(leader, "get_document", { fileKey }), document);
    assert.deepEqual(await callTool(leader, "get_node_css", { fileKey, nodeId }), css);
    assert.deepEqual(
      await callTool(leader, "reorder_node", { fileKey, nodeId, position: "front" }),
      reorder
    );
    assert.deepEqual(requests, [
      { type: "get_document" },
      { type: "get_node_css", params: { nodeId } },
      { type: "reorder_node", params: { nodeId, position: "front" } },
    ]);

    const fileUrl = `https://www.figma.com/design/${restKey}/Integration`;
    const bound = await callTool(leader, "bind_file_url", { sessionFileKey: fileKey, fileUrl });
    assert.equal(bound.sessionFileKey, fileKey);
    assert.equal(bound.binding.restFileKey, restKey);
    assert.equal(bound.validated, true);
    const follower = await connectMcp(t, port, directory, "FOLLOWER");
    assert.deepEqual(await callTool(follower, "get_comments", { fileKey }), {
      fileKey: restKey,
      threads: [],
      summary: { total: 0, unresolved: 0, resolved: 0 },
    });
    assert.deepEqual(
      await callTool(follower, "reorder_node", { fileKey, nodeId, index: 2 }),
      reorder
    );
    assert.deepEqual(requests[3], { type: "reorder_node", params: { nodeId, index: 2 } });
    const invalid = await fetch(`http://127.0.0.1:${port}/rpc`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tool: "reorder_node",
        fileKey,
        params: { nodeId, position: "front", index: 2 },
      }),
      signal: AbortSignal.timeout(5_000),
    });
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).error, /exactly one of position or index/);
    assert.equal(requests.length, 4, "invalid /rpc payload must not reach the plugin");
  }
);
