import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, beforeEach, mock, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  extractFigmaFileKey,
  listFileBindings,
  removeFileBinding,
  resolveRestFileKey,
  saveFileBinding,
} from "../../dist/rest/bindings.js";
import {
  getCommentReactions,
  getComments,
  groupCommentsIntoThreads,
} from "../../dist/rest/client.js";
import { applyFigmaAuth, hasFigmaPat } from "../../dist/rest/env.js";
import { registerRestTools } from "../../dist/rest/tools.js";

const temp = await mkdtemp(join(tmpdir(), "figma-rest-test-"));
const settings = [
  "FIGMA_PAT",
  "FIGMA_TOKEN",
  "FIGMA_API_TOKEN",
  "FIGMA_MCP_ENV_FILE",
  "FIGMA_MCP_BINDINGS_PATH",
  "HOME",
  "USERPROFILE",
];
const previous = new Map(settings.map((name) => [name, process.env[name]]));
const PAT = "synthetic-PAT-not-a-real-secret";
const home = join(temp, "home");
let counter = 0;
let store;

beforeEach(() => {
  for (const name of settings) delete process.env[name];
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.FIGMA_PAT = PAT;
  store = join(temp, `case-${++counter}`, "bindings.json");
  process.env.FIGMA_MCP_BINDINGS_PATH = store;
  mock.method(globalThis, "fetch", () => {
    throw new Error("Unexpected fetch in offline test");
  });
});

after(() => {
  for (const [name, value] of previous) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  return rm(temp, { recursive: true, force: true });
});

function fetchUsing(fn) {
  const fetchMock = globalThis.fetch.mock;
  fetchMock.mockImplementation(fn);
  return fetchMock;
}

const restKey = "FigmaFile123";
const unsaved = "unsaved-session123";
const url = `https://www.figma.com/design/${restKey}/Title?node-id=1-2&share=ignore`;
const user = { id: "user", handle: "Reviewer" };
const createdAt = "2026-01-01T00:00:00.000Z";
const bridge = (fileKey = unsaved) => ({
  listConnectedFiles: () => [{ fileKey, fileName: "Design" }],
  send: () => {
    throw new Error("Local discovery must not call RPC");
  },
});
const asComment = (id, extra = {}) => ({
  id,
  file_key: restKey,
  user,
  message: "Fixture",
  created_at: createdAt,
  resolved_at: null,
  client_meta: null,
  reactions: [],
  ...extra,
});

async function connectMcp(t, node = bridge()) {
  const server = new McpServer({ name: "rest-test", version: "1.0.0" });
  registerRestTools(server, node);
  const client = new Client({ name: "offline-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  t.after(async () => {
    await client.close();
    await server.close();
  });
  return client;
}

async function toolCall(client, name, args) {
  const output = await client.callTool({ name, arguments: args });
  return output.isError ? output : JSON.parse(output.content[0].text);
}

async function withoutPat(run) {
  delete process.env.FIGMA_PAT;
  // Exercise absence without using a developer’s home config. The default repo .env
  // may legitimately exist, so inspect absence in an isolated import layout.
  const { execFileSync } = await import("node:child_process");
  const path = join(dirname(store), "isolated", "server", "dist", "rest");
  await mkdir(path, { recursive: true });
  for (const file of ["env.js", "client.js"]) {
    await writeFile(
      join(path, file),
      await readFile(new URL(`../../dist/rest/${file}`, import.meta.url))
    );
  }
  const zodUrl = import.meta.resolve("zod");
  const clientPath = join(path, "client.js");
  const clientCode = await readFile(clientPath, "utf8");
  await writeFile(clientPath, clientCode.replace('from "zod"', `from ${JSON.stringify(zodUrl)}`));
  const { pathToFileURL } = await import("node:url");
  const envUrl = pathToFileURL(join(path, "env.js")).href;
  const clientUrl = pathToFileURL(clientPath).href;
  const script = `import assert from "node:assert/strict";
    const env = await import(${JSON.stringify(envUrl)});
    const client = await import(${JSON.stringify(clientUrl)});
    await (${run.toString()})(assert, env, client);`;
  execFileSync(process.execPath, ["--input-type=module", "--eval", script], { env: process.env });
}

