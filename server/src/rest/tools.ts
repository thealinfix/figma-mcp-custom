import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Node } from "../node.js";
import {
  bindingUrl,
  extractFigmaFileKey,
  listFileBindings,
  listRestConnectedFiles,
  removeFileBinding,
  resolveRestFileKey,
  saveFileBinding,
} from "./bindings.js";
import {
  addCommentReaction,
  deleteComment,
  getComments,
  getFileMeta,
  getFileVersions,
  groupCommentsIntoThreads,
  normalizeNodeId,
  postComment,
  removeCommentReaction,
} from "./client.js";
import { hasFigmaPat } from "./env.js";
import type { FigmaClientMeta } from "./types.js";

const NATIVE_RESOLVE_NOTE =
  "Figma public REST API does not support resolving threads; mark resolved in Figma UI when ready.";

const nonempty = z.string().trim().min(1);
const fileTarget = {
  fileUrl: nonempty.optional().describe("Figma Copy link URL; takes precedence over fileKey."),
  fileKey: nonempty
    .optional()
    .describe("Figma file key or the connected session key from list_files."),
};
const commentIdField = nonempty.max(256).describe("Figma comment ID from get_comments.");
const nodeIdField = nonempty
  .regex(/^(?:\d+[:\-]\d+|I\d+:\d+(?:;\d+:\d+)+)$/, "Expected a Figma node ID.")
  .optional();
const messageField = z
  .string()
  .refine((value) => value.trim().length > 0, "Message cannot be blank.");
const replyStatus = z.enum(["fixed", "not_fixed", "in_progress", "question"]);
const reactionShortcode = nonempty
  .max(100)
  .describe(
    "Figma emoji shortcode such as :white_check_mark: or an alias: fixed, not_fixed, check, x, eyes, thumbsup."
  );

const emojiAliases = new Map([
  ["fixed", ":white_check_mark:"],
  ["not_fixed", ":x:"],
  ["check", ":white_check_mark:"],
  ["x", ":x:"],
  ["eyes", ":eyes:"],
  ["thumbsup", ":+1:"],
]);
const replyStyles: Record<z.infer<typeof replyStatus>, { label: string; emoji?: string }> = {
  fixed: { label: "[Исправлено]", emoji: ":white_check_mark:" },
  not_fixed: { label: "[Не исправлено]", emoji: ":x:" },
  in_progress: { label: "[В работе]", emoji: ":eyes:" },
  question: { label: "[Вопрос]" },
};

function normalizeEmoji(emoji: string): string {
  const value = emoji.toLowerCase();
  const alias = emojiAliases.get(value);
  if (alias) return alias;
  if (!/^:[a-z0-9_+\-]+:(?::skin-tone-[2-6]:)?$/.test(value)) {
    throw new Error("Use an emoji shortcode such as :white_check_mark: or a supported alias.");
  }
  return value;
}

type ToolResult = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

async function renderRestResponse(run: () => Promise<unknown>): Promise<ToolResult> {
  try {
    return { content: [{ type: "text", text: JSON.stringify(await run()) }] };
  } catch (err) {
    const text = err instanceof Error ? err.message : "Figma REST tool failed.";
    return { content: [{ type: "text", text }], isError: true };
  }
}

