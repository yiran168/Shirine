export const workKinds = ["comment", "queue", "article", "moment", "member"] as const;
export type WorkKind = typeof workKinds[number];
export type WorkState = "running" | "ready" | "done" | "skipped" | "failed" | "canceled" | "restored" | "expired";
export const memberActions = ["mute", "unmute", "ban", "unban", "points"] as const;
export type MemberAction = typeof memberActions[number];
export type WorkAction = MemberAction | "publish" | "draft" | "remove" | "keep" | "none";
export const workModes = ["confirm","review","full"] as const;
export type WorkMode = typeof workModes[number];
export interface WorkPolicy {
  mode: WorkMode;
  version: number;
  enabled: boolean;
  comments: boolean;
  articles: boolean;
  members: boolean;
  threshold: number;
  dailyLimit: number;
}
export const initialPolicy: WorkPolicy = {
  mode: "confirm", version: 0, enabled: false, comments: false, articles: false, members: false,
  threshold: 95, dailyLimit: 50,
};
export function modePolicy(mode: WorkMode) {
  return { mode, comments: mode !== "confirm", articles: mode === "full", members: mode === "full" };
}
export const isWriting = (kind: WorkKind): kind is "article" | "moment" => kind === "article" || kind === "moment";
export function canRunDirect(kind: WorkKind, rules: WorkPolicy) {
  if (rules.mode === "confirm") return false;
  if (isWriting(kind)) return rules.mode === "full" && rules.articles;
  if (kind === "member") return rules.mode === "full" && rules.members;
  return rules.comments;
}
export const workLifetime = 86400;
export const recoveryTime = 7 * 86400;
export const workPage = 15;
export const isWorkKind = (value: unknown): value is WorkKind => workKinds.some(k => k === value);
export const isReview = (kind: WorkKind) => kind === "comment" || kind === "queue";
export const isMemberAction = (action: unknown): action is MemberAction => memberActions.some(a => a === action);
export interface WorkStats {
  policy: WorkPolicy;
  model: string;
  origin: string;
  configured: boolean;
  matched: boolean;
  used: number;
  pending: number;
  completed: number;
  restored: number;
  failed: number;
}
export type WorkReason = "spam" | "abuse" | "scam" | "ordinary" | "uncertain" | "conflict" |
  "provider" | "invalid" | "timeout" | "paused" | "declined" | "stale" | "none";
export interface QueueReviewStep {
  targetId: number | null;
  state?: WorkState;
  reason?: WorkReason;
  more: boolean;
}
export interface WorkJob {
  id: number;
  kind: WorkKind;
  action: WorkAction;
  targetId: number | null;
  auto: boolean;
  state: WorkState;
  reason: WorkReason;
  confidence: number | null;
  amount: number;
  createdAt: number;
  finishedAt: number | null;
  author: string;
  operator: string;
  title: string;
  slug?: string | null;
  recoverable: boolean;
  undoUntil?: number | null;
  published?: boolean;
  stale: boolean;
}
export interface WorkArticle {
  title: string;
  description: string;
  category: string;
  tags: string[];
  content: string;
}
export type WorkMoment = Pick<WorkArticle,"tags"|"content"|"category"> & {mood:string};
export type WritingLabels = { categories: string[]; tags: string[] };
export interface WorkMember {
  id: number;
  name: string;
  points: number;
  status: "banned" | "active";
  mutedUntil: number;
}
export interface WorkComment {
  id: number;
  source: string;
  name: string;
  content: string;
  createdAt: number;
}
export interface WorkDetail {
  job: WorkJob;
  taxonomy?: {category:string; tags:string[]};
  previousMuteUntil?: number;
  reversal?: { operator: string; createdAt: number };
  article?: WorkArticle;
  moment?: WorkMoment;
  member?: WorkMember;
  comment?: WorkComment;
}
export type WorkInput =
  | { kind: "comment" | "queue"; targetId: number }
  | { kind: "article"; prompt: string; publish: boolean }
  | { kind: "moment"; prompt: string; publish: boolean }
  | { kind: "member"; targetId: number; prompt: string; action: MemberAction | "suggest"; amount: number };

export function validAmount(action: MemberAction, amount: unknown): amount is number {
  if (typeof amount !== "number" || !Number.isSafeInteger(amount)) return false;
  if (action === "points") return amount !== 0 && Math.abs(amount) <= 1000;
  if (action === "mute") return [1, 7, 30].includes(amount);
  return amount === 0;
}

export function memberApplicable(member: WorkMember, action: MemberAction, amount: number) {
  if (action === "ban") return member.status === "active";
  if (action === "unban") return member.status === "banned";
  if (action === "unmute") return member.mutedUntil > 0;
  if (action === "mute") return !member.mutedUntil;
  return member.points + amount >= 0 && Number.isSafeInteger(member.points + amount);
}
