/**
 * Shirine Client State Management (Svelte 5 Runes)
 */
import { authApi, SESSION_EVENT_KEY, userApi, readerHeaders, request } from "../services/api";
import { createProtectedHistory } from "../utils/protected-history";

export interface UserState {
  id: number;
  username: string;
  nickname: string;
  avatar: string;
  role: "superadmin" | "admin" | "user";
  workspaceAccess?: import("../../../shared/workspace-access").WorkspaceAccess | null;
  points: number;
  checkinStreak: number;
  lastCheckinDate?: string;
  checkedInToday?: boolean;
}

const PROFILE_EVENT_KEY = "shirine-profile-change";

class StoreManager {
  user = $state<UserState | null>(null);
  // A forced reload follows a concealed, invalidated document. A draft
  // prompt cannot keep that old session open or leave a blank page.
  reauthorizing = false;
  registrationEnabled = $state(typeof document === "undefined" || document.documentElement.dataset.registrationEnabled !== "false");
  authModalOpen = $state(false);
  authModalTab = $state<"login" | "register">("login");
  userDrawerOpen = $state(false);
  unreadReplies = $state(false);
  unreadUpdates = $state(false);
  private updatesRevision = 0;
  private replyRevision = 0;

  async refreshUpdates() {
    const userId=this.user?.id,revision=++this.updatesRevision;
    if(!userId){this.unreadUpdates=false;return;}
    const result=await request("/reading/unread", {
      cache: "no-store", headers: readerHeaders(userId),
    });
    if(revision===this.updatesRevision && this.user?.id===userId && result.success)
      this.unreadUpdates=!!result.unread;
  }

  async refreshReplies() {
    const userId = this.user?.id;
    const revision = ++this.replyRevision;
    if (!userId) { this.unreadReplies = false; return; }
    let before = "";
    do {
      const result = await request("/discussions/activity?view=unread&badge=1" + before);
      if (revision !== this.replyRevision || this.user?.id !== userId || !result.success) return;
      if (result.unread || !result.cursor) {
        this.unreadReplies = result.unread === true;
        return;
      }
      before = "&before=" + result.cursor;
    } while (before);
  }

