/**
 * Shirine Client State Management (Svelte 5 Runes)
 */
import { authApi, SESSION_EVENT_KEY } from "../services/api";
import { createProtectedHistory } from "../utils/protected-history";

export interface UserState {
  id: number;
  username: string;
  nickname: string;
  avatar: string;
  role: "superadmin" | "admin" | "user";
  points: number;
  checkinStreak: number;
  lastCheckinDate?: string;
  checkedInToday?: boolean;
}

class StoreManager {
  user = $state<UserState | null>(null);
  authModalOpen = $state(false);
  authModalTab = $state<"login" | "register">("login");
  userDrawerOpen = $state(false);
  listeners: Set<() => void> = new Set();
  private sessionRevision = 0;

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

  async init() {
    if (typeof window === "undefined") return;
    const revision = ++this.sessionRevision;
    // Discard the legacy JavaScript-accessible copy, retaining the server cookie.
    try { localStorage.removeItem("shirine_token"); } catch {}
    try {
      const res = await authApi.me();
      if (revision === this.sessionRevision && res.success && res.user) {
        this.user = res.user as UserState;
        this.notify();
      }
    } catch {}
  }

  setUser(user: UserState | null) {
    this.sessionRevision++;
    this.user = user;
    this.notify();
  }

  openAuthModal(tab: "login" | "register" = "login") {
    this.authModalTab = tab;
    this.authModalOpen = true;
    this.notify();
  }

  closeAuthModal() {
    this.authModalOpen = false;
    this.notify();
  }

  openUserDrawer() {
    this.userDrawerOpen = true;
    this.notify();
  }

  closeUserDrawer() {
    this.userDrawerOpen = false;
    this.notify();
  }

  async logout() {
    const res = await authApi.logout();
    if (!res.success) throw new Error(res.error || "退出登录失败，请重试");
    this.sessionRevision++;
    this.user = null;
    this.userDrawerOpen = false;
    this.notify();
    protectedHistory?.reauthorize();
  }

  async logoutAll() {
    const res = await authApi.logoutAll();
    if (!res.success) throw new Error(res.error || "退出登录失败，请重试");
    this.sessionRevision++;
    this.user = null;
    this.userDrawerOpen = false;
    this.notify();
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
    try { (window as any).swup?.cache?.clear?.(); } catch {}
    window.location.reload();
  },
);

if (protectedHistory) {
  window.addEventListener("pagehide", protectedHistory.hide);
  window.addEventListener("pageshow", protectedHistory.restore);
  window.addEventListener("storage", event => {
    if (event.key !== SESSION_EVENT_KEY && event.key !== "shirine_token" && event.key !== null) return;
    // Another tab signed in/out or changed the password. Reauthorize the
    // document itself, which can contain server-rendered private content.
    protectedHistory.reauthorize();
  });
}
