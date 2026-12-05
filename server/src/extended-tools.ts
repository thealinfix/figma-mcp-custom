import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { constants } from "node:fs";
import { open, realpath, stat, writeFile } from "node:fs/promises";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import path from "node:path";
import { useAgent } from "request-filtering-agent";
import { z } from "zod";
import {
  extendedPluginSchemas,
  MAX_EXTENDED_IMAGE_BYTES,
  validateExtendedPluginRpc,
} from "./extended-schema.js";
import type { Node } from "./node.js";

const descriptions = {
  create_variable_collection:
    "Create a local variable collection with optional named modes. The first name replaces the default; plan limits can restrict the number of modes.",
  create_variable:
    "Create a local COLOR, FLOAT, STRING or BOOLEAN variable, optionally initializing a mode. COLOR supports hex or normalized RGB(A).",
  set_variable_value:
    "Set a variable literal or alias to another variable, in a mode selected by ID or name (default: collection default).",
  bind_variable:
    "Bind or unbind a variable on a node field or an indexed solid fill/stroke. Pass null to unlink.",
  delete_variable: "Permanently remove a local variable; requires confirm: true.",
  delete_variable_collection:
    "Permanently remove a local variable collection and all its variables; requires confirm: true.",
  get_selection_variables:
    "Inspect only variables and styles bound to selection or nodeId and descendants, including styled text ranges and per-node resolved values. maxDepth 0 means roots only.",
  create_instance:
    "Create an instance of a local component or import a published library component by key, then position the instance.",
  swap_instance:
    "Swap an instance to a local component ID or published library key, keeping its Figma-supported overrides.",
  set_instance_properties:
    "Set writable component properties on an instance using their exact Figma keys, including any # suffix.",
  detach_instance: "Detach an instance into a regular frame; returns the resulting node ID.",
  manage_component_properties:
    "Add, edit the default of, or delete a property on a local component or component set. Edit/delete use exact property keys; the API does not support editing VARIANT defaults or deleting VARIANT properties.",
  create_style:
    "Create a local paint, text, effect or layout grid style using data for the corresponding type.",
  update_style: "Update fields of a local style without changing its type.",
  apply_style:
    "Apply a local or already imported style to fills, strokes, text, effects or layout grids. Use an empty styleId to unlink.",
  delete_style: "Permanently remove a local style; requires confirm: true.",
  boolean_operation:
    "Combine at least two distinct sibling layers with UNION, SUBTRACT, INTERSECT, or EXCLUDE; stacking order matters for subtraction.",
  flatten_nodes: "Flatten one or more sibling layers into a vector, replacing the source layers.",
  set_mask: "Enable or disable masking on a supported node and optionally set its mask type.",
  set_vector_paths:
    "Replace paths of a vector or create one from SVG path data and optional fill, stroke, and position.",
  update_image_fill:
    "Update or append an image paint from base64, a local file in the MCP working directory, or a public HTTP(S) URL (32 MiB). paintIndex selects a replacement or append; by default update the first image paint or append.",
  set_node_lock: "Lock or unlock one or more layers in the Figma canvas.",
  reorder_node:
    "Move a layer within its current parent by a relative position or exact zero-based final sibling index (0 = back).",
  set_text_range_style:
    "Style only a text range (start/end in UTF-16, end exclusive) or a 1-based occurrence of matchText. Omitted font family or style is preserved per run; numeric spacing is in pixels.",
  get_node_css:
    "Read Figma inspect CSS plus node size, position, auto layout and bound variable references.",
  get_annotations: "Read annotations attached to a supported Figma Design node.",
  set_annotations:
    "Replace annotations attached to a supported Figma Design node; pass [] to clear.",
  get_dev_resources:
    "List dev-resource links on the chosen node, including inherited component links but not child layers.",
  set_dev_resources:
    "Add, rename or remove a dev-resource link identified by URL. Editing requires name.",
  export_node_assets:
    "Export a node; format defaults to PNG or is inferred from outputPath. Optionally include original image fill bytes. outputPath must be a new file in an existing directory within the MCP working directory. Video depends on Figma client, node and plan.",
  save_version:
    "Save a titled version of the open Figma file. Figma may not yet include edits made immediately before this call.",
} satisfies Record<keyof typeof extendedPluginSchemas, string>;

// Zod 3 wraps object refinements in ZodEffects, which MCP cannot use for tools/list.
function describeInput(schema: z.ZodTypeAny): z.AnyZodObject {
  while (schema instanceof z.ZodEffects) schema = schema.innerType();
  if (!(schema instanceof z.ZodObject)) throw new Error("Expected an object tool schema.");
  return schema;
}