  async readReply(target: string, id: number) {
    const user = this.user;
    if (!user) return;
    const result = await request("/discussions/activity/read", {
      method: "PUT", body: JSON.stringify({ target, id }), keepalive: true,
    });
    if (result.success && this.user === user) await this.refreshReplies();
  }
  editingNickname = $state(false);
  avatarModalOpen = $state(false);
  checkinLoading = $state(false);
  listeners: Set<() => void> = new Set();
  private sessionRevision = 0;
  private profileRevision = 0;

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {}
    }
  }

  // An absent user alone cannot tell the admin shell whether the visitor
  // is signed out or the initial session request is still unavailable.
  async init(): Promise<boolean> {
    if (typeof window === "undefined") return false;
    const revision = ++this.sessionRevision;
    // Discard the legacy JavaScript-accessible copy, retaining the server cookie.
    try { localStorage.removeItem("shirine_token"); } catch {}
    try {
      const res = await authApi.initialUser();
      if (revision !== this.sessionRevision) return true;
      if (res.success && res.user) {
        this.user = res.user as UserState;
        this.notify();
        return true;
      }
      return res.httpStatus === 401;
    } catch { return false; }
  }

  setUser(user: UserState | null) {
    this.sessionRevision++;
    if (user?.id !== this.user?.id) {
      this.unreadReplies = this.unreadUpdates = false;
      this.updatesRevision++;
      this.replyRevision++;
      this.userDrawerOpen = false;
      this.editingNickname = false;
      this.avatarModalOpen = false;
    }
    this.user = user;
    this.notify();
  }

  profileUpdated() {
    this.profileRevision++;
    this.notify();
    // Only signal the change. Nicknames and avatar URLs stay out of storage.
    try { localStorage.setItem(PROFILE_EVENT_KEY, crypto.randomUUID()); } catch {}
  }

  async refreshProfile() {
    const current = this.user;
    if (!current) return;
    const revision = ++this.profileRevision;
    const result = await authApi.me({ signal: AbortSignal.timeout(10_000) });
    if (this.user !== current || revision !== this.profileRevision || !result.success) return;
    if (result.user?.id !== current.id) return;
    current.nickname = result.user.nickname;
    current.avatar = result.user.avatar;
    this.notify();
  }

  /** Both check-in entry points share the in-flight request and account state. */
  async checkIn(): Promise<number | "already" | null> {
    const user = this.user;
    if (this.checkinLoading || this.reauthorizing || user?.role !== "user" || user.checkedInToday) return null;
    this.checkinLoading = true;
    try {
      const result = await userApi.checkin(user.id);
      if (this.user !== user || this.reauthorizing) return null;
      if (!result.success) {
        if (result.code !== "ALREADY_CHECKED_IN") throw new Error("Check-in failed");
        // Another tab may already have collected today's points.
        user.checkedInToday = true;
        const latest = await authApi.me();
        if (this.user !== user) return null;
        if (latest.success && latest.user?.id === user.id) {
          user.points = latest.user.points;
          user.checkinStreak = latest.user.checkinStreak;
          user.lastCheckinDate = latest.user.lastCheckinDate;
        }
        this.notify();
        return "already";
      }
      user.points = result.currentPoints;
      user.checkinStreak = result.checkinStreak;
      user.lastCheckinDate = result.checkinDate;
      user.checkedInToday = true;
      this.notify();
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        void import("canvas-confetti").then(({ default: confetti }) => {
          if (this.user === user) confetti({ particleCount: 70, spread: 60, origin: { y: 0.2 } });
        }).catch(() => {});
      }
      return result.pointsAwarded ?? result.awardedPoints ?? 0;
    } finally {
      this.checkinLoading = false;
    }
  }

  openAuthModal(tab: "login" | "register" = "login") {
    this.authModalTab = this.registrationEnabled ? tab : "login";
    this.authModalOpen = true;
    this.notify();
  }

  closeAuthModal() {
    this.authModalOpen = false;
    this.notify();
  }

  openUserDrawer(editNickname = false) {
    this.editingNickname = editNickname;
    this.userDrawerOpen = true;
    this.notify();
  }

  closeUserDrawer() {
    this.userDrawerOpen = false;
    this.editingNickname = false;
    this.notify();
  }

  async logout() {
    const res = await authApi.logout();
    if (!res.success) throw new Error(res.error || "退出登录失败，请重试");
    this.setUser(null);
    protectedHistory?.reauthorize();
  }

  async logoutAll() {
    const res = await authApi.logoutAll();
    if (!res.success) throw new Error(res.error || "退出登录失败，请重试");
    this.setUser(null);
    protectedHistory?.reauthorize();
  }
}

export const authStore = new StoreManager();
export const initialSession = authStore.init();
const protectedHistory = typeof window === "undefined" ? null : createProtectedHistory(
  document, () => authStore.user,
  async () => {
    const res = await authApi.me({ signal: AbortSignal.timeout(10_000) });
    return res.success ? res.user : null;
  },
  () => {
    authStore.reauthorizing = true;
    try { (window as any).swup?.cache?.clear?.(); } catch {}
    window.location.reload();
  },
);

if (protectedHistory) {
  document.addEventListener("swup:page:view", () => {
    const enabled = document.documentElement.dataset.registrationEnabled;
    if (enabled === "true" || enabled === "false") authStore.registrationEnabled = enabled === "true";
  });
  window.addEventListener("pagehide", protectedHistory.hide);
  window.addEventListener("pageshow", protectedHistory.restore);
  window.addEventListener("storage", event => {
    if (event.key === PROFILE_EVENT_KEY) {
      void authStore.refreshProfile();
      return;
    }
    if (event.key !== SESSION_EVENT_KEY && event.key !== "shirine_token" && event.key !== null) return;
    // Another tab signed in/out or changed the password. Reauthorize the
    // document itself, which can contain server-rendered private content.
    protectedHistory.reauthorize();
  });
}