// Build the server first: npm run build --workspace server
test("extracts all Figma file URL formats, a bare key, and branch links", () => {
  for (const type of ["file", "design", "board", "slides", "proto", "make", "buzz"]) {
    assert.equal(
      extractFigmaFileKey(`https://www.figma.com/${type}/${restKey}/A?node-id=1-2#x`),
      restKey
    );
  }
  assert.equal(extractFigmaFileKey(` ${restKey} `), restKey);
  assert.equal(extractFigmaFileKey(`figma.com/file/${restKey}`), restKey);
  assert.equal(
    extractFigmaFileKey(`https://www.figma.com/design/${restKey}/branch/Branch123/A`),
    "Branch123"
  );
  assert.equal(
    extractFigmaFileKey(`https://figma.com/file/${restKey}/Title/branch/Branch123`),
    "Branch123"
  );
  for (const bad of [
    "https://www.figma.com.evil.test/design/ABC",
    "https://attacker@www.figma.com/file/ABC",
    "https://figma.com/community/file/ABC",
    "https://figma.com/file/",
    "javascript://figma.com/file/ABC",
    "https://figma.com/file/%2Fnot-a-key",
    unsaved,
    "https://not-figma.test/file/ABC",
  ])
    assert.throws(() => extractFigmaFileKey(bad), /Figma.*Copy link/);
});

test("persists owner-private bindings and resolves leader, follower and offline targets", async () => {
  const binding = { restFileKey: restKey, fileName: "Name", boundAt: createdAt, url };
  await Promise.all([saveFileBinding(unsaved, binding), saveFileBinding("Other", binding)]);
  const onDisk = JSON.parse(await readFile(store, "utf8"));
  assert.deepEqual(onDisk, { [unsaved]: binding, Other: binding });
  assert.deepEqual(await listFileBindings(), onDisk);
  if (process.platform !== "win32") {
    assert.equal((await stat(dirname(store))).mode & 0o777, 0o700);
    assert.equal((await stat(store)).mode & 0o777, 0o600);
  }
  assert.deepEqual(await readdir(dirname(store)), ["bindings.json"]);
  assert.equal(
    await resolveRestFileKey({ node: bridge(), fileUrl: url, fileKey: "Other" }),
    restKey
  );
  assert.equal(await resolveRestFileKey({ node: bridge(), fileKey: "Direct99" }), "Direct99");
  assert.equal(await resolveRestFileKey({ node: bridge(), fileKey: "Other" }), restKey);
  assert.equal(await resolveRestFileKey({ node: bridge(), fileKey: unsaved }), restKey);
  assert.equal(await resolveRestFileKey({ node: bridge() }), restKey);
  assert.equal(await resolveRestFileKey({ node: bridge("Real123") }), "Real123");
  const follower = {
    listConnectedFiles: () => undefined,
    send: async (type) => {
      assert.equal(type, "list_files");
      return { type, data: [{ fileKey: "Follower456", fileName: "Design" }] };
    },
  };
  assert.equal(await resolveRestFileKey({ node: follower }), "Follower456");
  assert.equal(await removeFileBinding(unsaved), true);
  assert.equal(await removeFileBinding(unsaved), false);
  await assert.rejects(resolveRestFileKey({ node: bridge() }), /bind_file_url.*Copy link/);
  await assert.rejects(
    resolveRestFileKey({ node: bridge("Real123"), fileKey: unsaved }),
    /bind_file_url/
  );
  const ambiguous = {
    listConnectedFiles: () => [
      { fileKey: "Other", fileName: "One" },
      { fileKey: "Real123", fileName: "Two" },
    ],
  };
  await assert.rejects(resolveRestFileKey({ node: ambiguous }), /list_files/);
  const corrupt = "invalid data that must not be overwritten";
  await writeFile(store, corrupt);
  await assert.rejects(saveFileBinding(unsaved, binding), /bindings.json is invalid/);
  assert.equal(await readFile(store, "utf8"), corrupt);
});

