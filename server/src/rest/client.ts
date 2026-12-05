import { z } from "zod";
import { applyFigmaAuth } from "./env.js";
import type {
  CommentFilters,
  CommentThread,
  FigmaComment,
  FigmaCommentReactionsPage,
  FigmaFileMeta,
  FigmaFileVersionsPage,
  PostCommentInput,
} from "./types.js";

const API_ORIGIN = "https://api.figma.com";
const REQUEST_TIMEOUT_MS = 15_000;
const COMMENTS_TTL_MS = 15_000;
const FILE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 128;

const user = z.object({ id: z.string(), handle: z.string(), img_url: z.string().optional() });
const vector = z.object({ x: z.number(), y: z.number() });
const frameOffset = z.object({ node_id: z.string(), node_offset: vector });
const region = z.object({
  region_height: z.number(),
  region_width: z.number(),
  comment_pin_corner: z.enum(["top-left", "top-right", "bottom-left", "bottom-right"]).optional(),
});
const clientMeta = z.union([frameOffset.merge(region), vector.merge(region), frameOffset, vector]);
const reaction = z.object({ user, emoji: z.string(), created_at: z.string() });
const comment = z.object({
  id: z.string(),
  file_key: z.string(),
  parent_id: z.string().nullish(),
  client_meta: clientMeta.nullish(),
  user,
  created_at: z.string(),
  resolved_at: z.string().nullish(),
  message: z.string(),
  order_id: z.union([z.string(), z.number()]).nullish(),
  reactions: z.array(reaction).default([]),
});
const fileMeta = z
  .object({
    name: z.string(),
    url: z.string().optional(),
    editorType: z.string().optional(),
    version: z.string().optional(),
  })
  .passthrough();
const version = z.object({
  id: z.string(),
  created_at: z.string(),
  label: z.string().nullable(),
  description: z.string().nullable(),
  user,
  thumbnail_url: z.string().optional(),
});
const pagination = z.object({ prev_page: z.string().nullish(), next_page: z.string().nullish() });

interface ReadOptions {
  forceRefresh?: boolean;
}

interface CacheEntry {
  path: string;
  expiresAt: number;
  pending: boolean;
  value: Promise<unknown>;
}
const cache = new Map<string, CacheEntry>();

function cacheRead(
  cacheKey: string,
  path: string,
  ttl: number,
  forceRefresh: boolean,
  fetchValue: () => Promise<unknown>
): Promise<unknown> {
  const cached = cache.get(cacheKey);
  if (cached && (cached.pending || (!forceRefresh && cached.expiresAt > Date.now()))) {
    return cached.value;
  }
  const entry: CacheEntry = { path, pending: true, expiresAt: 0, value: fetchValue() };
  cache.delete(cacheKey);
  cache.set(cacheKey, entry);
  if (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  void entry.value.then(
    () => {
      entry.pending = false;
      entry.expiresAt = Date.now() + ttl;
    },
    () => {
      if (cache.get(cacheKey) === entry) cache.delete(cacheKey);
    }
  );
  return entry.value;
}

function invalidateComments(path: string): void {
  for (const [key, entry] of cache) {
    if (entry.path === path || entry.path.startsWith(`${path}/`)) cache.delete(key);
  }
}

function retryAfterSeconds(header: string | null): number | undefined {
  if (!header) return undefined;
  const value = header.trim();
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    return Number.isSafeInteger(seconds) ? seconds : undefined;
  }
  const time = Date.parse(value);
  return Number.isFinite(time) ? Math.max(0, Math.ceil((time - Date.now()) / 1_000)) : undefined;
}

