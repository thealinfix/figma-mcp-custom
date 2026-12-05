import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { z } from "zod";
import type { Node } from "../node.js";
import type { ConnectedFile } from "../types.js";
import type { FileBinding } from "./types.js";

const FILE_PATH_TYPES = new Set(["file", "design", "board", "slides", "proto", "make", "buzz"]);
const FILE_KEY_FORMAT = /^[A-Za-z0-9_-]{1,256}$/;
const isRestKey = (key: string): boolean =>
  FILE_KEY_FORMAT.test(key) && !key.startsWith("unsaved-");
const BAD_LINK = "Expected a Figma file key or a Figma Copy link URL.";
const NO_TARGET =
  "Pass fileUrl, or use bind_file_url with a Copy link URL from Figma. If several files are connected, select one with fileKey from list_files.";

const bindingSchema = z.object({
  restFileKey: z.string().refine(isRestKey),
  fileName: z.string().optional(),
  boundAt: z.string().datetime(),
  url: z.string().optional(),
});
const connectedFilesSchema = z.array(z.object({ fileKey: z.string(), fileName: z.string() }));
export type BindingNode = Pick<Node, "listConnectedFiles" | "send">;

function parseFigmaUrl(input: string): URL {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw new Error(BAD_LINK);
  }
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    (url.hostname !== "figma.com" && !url.hostname.endsWith(".figma.com")) ||
    url.username ||
    url.password ||
    url.port
  ) {
    throw new Error(BAD_LINK);
  }
  return url;
}

/** Branch links such as /design/mainKey/branch/branchKey/name target the branch itself. */
export function extractFigmaFileKey(input: string): string {
  if (isRestKey(input.trim())) return input.trim();
  const url = parseFigmaUrl(input);
  const [, kind, mainKey, ...tail] = url.pathname.split("/");
  if (!FILE_PATH_TYPES.has(kind) || !isRestKey(mainKey ?? "")) throw new Error(BAD_LINK);
  const branch = tail.indexOf("branch");
  if (branch === -1 || !tail[branch + 1]) return mainKey;
  const branchKey = tail[branch + 1];
  if (!isRestKey(branchKey)) throw new Error(BAD_LINK);
  return branchKey;
}

export function bindingUrl(input: string): string | undefined {
  if (isRestKey(input.trim())) return undefined;
  const url = parseFigmaUrl(input);
  // Do not persist incidental query parameters (e.g. share tokens) or fragments.
  return `https://${url.hostname}${url.pathname}`;
}

function bindingsPath(): string {
  const override = process.env.FIGMA_MCP_BINDINGS_PATH?.trim();
  return override
    ? resolve(override.startsWith("~/") ? join(homedir(), override.slice(2)) : override)
    : join(homedir(), ".config", "figma-mcp-custom", "bindings.json");
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

async function readBindings(path: string): Promise<Map<string, FileBinding>> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (err) {
    if (hasCode(err, "ENOENT")) return new Map();
    throw new Error(
      "Could not read Figma bindings. Check FIGMA_MCP_BINDINGS_PATH and file permissions."
    );
  }
  try {
    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    const bindings = new Map<string, FileBinding>();
    for (const [key, value] of Object.entries(data)) {
      if (!FILE_KEY_FORMAT.test(key)) throw new Error();
      bindings.set(key, bindingSchema.parse(value));
    }
    return bindings;
  } catch {
    throw new Error(
      "Figma bindings.json is invalid. Check or restore it before changing bindings."
    );
  }
}

async function writeBindings(path: string, bindings: Map<string, FileBinding>): Promise<void> {
  const temporary = join(dirname(path), `.bindings-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify(Object.fromEntries(bindings), null, 2)}\n`, {
      flag: "wx",
      mode: 0o600,
    });
    await rename(temporary, path);
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}

async function updateBindings(
  update: (bindings: Map<string, FileBinding>) => boolean
): Promise<boolean> {
  const path = bindingsPath();
  const lockPath = `${path}.lock`;
  let lock;
  try {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    // Leader and followers share the store; serialize read-modify-rename across processes.
    for (let attempt = 0; attempt < 25; attempt++) {
      try {
        lock = await open(lockPath, "wx", 0o600);
        break;
      } catch (err) {
        if (!hasCode(err, "EEXIST")) throw err;
        await setTimeout(20);
      }
    }
  } catch {
    throw new Error("Could not open Figma bindings for writing. Check the directory permissions.");
  }
  if (!lock) {
    throw new Error(
      "Figma bindings are locked. Retry shortly. If the lock persists, stop all bridge processes before removing the adjacent .lock file."
    );
  }
  try {
    const bindings = await readBindings(path);
    if (!update(bindings)) return false;
    try {
      await writeBindings(path, bindings);
    } catch {
      throw new Error("Could not save Figma bindings. Check the binding directory permissions.");
    }
    return true;
  } finally {
    await lock.close().catch(() => undefined);
    await unlink(lockPath).catch(() => undefined);
  }
}

export async function listFileBindings(): Promise<Record<string, FileBinding>> {
  return Object.fromEntries(await readBindings(bindingsPath()));
}

export async function saveFileBinding(sessionFileKey: string, binding: FileBinding): Promise<void> {
  if (!FILE_KEY_FORMAT.test(sessionFileKey) || !bindingSchema.safeParse(binding).success) {
    throw new Error("Invalid Figma file binding.");
  }
  await updateBindings((bindings) => {
    bindings.set(sessionFileKey, binding);
    return true;
  });
}

export function removeFileBinding(sessionFileKey: string): Promise<boolean> {
  return updateBindings((bindings) => bindings.delete(sessionFileKey));
}

export async function listRestConnectedFiles(node: BindingNode): Promise<ConnectedFile[]> {
  try {
    const local = node.listConnectedFiles();
    if (local !== undefined) return local;
    const response = await node.send("list_files");
    if (response.error) throw new Error();
    return connectedFilesSchema.parse(response.data);
  } catch {
    throw new Error(
      "Could not list bridge-connected Figma files. Check the bridge connection or supply fileUrl."
    );
  }
}

export async function resolveRestFileKey({
  fileUrl,
  fileKey,
  node,
}: {
  fileUrl?: string;
  fileKey?: string;
  node: BindingNode;
}): Promise<string> {
  if (fileUrl !== undefined) return extractFigmaFileKey(fileUrl);
  if (fileKey !== undefined) {
    const key = fileKey.trim();
    const binding = (await readBindings(bindingsPath())).get(key);
    if (binding) return binding.restFileKey;
    if (isRestKey(key)) return key;
    throw new Error(NO_TARGET);
  }
  const files = await listRestConnectedFiles(node);
  if (files.length === 1) {
    const key = files[0].fileKey;
    if (isRestKey(key)) return key;
    const binding = (await readBindings(bindingsPath())).get(key);
    if (binding) return binding.restFileKey;
  }
  throw new Error(NO_TARGET);
}