test("groups roots and replies in API order and filters root state and node anchors", () => {
  const reply = asComment("reply", { parent_id: "root" });
  const root = asComment("root", { client_meta: { node_id: "1:2", node_offset: { x: 2, y: 1 } } });
  const resolved = asComment("resolved", { resolved_at: createdAt });
  const orphan = asComment("orphan", { parent_id: "missing" });
  const comments = [reply, resolved, root, orphan];
  const all = groupCommentsIntoThreads(comments);
  assert.deepEqual(
    all.map(({ id }) => id),
    ["resolved", "root"]
  );
  assert.deepEqual(all[1].replies, [reply]);
  assert.deepEqual(groupCommentsIntoThreads(comments, { onlyUnresolved: true }), [all[1]]);
  assert.deepEqual(groupCommentsIntoThreads(comments, { includeResolved: false }), [all[1]]);
  assert.deepEqual(groupCommentsIntoThreads(comments, { nodeId: "1-2" }), [all[1]]);
  assert.deepEqual(groupCommentsIntoThreads(comments, { nodeId: "2:1" }), []);
  assert.equal("replies" in root, false);
});

test("registers exactly eight MCP tools; binds, lists and unbinds a selected session", async (t) => {
  const client = await connectMcp(t);
  assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name).sort(), [
    "add_comment_reaction",
    "bind_file_url",
    "delete_comment",
    "get_comments",
    "get_file_versions",
    "post_comment",
    "remove_comment_reaction",
    "reply_comment",
  ]);
  const f = fetchUsing((address, request) => {
    assert.equal(address, `https://api.figma.com/v1/files/${restKey}/meta`);
    assert.equal(request.headers.get("X-Figma-Token"), PAT);
    assert.equal(request.headers.get("Accept"), "application/json");
    assert.equal(request.redirect, "error");
    assert.ok(request.signal instanceof AbortSignal);
    return Response.json({ file: { name: "Named in Figma" } });
  });
  const bound = await toolCall(client, "bind_file_url", { fileUrl: url });
  assert.equal(bound.validated, true);
  assert.equal(bound.sessionFileKey, unsaved);
  assert.equal(bound.binding.url, url.split("?")[0]);
  assert.equal(bound.binding.fileName, "Named in Figma");
  assert.deepEqual(await toolCall(client, "bind_file_url", { action: "list" }), {
    bindings: { [unsaved]: bound.binding },
  });
  assert.equal(
    (await toolCall(client, "bind_file_url", { action: "unbind", sessionFileKey: unsaved }))
      .removed,
    true
  );
  assert.equal(f.callCount(), 1);
});

test("replies with fixed and not_fixed and reacts on the root without an extra GET", async (t) => {
  const client = await connectMcp(t, bridge(restKey));
  const calls = [];
  fetchUsing((address, init) => {
    const body = JSON.parse(init.body);
    calls.push([init.method, new URL(address).pathname, body]);
    if (address.endsWith("/reactions")) return new Response(null, { status: 204 });
    return Response.json(asComment("reply", { message: body.message, parent_id: body.comment_id }));
  });
  const fixed = await toolCall(client, "reply_comment", {
    commentId: "root",
    status: "fixed",
    message: "Готово",
  });
  const notFixed = await toolCall(client, "reply_comment", {
    commentId: "root",
    status: "not_fixed",
    message: "[Не исправлено] Нужны данные",
  });
  const question = await toolCall(client, "reply_comment", {
    commentId: "root",
    status: "question",
    message: "Как повторить?",
  });
  const inProgress = await toolCall(client, "reply_comment", {
    commentId: "root",
    status: "in_progress",
    message: "В процессе",
    addReaction: false,
  });
  const base = `/v1/files/${restKey}/comments`;
  assert.deepEqual(calls, [
    ["POST", base, { message: "[Исправлено] Готово", comment_id: "root" }],
    ["POST", `${base}/root/reactions`, { emoji: ":white_check_mark:" }],
    ["POST", base, { message: "[Не исправлено] Нужны данные", comment_id: "root" }],
    ["POST", `${base}/root/reactions`, { emoji: ":x:" }],
    ["POST", base, { message: "[Вопрос] Как повторить?", comment_id: "root" }],
    ["POST", base, { message: "[В работе] В процессе", comment_id: "root" }],
  ]);
  assert.equal(
    fixed.nativeResolveNote,
    "Figma public REST API does not support resolving threads; mark resolved in Figma UI when ready."
  );
  assert.deepEqual(fixed.reaction, { emoji: ":white_check_mark:", added: true });
  assert.deepEqual(notFixed.reaction, { emoji: ":x:", added: true });
  assert.equal(question.reaction, undefined);
  assert.equal(inProgress.reaction, undefined);
});