const readOnly = new Set([
  "get_selection_variables",
  "get_node_css",
  "get_annotations",
  "get_dev_resources",
]);

function contained(root: string, candidate: string, field: string): void {
  const relative = path.relative(root, candidate);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${field} must stay inside the MCP server working directory: ${root}`);
  }
}

async function readImageFile(source: string, cwd: string): Promise<Buffer> {
  const root = await realpath(cwd);
  const requested = path.resolve(root, path.relative(cwd, path.resolve(cwd, source)));
  contained(root, requested, "imagePath");
  const resolved = await realpath(requested);
  contained(root, resolved, "imagePath");
  const before = await stat(resolved);
  if (!before.isFile()) throw new Error("imagePath must point to a regular file.");
  if (before.size > MAX_EXTENDED_IMAGE_BYTES) throw new Error("Image exceeds 32 MiB.");
  const file = await open(
    resolved,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  );
  try {
    const current = await file.stat();
    if (
      !current.isFile() ||
      current.dev !== before.dev ||
      current.ino !== before.ino ||
      (await realpath(resolved)) !== resolved
    ) {
      throw new Error(
        "imagePath changed while opening; retry with a stable file inside the workspace."
      );
    }
    if (current.size > MAX_EXTENDED_IMAGE_BYTES) throw new Error("Image exceeds 32 MiB.");
    const chunks = [];
    let total = 0;
    for await (const chunk of file.createReadStream({
      autoClose: false,
      end: MAX_EXTENDED_IMAGE_BYTES,
    })) {
      const bytes = Buffer.from(chunk);
      total += bytes.length;
      if (total > MAX_EXTENDED_IMAGE_BYTES) throw new Error("Image exceeds 32 MiB.");
      chunks.push(bytes);
    }
    if (!total) throw new Error("imagePath is empty.");
    return Buffer.concat(chunks, total);
  } finally {
    await file.close();
  }
}

function requestPublicImage(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) {
    throw new Error("Image URL must use HTTP(S) without embedded credentials.");
  }
  const client = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    client
      .get(
        url,
        {
          agent: useAgent(url.href),
          signal,
          headers: { "accept-encoding": "identity", "user-agent": "figma-mcp-bridge" },
        },
        resolve
      )
      .on("error", reject);
  });
}

async function fetchImage(source: string): Promise<Buffer> {
  const signal = AbortSignal.timeout(15_000);
  let url = new URL(source);
  try {
    for (let redirects = 0; redirects <= 5; redirects++) {
      const response = await requestPublicImage(url, signal);
      try {
        const code = response.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(code)) {
          if (!response.headers.location)
            throw new Error(`Image redirect ${code} has no Location header.`);
          url = new URL(response.headers.location, url);
          continue;
        }
        if (code < 200 || code >= 300) throw new Error(`Image download failed: HTTP ${code}.`);
        const encoding = response.headers["content-encoding"];
        if (encoding && encoding.toLowerCase() !== "identity")
          throw new Error(`Unsupported image Content-Encoding: ${encoding}`);
        const length = response.headers["content-length"];
        if (
          length !== undefined &&
          (!/^\d+$/.test(length) || Number(length) > MAX_EXTENDED_IMAGE_BYTES)
        ) {
          throw new Error("Image Content-Length is invalid or exceeds 32 MiB.");
        }
        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of response) {
          const bytes = Buffer.from(chunk);
          total += bytes.length;
          if (total > MAX_EXTENDED_IMAGE_BYTES) throw new Error("Image exceeds 32 MiB.");
          chunks.push(bytes);
        }
        if (!total) throw new Error("The image response is empty.");
        return Buffer.concat(chunks, total);
      } finally {
        response.destroy();
      }
    }
    throw new Error("Image download exceeded 5 redirects.");
  } catch (error) {
    if (signal.aborted) throw new Error("Image download timed out after 15 seconds.");
    throw error;
  }
}

function decodeBase64(source: string, field: string, maxBytes?: number): Buffer {
  const raw = source.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "");
  const unpadded = raw.replace(/={1,2}$/, "");
  if (
    !unpadded ||
    /[^a-z0-9+/]/i.test(unpadded) ||
    unpadded.length % 4 === 1 ||
    (raw !== unpadded && raw.length % 4 !== 0) ||
    raw.length - unpadded.length > 2
  ) {
    throw new Error(`${field} is not valid base64.`);
  }
  const size = Math.floor((unpadded.length * 3) / 4);
  if (maxBytes !== undefined && size > maxBytes) throw new Error(`${field} exceeds 32 MiB.`);
  const bytes = Buffer.from(raw, "base64");
  if (bytes.length !== size || !bytes.length) throw new Error(`${field} is not valid base64.`);
  return bytes;
}

async function outputFile(file: string, cwd: string): Promise<string> {
  const root = await realpath(cwd);
  const requested = path.resolve(root, path.relative(cwd, path.resolve(cwd, file)));
  contained(root, requested, "outputPath");
  const parent = await realpath(path.dirname(requested));
  contained(root, parent, "outputPath");
  return path.join(parent, path.basename(requested));
}

const formatsByExtension = {
  ".png": "PNG",
  ".jpg": "JPG",
  ".jpeg": "JPG",
  ".svg": "SVG",
  ".pdf": "PDF",
  ".mp4": "MP4",
  ".gif": "GIF",
  ".webm": "WEBM",
} as const;

function result(data: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data ?? null, null, 2) }] };
}

export function registerExtendedPluginTools(server: McpServer, node: Node): void {
  for (const name of Object.keys(extendedPluginSchemas) as (keyof typeof extendedPluginSchemas)[]) {
    const schema = extendedPluginSchemas[name];
    server.registerTool(
      name,
      {
        description: `${descriptions[name]} Specify fileKey when more than one Figma file is connected.`,
        inputSchema: describeInput(schema),
        annotations: {
          readOnlyHint: readOnly.has(name),
          openWorldHint:
            name === "update_image_fill" ||
            name === "create_instance" ||
            name === "swap_instance" ||
            name === "set_dev_resources",
        },
      },
      async (input: unknown): Promise<CallToolResult> => {
        try {
          const args = schema.parse(input);
          const { fileKey, ...params } = args;
          if (name === "update_image_fill") {
            const { imageBase64, imagePath, imageUrl, ...rest } =
              extendedPluginSchemas.update_image_fill.parse(args);
            const bytes =
              imagePath !== undefined
                ? await readImageFile(imagePath, process.cwd())
                : imageUrl !== undefined
                  ? await fetchImage(imageUrl)
                  : decodeBase64(imageBase64!, "imageBase64", MAX_EXTENDED_IMAGE_BYTES);
            const { fileKey: _fileKey, ...pluginParams } = rest;
            const response = await node.sendWithParams(
              name,
              undefined,
              { ...pluginParams, imageBase64: bytes.toString("base64") },
              fileKey
            );
            if (response.error) throw new Error(response.error);
            return result(response.data);
          }
          if (name === "export_node_assets") {
            const {
              outputPath,
              format,
              fileKey: _fileKey,
              ...rest
            } = extendedPluginSchemas.export_node_assets.parse(args);
            const ext = outputPath && path.extname(outputPath).toLowerCase();
            const inferred =
              ext && Object.hasOwn(formatsByExtension, ext)
                ? formatsByExtension[ext as keyof typeof formatsByExtension]
                : undefined;
            if (inferred && format && format !== inferred)
              throw new Error(`format ${format} conflicts with outputPath extension ${ext}.`);
            const checked = validateExtendedPluginRpc(name, {
              ...rest,
              format: format ?? inferred ?? "PNG",
            });
            if (checked?.error) throw new Error(checked.error);
            const destination =
              outputPath === undefined ? undefined : await outputFile(outputPath, process.cwd());
            const response = await node.sendWithParams(name, undefined, checked?.params, fileKey);
            if (response.error) throw new Error(response.error);
            if (!destination) return result(response.data);
            if (
              !response.data ||
              typeof response.data !== "object" ||
              !("base64" in response.data) ||
              typeof response.data.base64 !== "string"
            )
              throw new Error("Figma returned no asset bytes.");
            const { base64, ...metadata } = response.data;
            const bytes = decodeBase64(base64, "export data");
            if ("byteLength" in metadata && metadata.byteLength !== bytes.length)
              throw new Error("Export byte count did not match Figma response.");
            if ((await realpath(path.dirname(destination))) !== path.dirname(destination))
              throw new Error("outputPath directory changed during export.");
            await writeFile(destination, bytes, { flag: "wx" });
            return result({ ...metadata, outputPath: destination, bytesWritten: bytes.length });
          }
          const response = await node.sendWithParams(name, undefined, params, fileKey);
          if (response.error) throw new Error(response.error);
          return result(response.data);
        } catch (error) {
          return {
            isError: true,
            content: [
              { type: "text", text: error instanceof Error ? error.message : String(error) },
            ],
          };
        }
      }
    );
  }
}