function httpError(response: Response, scope: string, method: string, path: string): Error {
  const status = response.status;
  if (status === 429) {
    const seconds = retryAfterSeconds(response.headers.get("Retry-After"));
    return new Error(
      `Figma API rate limit reached (429). ${
        seconds === undefined ? "Retry later." : `Retry in ${seconds} seconds.`
      }`
    );
  }
  if (status === 401 || status === 403) {
    const ownership =
      method === "DELETE" ? " Figma only allows deleting your own comments or reactions." : "";
    return new Error(
      `Figma API access denied (${status}). Check that the PAT is valid, includes ${scope}, and belongs to a user with access to the file.${ownership}`
    );
  }
  if (status === 404) {
    return new Error(
      "Figma API resource not found (404). Check the file_key or Copy link URL, file access, and the comment ID if applicable."
    );
  }
  if (status === 400 && method === "POST") {
    if (path.endsWith("/reactions")) {
      return new Error("Figma API rejected the reaction (400). Use a valid emoji shortcode.");
    }
    return new Error(
      "Figma API rejected the comment (400). Check the message, pin position, and use a root comment ID when replying."
    );
  }
  return new Error(`Figma API request failed (HTTP ${status}).`);
}

async function request(
  path: string,
  scope: string,
  options: {
    method?: "GET" | "POST" | "DELETE";
    body?: object;
    cacheTtl?: number;
    forceRefresh?: boolean;
    invalidatePath?: string;
    parse?: (payload: unknown) => unknown;
  } = {}
): Promise<unknown> {
  const { method = "GET", body, cacheTtl, forceRefresh, invalidatePath, parse } = options;
  const headers = new Headers({ Accept: "application/json" });
  const authPartition = await applyFigmaAuth(headers);
  if (body) headers.set("Content-Type", "application/json");
  const fetchValue = async (): Promise<unknown> => {
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(`${API_ORIGIN}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        redirect: "error", // Never forward the PAT to a redirect target.
        signal,
      });
    } catch {
      throw new Error(
        signal.aborted
          ? "Figma API request timed out after 15 seconds."
          : "Could not reach the Figma API. Check your network connection."
      );
    }
    if (!response.ok) {
      // Neither an upstream error body nor a fetch exception is safe to echo.
      void response.body?.cancel().catch(() => undefined);
      throw httpError(response, scope, method, path);
    }
    if (invalidatePath) invalidateComments(invalidatePath);
    if (!parse) {
      void response.body?.cancel().catch(() => undefined);
      return undefined;
    }
    try {
      const payload: unknown = await response.json();
      return parse(payload);
    } catch {
      if (method !== "GET") {
        throw new Error(
          "Figma returned success but the result could not be read. Check the file before retrying the change."
        );
      }
      throw new Error(
        signal.aborted
          ? "Figma API request timed out after 15 seconds."
          : "Figma API returned an unexpected response."
      );
    }
  };
  return cacheTtl === undefined
    ? fetchValue()
    : cacheRead(`${authPartition}:${path}`, path, cacheTtl, forceRefresh ?? false, fetchValue);
}

function safeSegment(id: string): string {
  if (!id || id === "." || id === "..") throw new Error("Invalid Figma file key or comment ID.");
  return encodeURIComponent(id);
}

const filePath = (fileKey: string): string => `/v1/files/${safeSegment(fileKey)}`;
const commentsPath = (fileKey: string): string => `${filePath(fileKey)}/comments`;
const commentPath = (fileKey: string, commentId: string): string =>
  `${commentsPath(fileKey)}/${safeSegment(commentId)}`;
const reactionsPath = (fileKey: string, commentId: string): string =>
  `${commentPath(fileKey, commentId)}/reactions`;

const metaResponse = z.object({ file: fileMeta });
const commentsResponse = z.object({ comments: z.array(comment) });
const reactionsResponse = z.object({
  reactions: z.array(reaction),
  pagination: pagination.optional(),
});
const versionsResponse = z.object({
  versions: z.array(version),
  pagination: pagination.optional(),
});

export async function getFileMeta(fileKey: string, options?: ReadOptions): Promise<FigmaFileMeta> {
  const result = await request(`${filePath(fileKey)}/meta`, "file_metadata:read", {
    ...options,
    cacheTtl: FILE_TTL_MS,
    parse: metaResponse.parse,
  });
  return metaResponse.parse(result).file;
}

export async function getComments(fileKey: string, options?: ReadOptions): Promise<FigmaComment[]> {
  const result = await request(commentsPath(fileKey), "file_comments:read", {
    ...options,
    cacheTtl: COMMENTS_TTL_MS,
    parse: commentsResponse.parse,
  });
  return commentsResponse.parse(result).comments;
}

export async function postComment(fileKey: string, input: PostCommentInput): Promise<FigmaComment> {
  const path = commentsPath(fileKey);
  const result = await request(path, "file_comments:write", {
    method: "POST",
    body: input,
    invalidatePath: path,
    parse: comment.parse,
  });
  return comment.parse(result);
}

export async function deleteComment(fileKey: string, commentId: string): Promise<void> {
  await request(commentPath(fileKey, commentId), "file_comments:write", {
    method: "DELETE",
    invalidatePath: commentsPath(fileKey),
  });
}

export async function getCommentReactions(
  fileKey: string,
  commentId: string,
  options?: ReadOptions & { cursor?: string }
): Promise<FigmaCommentReactionsPage> {
  const query = options?.cursor ? `?${new URLSearchParams({ cursor: options.cursor })}` : "";
  const result = await request(
    `${reactionsPath(fileKey, commentId)}${query}`,
    "file_comments:read",
    {
      forceRefresh: options?.forceRefresh,
      cacheTtl: COMMENTS_TTL_MS,
      parse: reactionsResponse.parse,
    }
  );
  return reactionsResponse.parse(result);
}

export async function addCommentReaction(
  fileKey: string,
  commentId: string,
  emoji: string
): Promise<void> {
  await request(reactionsPath(fileKey, commentId), "file_comments:write", {
    method: "POST",
    body: { emoji },
    invalidatePath: commentsPath(fileKey),
  });
}

export async function removeCommentReaction(
  fileKey: string,
  commentId: string,
  emoji: string
): Promise<void> {
  const query = new URLSearchParams({ emoji });
  await request(`${reactionsPath(fileKey, commentId)}?${query}`, "file_comments:write", {
    method: "DELETE",
    invalidatePath: commentsPath(fileKey),
  });
}

export async function getFileVersions(
  fileKey: string,
  options?: ReadOptions & { limit?: number }
): Promise<FigmaFileVersionsPage> {
  const limit = options?.limit ?? 30;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50)
    throw new Error("limit must be an integer from 1 to 50.");
  const result = await request(
    `${filePath(fileKey)}/versions?page_size=${limit}`,
    "file_versions:read",
    {
      forceRefresh: options?.forceRefresh,
      cacheTtl: FILE_TTL_MS,
      parse: versionsResponse.parse,
    }
  );
  const page = versionsResponse.parse(result);
  return { ...page, versions: page.versions.slice(0, limit) };
}

export function normalizeNodeId(id: string): string {
  return /^\d+-\d+$/.test(id) ? id.replace("-", ":") : id;
}

/** Figma only accepts direct replies to roots; orphaned replies are not standalone threads. */
export function groupCommentsIntoThreads(
  comments: readonly FigmaComment[],
  { includeResolved = true, onlyUnresolved = false, nodeId }: CommentFilters = {}
): CommentThread[] {
  const nodeFilter = nodeId === undefined ? undefined : normalizeNodeId(nodeId);
  const threads = new Map<string, CommentThread>();
  for (const item of comments) {
    if (item.parent_id || (item.resolved_at && (!includeResolved || onlyUnresolved))) continue;
    const meta = item.client_meta;
    if (
      nodeFilter !== undefined &&
      (!meta || !("node_id" in meta) || normalizeNodeId(meta.node_id) !== nodeFilter)
    ) {
      continue;
    }
    threads.set(item.id, { ...item, replies: [] });
  }
  for (const item of comments) {
    if (item.parent_id) threads.get(item.parent_id)?.replies.push(item);
  }
  return [...threads.values()];
}