test("reports partial success when only the reaction fails", async (t) => {
  const client = await connectMcp(t, bridge(restKey));
  const f = fetchUsing((address) =>
    address.endsWith("/reactions")
      ? new Response(PAT, { status: 429, headers: { "Retry-After": "17" } })
      : Response.json(asComment("posted", { parent_id: "root" }))
  );
  const result = await toolCall(client, "reply_comment", {
    commentId: "root",
    message: "Yes",
    status: "in_progress",
  });
  assert.equal(result.comment.id, "posted");
  assert.equal(result.reaction.added, false);
  assert.equal(result.reaction.emoji, ":eyes:");
  assert.match(result.reaction.warning, /do not retry.*Retry in 17 seconds/);
  assert.doesNotMatch(result.reaction.warning, new RegExp(PAT));
  assert.equal(f.callCount(), 2);
});

test("pins comments, applies reaction aliases, requires confirm, and limits versions", async (t) => {
  const client = await connectMcp(t, bridge("ActionsFile"));
  const version = { id: "version", label: null, description: null, created_at: createdAt, user };
  const fetches = [];
  const f = fetchUsing((address, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    fetches.push([init.method, new URL(address), body]);
    if (new URL(address).pathname.endsWith("/versions")) {
      return Response.json({ versions: [version], pagination: { next_page: "next" } });
    }
    if (address.endsWith("/comments")) return Response.json(asComment("new", body));
    return new Response(null, { status: 204 });
  });
  const comment = await toolCall(client, "post_comment", { message: "Pin", nodeId: "1-2", y: 8 });
  assert.deepEqual(comment.comment.client_meta, { node_id: "1:2", node_offset: { x: 0, y: 8 } });
  assert.equal(
    (await toolCall(client, "add_comment_reaction", { commentId: "abc/def", emoji: "thumbsup" }))
      .emoji,
    ":+1:"
  );
  assert.equal(fetches[1][1].pathname, "/v1/files/ActionsFile/comments/abc%2Fdef/reactions");
  assert.deepEqual(fetches[1][2], { emoji: ":+1:" });
  assert.equal(
    (await toolCall(client, "remove_comment_reaction", { commentId: "root", emoji: "check" }))
      .removed,
    true
  );
  assert.equal(fetches[2][1].searchParams.get("emoji"), ":white_check_mark:");
  assert.equal(
    (await toolCall(client, "delete_comment", { commentId: "root", confirm: false })).isError,
    true
  );
  assert.equal(f.callCount(), 3);
  assert.equal(
    (await toolCall(client, "delete_comment", { commentId: "root", confirm: true })).deleted,
    true
  );
  assert.deepEqual((await toolCall(client, "get_file_versions", { limit: 1 })).versions, [version]);
  assert.equal(fetches[4][1].searchParams.get("page_size"), "1");
  assert.equal((await toolCall(client, "get_file_versions", { limit: 51 })).isError, true);
  assert.equal(f.callCount(), 5);
});

test("deduplicates reads, honors forceRefresh, invalidates writes and partitions cache by PAT", async (t) => {
  const key = "CacheFile";
  const client = await connectMcp(t, bridge(key));
  const f = fetchUsing((address, init) => {
    if (init.method === "POST") return new Response(null, { status: 204 });
    if (new URL(address).pathname.endsWith("/reactions")) {
      return Response.json({ reactions: [], pagination: { next_page: "cursor" } });
    }
    return Response.json({
      comments: [asComment("root"), asComment("done", { resolved_at: createdAt })],
    });
  });
  await Promise.all([getComments(key), getComments(key)]);
  assert.equal(f.callCount(), 1);
  const all = await toolCall(client, "get_comments", {});
  assert.deepEqual(all.summary, { total: 2, unresolved: 1, resolved: 1 });
  const refreshed = await toolCall(client, "get_comments", {
    onlyUnresolved: true,
    forceRefresh: true,
  });
  assert.deepEqual(refreshed.summary, { total: 1, unresolved: 1, resolved: 0 });
  assert.equal(f.callCount(), 2);
  const page = await getCommentReactions(key, "root", { cursor: "a+b" });
  assert.equal(page.pagination.next_page, "cursor");
  assert.equal(new URL(f.calls[2].arguments[0]).searchParams.get("cursor"), "a+b");
  await toolCall(client, "add_comment_reaction", { commentId: "root", emoji: "eyes" });
  await getComments(key);
  await getCommentReactions(key, "root", { cursor: "a+b" });
  assert.equal(f.callCount(), 6);
  process.env.FIGMA_PAT = "another-synthetic-key";
  await getComments(key);
  assert.equal(f.callCount(), 7);
});