export function registerRestTools(server: McpServer, node: Node): void {
  server.tool(
    "bind_file_url",
    "Save a Figma Copy link URL for a bridge session, list saved bindings, or unbind a session. Branch links target the branch. A configured PAT validates file access before saving.",
    {
      ...fileTarget,
      action: z.enum(["bind", "list", "unbind"]).default("bind").describe("Binding operation."),
      sessionFileKey: nonempty
        .optional()
        .describe(
          "The connected session key, including unsaved-*; use list_files to find it. fileKey is an alias for this field for bind/unbind."
        ),
    },
    ({ action, fileUrl, fileKey, sessionFileKey }) =>
      renderRestResponse(async () => {
        if (action === "list") return { bindings: await listFileBindings() };
        if (fileKey && sessionFileKey && fileKey !== sessionFileKey) {
          throw new Error(
            "fileKey and sessionFileKey must name the same session when both are supplied."
          );
        }
        const requestedKey = sessionFileKey ?? fileKey;
        if (action === "unbind" && requestedKey) {
          return { sessionFileKey: requestedKey, removed: await removeFileBinding(requestedKey) };
        }
        if (action === "bind" && !fileUrl)
          throw new Error("Supply the Figma Copy link as fileUrl.");
        const files = await listRestConnectedFiles(node);
        const session = requestedKey
          ? files.find((file) => file.fileKey === requestedKey)
          : files.length === 1
            ? files[0]
            : undefined;
        if (!session) {
          throw new Error(
            "Could not select a Figma session. Open the bridge plugin in the file and use list_files to choose sessionFileKey."
          );
        }
        if (action === "unbind") {
          return {
            sessionFileKey: session.fileKey,
            removed: await removeFileBinding(session.fileKey),
          };
        }
        if (!fileUrl) throw new Error("Supply the Figma Copy link as fileUrl.");
        const restFileKey = extractFigmaFileKey(fileUrl);
        const validated = await hasFigmaPat();
        const meta = validated ? await getFileMeta(restFileKey) : undefined;
        const binding = {
          restFileKey,
          fileName: meta?.name ?? session.fileName,
          boundAt: new Date().toISOString(),
          url: bindingUrl(fileUrl),
        };
        await saveFileBinding(session.fileKey, binding);
        return {
          sessionFileKey: session.fileKey,
          binding,
          validated,
          ...(!validated && {
            warning:
              "Binding saved without REST validation because no local Figma PAT is configured.",
          }),
        };
      })
  );

  server.tool(
    "get_comments",
    "Read ordinary Figma comments as root threads with replies. Summary counts the returned threads, not reply messages.",
    {
      ...fileTarget,
      includeResolved: z
        .boolean()
        .default(true)
        .describe("Include threads marked resolved in Figma."),
      onlyUnresolved: z
        .boolean()
        .default(false)
        .describe("Only unresolved threads; overrides includeResolved."),
      nodeId: nodeIdField.describe("Keep threads anchored to this node."),
      forceRefresh: z
        .boolean()
        .default(false)
        .describe("Bypass the local cache; consumes Figma API quota."),
    },
    ({ fileUrl, fileKey, forceRefresh, ...filters }) =>
      renderRestResponse(async () => {
        const resolvedKey = await resolveRestFileKey({ node, fileUrl, fileKey });
        const comments = await getComments(resolvedKey, { forceRefresh });
        const threads = groupCommentsIntoThreads(comments, filters);
        const resolved = threads.filter((thread) => Boolean(thread.resolved_at)).length;
        return {
          fileKey: resolvedKey,
          threads,
          summary: { total: threads.length, unresolved: threads.length - resolved, resolved },
        };
      })
  );

  server.tool(
    "post_comment",
    "Create an ordinary Figma comment, optionally pinned to a node or canvas position.",
    {
      ...fileTarget,
      message: messageField.describe("Comment body."),
      nodeId: nodeIdField.describe("Node to attach the comment to."),
      x: z
        .number()
        .finite()
        .optional()
        .describe("X offset from node top-left, or absolute canvas X."),
      y: z
        .number()
        .finite()
        .optional()
        .describe("Y offset from node top-left, or absolute canvas Y."),
    },
    ({ fileUrl, fileKey, message, nodeId, x, y }) =>
      renderRestResponse(async () => {
        const resolvedKey = await resolveRestFileKey({ node, fileUrl, fileKey });
        const position = { x: x ?? 0, y: y ?? 0 };
        const clientMeta: FigmaClientMeta | undefined = nodeId
          ? { node_id: normalizeNodeId(nodeId), node_offset: position }
          : x !== undefined || y !== undefined
            ? position
            : undefined;
        const created = await postComment(resolvedKey, { message, client_meta: clientMeta });
        return { fileKey: resolvedKey, comment: created };
      })
  );

  server.tool(
    "reply_comment",
    "Reply to a root Figma comment with an optional review status and reaction on the root. Figma rejects reply IDs; use the top-level id from get_comments. This does not resolve the thread in Figma.",
    {
      ...fileTarget,
      commentId: commentIdField.describe("Root thread comment ID, not the ID of a reply."),
      message: messageField.describe("Reply body."),
      status: replyStatus
        .optional()
        .describe("Status to prefix the reply with (not a Figma resolve action)."),
      addReaction: z
        .boolean()
        .optional()
        .describe(
          "Add the status emoji to the root (default true for fixed, not_fixed and in_progress)."
        ),
    },
    ({ fileUrl, fileKey, commentId, message, status, addReaction }) =>
      renderRestResponse(async () => {
        const resolvedKey = await resolveRestFileKey({ node, fileUrl, fileKey });
        const style = status === undefined ? undefined : replyStyles[status];
        const text =
          style && !message.trimStart().startsWith(style.label)
            ? `${style.label} ${message}`
            : message;
        const created = await postComment(resolvedKey, { message: text, comment_id: commentId });
        let reactionResult: { emoji: string; added: boolean; warning?: string } | undefined;
        if (style?.emoji && (addReaction ?? true)) {
          try {
            await addCommentReaction(resolvedKey, commentId, style.emoji);
            reactionResult = { emoji: style.emoji, added: true };
          } catch (err) {
            const reason = err instanceof Error ? err.message : "Unknown reaction error.";
            reactionResult = {
              emoji: style.emoji,
              added: false,
              warning: `Reply was posted; do not retry it. Use add_comment_reaction to retry only the reaction. ${reason}`,
            };
          }
        }
        return {
          fileKey: resolvedKey,
          rootCommentId: commentId,
          comment: created,
          status,
          reaction: reactionResult,
          nativeResolveNote: NATIVE_RESOLVE_NOTE,
        };
      })
  );

  server.tool(
    "add_comment_reaction",
    "Add an emoji reaction as the local Figma PAT owner.",
    { ...fileTarget, commentId: commentIdField, emoji: reactionShortcode },
    ({ fileUrl, fileKey, commentId, emoji }) =>
      renderRestResponse(async () => {
        const shortcode = normalizeEmoji(emoji);
        const resolvedKey = await resolveRestFileKey({ node, fileUrl, fileKey });
        await addCommentReaction(resolvedKey, commentId, shortcode);
        return { fileKey: resolvedKey, commentId, emoji: shortcode, added: true };
      })
  );

  server.tool(
    "remove_comment_reaction",
    "Remove your own emoji reaction from a Figma comment.",
    { ...fileTarget, commentId: commentIdField, emoji: reactionShortcode },
    ({ fileUrl, fileKey, commentId, emoji }) =>
      renderRestResponse(async () => {
        const shortcode = normalizeEmoji(emoji);
        const resolvedKey = await resolveRestFileKey({ node, fileUrl, fileKey });
        await removeCommentReaction(resolvedKey, commentId, shortcode);
        return { fileKey: resolvedKey, commentId, emoji: shortcode, removed: true };
      })
  );

  server.tool(
    "delete_comment",
    "Delete a Figma comment you authored. Requires explicit confirm: true; Figma enforces comment ownership.",
    {
      ...fileTarget,
      commentId: commentIdField,
      confirm: z.literal(true).describe("Explicitly confirm the deletion."),
    },
    ({ fileUrl, fileKey, commentId, confirm }) =>
      renderRestResponse(async () => {
        if (confirm !== true) throw new Error("Set confirm to true to delete the comment.");
        const resolvedKey = await resolveRestFileKey({ node, fileUrl, fileKey });
        await deleteComment(resolvedKey, commentId);
        return { fileKey: resolvedKey, commentId, deleted: true };
      })
  );

  server.tool(
    "get_file_versions",
    "Read the newest page of a Figma file’s version history, subject to its plan and access.",
    {
      ...fileTarget,
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .default(30)
        .describe("Maximum versions in the result (default 30)."),
    },
    ({ fileUrl, fileKey, limit }) =>
      renderRestResponse(async () => {
        const resolvedKey = await resolveRestFileKey({ node, fileUrl, fileKey });
        return { fileKey: resolvedKey, ...(await getFileVersions(resolvedKey, { limit })) };
      })
  );
}
