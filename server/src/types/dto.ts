/**
 * Shirine Shared DTOs (Data Transfer Objects)
 * Defines unified contracts between server and client for all API endpoints.
 */

export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  pagination?: PaginationInfo;
  [key: string]: any; // Allows backward compatibility (e.g. post, album, stats, config)
}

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
  workspaceAccess?: import("../../../shared/workspace-access").WorkspaceAccess | null;
  points: number;
  status: UserStatus;
  lastCheckinDate?: string | null;
  checkinStreak: number;
  createdAt: number | Date;
}

// Post DTOs
export type PermissionType = import("../../../shared/content-access").ContentAccessMode;

export interface PostListDto {
  publishedAt?: Date;
  commentCount?: number;
  unpublishedChanges?: boolean;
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
  createdAt: number | Date;
  updatedAt: number | Date;
}

export interface PostDetailDto extends PostListDto {
  interaction?: import("../../../shared/discussion").Interaction;
  editToken?: string;
  content: string | null;
  commentEnabled: boolean;
  encrypted: boolean;
  password?: string;
  passwordHint?: string;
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
  id: number;
  url: string;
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
  createdAt: number | Date;
  updatedAt: number | Date;
}

export interface AlbumDetailDto extends AlbumIndexDto {
  interaction?: import("../../../shared/discussion").Interaction;
  isAuthenticated?: boolean;
  lockReason?: string;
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
  video?: import("../../../shared/moment-video").MomentVideo | null;
  commentCount?: number;
  publishedAt?: Date;
  interaction?: import("../../../shared/discussion").Interaction;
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
  createdAt: number | Date;
  updatedAt: number | Date;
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
  createdAt: number | Date;
  updatedAt: number | Date;
}

// Custom Page DTO
export interface PageDto {
  id: number;
  slug: string;
  title: string;
  content: string;
  icon?: string;
  draft: boolean;
  createdAt: number | Date;
  updatedAt: number | Date;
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