test("reports 429, authentication, 404 and network errors without leaking the PAT", async () => {
  const expectError = (pattern) =>
    assert.rejects(getComments("ErrorsFile"), (error) => {
      assert.match(error.message, pattern);
      assert.doesNotMatch(error.stack, new RegExp(PAT));
      return true;
    });
  fetchUsing(() => new Response(PAT, { status: 429, headers: { "Retry-After": "23" } }));
  await expectError(/Retry in 23 seconds/);
  fetchUsing(
    () =>
      new Response(PAT, {
        status: 429,
        headers: { "Retry-After": new Date(Date.now() + 30_000).toUTCString() },
      })
  );
  await expectError(/Retry in (29|30) seconds/);
  fetchUsing(() => new Response(PAT, { status: 429, headers: { "Retry-After": PAT } }));
  await expectError(/Retry later/);
  for (const status of [401, 403]) {
    fetchUsing(() => new Response(PAT, { status }));
    await expectError(new RegExp(`${status}.*file_comments:read`));
  }
  fetchUsing(() => new Response(PAT, { status: 404 }));
  await expectError(/404.*file_key.*file access/);
  fetchUsing(() => {
    throw new Error(PAT);
  });
  await expectError(/Could not reach the Figma API/);
  process.env.FIGMA_PAT = `${PAT}\ninvalid-header`;
  await expectError(/PAT has an invalid format/);
});

test("reads PAT aliases and parses local dotenv with safe quoting and precedence", async () => {
  process.env.FIGMA_TOKEN = "alias-token";
  process.env.FIGMA_API_TOKEN = "last-alias";
  await mkdir(dirname(store), { recursive: true });
  process.env.FIGMA_MCP_ENV_FILE = join(dirname(store), "local.env");
  await writeFile(
    process.env.FIGMA_MCP_ENV_FILE,
    [
      "# Example dotenv",
      'export FIGMA_PAT="token#quoted" # safe comment',
      "FIGMA_API_TOKEN=other",
      "",
    ].join("\n")
  );
  const headers = new Headers();
  for (const [key, token] of [
    ["FIGMA_PAT", PAT],
    ["FIGMA_TOKEN", "alias-token"],
    ["FIGMA_API_TOKEN", "last-alias"],
    [null, "token#quoted"],
  ]) {
    const fingerprint = await applyFigmaAuth(headers);
    assert.match(fingerprint, /^[0-9a-f]{64}$/);
    assert.equal(headers.get("X-Figma-Token"), token);
    if (key) delete process.env[key];
  }
  assert.equal(await hasFigmaPat(), true);
});

test("reports missing token without calling fetch and reads repo/home dotenv in order", async () => {
  await withoutPat(async (assert, { hasFigmaPat, applyFigmaAuth }, { getComments }) => {
    const { mkdir, writeFile } = await import("node:fs/promises");
    const { dirname, join } = await import("node:path");
    globalThis.fetch = () => assert.fail("missing PAT must fail before fetch");
    assert.equal(await hasFigmaPat(), false);
    await assert.rejects(getComments("NoPat"), /PAT is not configured.*FIGMA_PAT/);
    const headers = new Headers();
    const fallback = join(process.env.HOME, ".config", "figma-mcp-custom", ".env");
    const repoEnv = join(dirname(process.env.FIGMA_MCP_BINDINGS_PATH), "isolated", ".env");
    await mkdir(dirname(fallback), { recursive: true });
    await writeFile(fallback, "FIGMA_PAT=home-pat\n");
    await applyFigmaAuth(headers);
    assert.equal(headers.get("X-Figma-Token"), "home-pat");
    await writeFile(repoEnv, "FIGMA_PAT=repo-pat\n");
    await applyFigmaAuth(headers);
    assert.equal(headers.get("X-Figma-Token"), "repo-pat");
  });
});
