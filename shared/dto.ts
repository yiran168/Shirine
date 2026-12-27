/**
 * Shirine Shared DTOs (Data Transfer Objects)
 * Defines unified contracts between server and client for all API endpoints.
 */

type WireDate = number | string | Date;

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  pagination?: PaginationInfo;
  searchFilters?: SearchFilters;
  [key: string]: any; // Allows backward compatibility (e.g. post, album, stats, config)
}

export type SearchBucket = { label: string; count: number };
export type SearchFilters = { categories: SearchBucket[]; tags: SearchBucket[] };

export interface PaginationInfo {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

// User DTO
export type UserRole = "superadmin" | "admin" | "user";
export type UserStatus = "active" | "banned";

export interface UserDto {
  id: number;
  username: string;
  nickname: string;
  avatar: string;
  role: UserRole;
  workspaceAccess?: import("./workspace-access").WorkspaceAccess | null;
  points: number;
  status: UserStatus;
  lastCheckinDate?: string | null;
  checkinStreak: number;
  createdAt: WireDate;
}

// Post DTOs
export type PermissionType = import("./content-access").ContentAccessMode;

export interface PostListDto {
  publishedAt?: WireDate;
  commentCount?: number;
  unpublishedChanges?: boolean;
  reviewState?: "pending" | "returned";
  reviewTask?: import("./post-review").ReviewTask;
  reviewMine?: boolean;
  hasMemberContent?: boolean;
  encrypted?: boolean;
  password?: string;
  passwordHint?: string;
  commentEnabled: boolean;
  excerpt?: string;
  searchExcerpt?: string;
  lang?: string;
  id: number;
  slug: string;
  alias?: string | null;
  permalink?: string | null;
  title: string;
  description: string;
  image: string;
  coverFocus?: string;
  category: string;
  tags: string[];
  pinned: boolean;
  draft: boolean;
  permissionType: PermissionType;
  requiredPoints: number;
  isUnlocked: boolean;
  isLocked?: boolean;
  requiresPassword?: boolean;
  hideHomeContent?: boolean;
  isPurchased?: boolean;
  isAuthenticated?: boolean;
  lockReason?: string;
  words?: number;
  content?: string | null;
  createdAt: WireDate;
  updatedAt: WireDate;
}

/** Dates and labels used by the public archive, discovery and sidebar.
 * Neither the card's access decision nor a media URL belongs here. */
export type PostDirectoryDto = Pick<PostListDto,
  "id" | "slug" | "alias" | "permalink" | "title" | "category" | "tags" |
  "pinned" | "createdAt" | "updatedAt" | "words">;

export interface PostDetailDto extends PostListDto {
  interaction?: import("./discussion").Interaction;
  editToken?: string;
  content: string | null;
  encrypted: boolean;
  userPoints?: number;
  author?: {
    id: number;
    username: string;
    nickname: string;
    avatar: string;
  } | null;
  prev?: {
    id: number;
    slug: string;
    title: string;
  } | null;
  next?: {
    id: number;
    slug: string;
    title: string;
  } | null;
}

// Album DTOs
export interface AlbumPhotoDto {
  thumbnail?: string;
  id: number | string;
  src: string;
  url?: string; // Original field, retained for existing readers.
  alt: string;
  title?: string;
  description?: string;
  tags?: string[];
  sortOrder?: number;
}

export interface AlbumIndexDto {
  id: number;
  slug?: string | null;
  title: string;
  description: string;
  cover: string;
  coverFocus?: string;
  coverThumbnail?: string;
  photoCount: number;
  isLocked?: boolean;
  lockReason?: string;
  count?: number; // legacy alias
  permissionType: PermissionType;
  requiredPoints: number;
  isUnlocked: boolean;
  isPurchased?: boolean;
  protected?: boolean;
  requiresPassword?: boolean;
  passwordHint?: string;
  draft: boolean;
  hidden: boolean;
  layout?: "grid" | "masonry";
  columns?: number;
  tags?: string[];
  date?: string;
  createdAt: WireDate;
  updatedAt: WireDate;
}

export interface AlbumDetailDto extends AlbumIndexDto {
  interaction?: import("./discussion").Interaction;
  isAuthenticated?: boolean;
  userPoints?: number;
  photos: AlbumPhotoDto[];
}

// Moment DTOs
export interface MomentImageDto {
  src: string;
  alt: string;
  thumbnailSrc?: string;
  thumbnailSrcset?: string;
}

export interface MomentDto {
  hasMemberContent?: boolean;
  publicSummary?: string;
  video?: import("./moment-video").MomentVideo | null;
  videos?: import("./moment-video").PlacedVideo[];
  commentCount?: number;
  publishedAt?: WireDate;
  interaction?: import("./discussion").Interaction;
  editToken?: string;
  id: number;
  content: string;
  location: string;
  mood: string;
  category?: string;
  images: MomentImageDto[];
  tags: string[];
  pinned: boolean;
  draft: boolean;
  createdAt: WireDate;
  updatedAt: WireDate;
}

// Friend DTOs
export interface FriendDto {
  id: number;
  name: string;
  desc: string;
  avatar: string;
  url: string;
  accepted: number; // 1 = approved, 0 = pending
  status?: string; // "approved" | "pending" | "returned"
  reviewVersion?: number;
  returnReason?: string;
  canReturn?: boolean;
  sortOrder: number;
  createdAt: WireDate;
  updatedAt: WireDate;
}

// Custom Page DTO
export interface PageDto {
  id: number;
  slug: string;
  title: string;
  content: string;
  icon?: string;
  draft: boolean;
  createdAt: WireDate;
  updatedAt: WireDate;
}

// Admin Stats DTO
export interface AdminStatsDto {
  posts: number;
  users: number;
  albums: number;
  moments: number;
  totalPoints: number;
  checkinToday: number;
  totalPosts?: number;
  totalUsers?: number;
  totalAlbums?: number;
  totalMoments?: number;
}
