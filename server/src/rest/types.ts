export interface FileBinding {
  restFileKey: string;
  fileName?: string;
  boundAt: string;
  url?: string;
}

export interface FigmaUser {
  id: string;
  handle: string;
  img_url?: string;
}

export interface FigmaVector {
  x: number;
  y: number;
}

export interface FigmaFrameOffset {
  node_id: string;
  node_offset: FigmaVector;
}

export interface FigmaRegionSize {
  region_height: number;
  region_width: number;
  comment_pin_corner?: "top-left" | "top-right" | "bottom-left" | "bottom-right";
}

export type FigmaClientMeta =
  | FigmaVector
  | FigmaFrameOffset
  | (FigmaVector & FigmaRegionSize)
  | (FigmaFrameOffset & FigmaRegionSize);

export interface FigmaCommentReaction {
  user: FigmaUser;
  emoji: string;
  created_at: string;
}

export interface FigmaComment {
  id: string;
  file_key: string;
  parent_id?: string | null;
  client_meta?: FigmaClientMeta | null;
  user: FigmaUser;
  created_at: string;
  resolved_at?: string | null;
  message: string;
  order_id?: string | number | null;
  reactions: FigmaCommentReaction[];
}

export interface CommentThread extends FigmaComment {
  replies: FigmaComment[];
}

export interface CommentFilters {
  includeResolved?: boolean;
  onlyUnresolved?: boolean;
  nodeId?: string;
}

export interface FigmaFileMeta {
  name: string;
  url?: string;
  editorType?: string;
  version?: string;
}

export interface FigmaFileVersion {
  id: string;
  created_at: string;
  label: string | null;
  description: string | null;
  user: FigmaUser;
}

export interface FigmaPagination {
  prev_page?: string | null;
  next_page?: string | null;
}

export interface FigmaCommentReactionsPage {
  reactions: FigmaCommentReaction[];
  pagination?: FigmaPagination;
}

export interface FigmaFileVersionsPage {
  versions: FigmaFileVersion[];
  pagination?: FigmaPagination;
}

export interface PostCommentInput {
  message: string;
  comment_id?: string;
  client_meta?: FigmaClientMeta;
}
