import type { AlbumIndexDto, FriendDto, PageDto, UserDto } from "../../../shared/dto";
import { isAccessMode } from "../../../shared/content-access";
import { parseLegal, type LegalSettings } from "../../../shared/legal-pages";
import { adminApi, albumsApi, configApi, friendsApi, pagesApi } from "../services/api";
import { createLatestRead } from "./latest-read";

type AlbumRow = AlbumIndexDto & { photos?: unknown[] };
type PageRow = PageDto & { status?: string };
type MemberRow = UserDto & { email?: string; checkinCount?: number };
export type FriendInfo = { name: string; url: string; avatar: string; desc: string };

export type AdminRecords =
  | { tab: "albums"; rows: AlbumRow[] }
  | { tab: "pages"; rows: PageRow[]; policies: LegalSettings | null; linked: number[] }
  | { tab: "friends"; rows: FriendDto[]; info: Partial<FriendInfo> | null }
  | { tab: "users"; rows: MemberRow[]; page: number; pages: number; search: string };

export type RecordTab = AdminRecords["tab"];
export function isRecordTab(tab: string): tab is RecordTab {
  return tab === "albums" || tab === "pages" || tab === "friends" || tab === "users";
}

type ResponseData = { success: boolean; data?: unknown };
type ReadList = (signal: AbortSignal) => Promise<ResponseData>;
type Sources = {
  albums: ReadList;
  pages: (signal: AbortSignal) => Promise<ResponseData & { legal?: unknown; linkedPages?: unknown }>;
  friends: ReadList;
  site: ReadList;
  users: (query: { page: number; pageSize: number; search: string }, signal: AbortSignal) =>
    Promise<ResponseData & { pagination?: { totalPages?: number; page?: number } }>;
};

const sources: Sources = {
  albums: albumsApi.list,
  pages: pagesApi.list,
  friends: friendsApi.list,
  site: signal => configApi.getSite("friends", signal),
  users: adminApi.getUsers,
};

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function validId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

// Require the fields used to identify and edit each kind of record. Reject
// duplicate keys before Svelte can attach an action to the wrong row.
function rows<T>(result: ResponseData, valid: (row: Record<string, unknown>) => boolean): T[] | null {
  const { success, data } = result;
  if (success !== true || !Array.isArray(data)) return null;
  const ids = new Set<number>();
  for (const row of data) {
    if (!object(row) || !validId(row.id) || ids.has(row.id) || !valid(row)) return null;
    ids.add(row.id);
  }
  return data as T[];
}

function friendInfo(site: ResponseData): Partial<FriendInfo> | null {
  if (site.success !== true || !object(site.data) || !object(site.data.friendApplyInfo)) return null;
  const info: Partial<FriendInfo> = {};
  for (const key of ["name", "url", "avatar", "desc"] as const) {
    const field = site.data.friendApplyInfo[key];
    if (field === undefined) continue;
    if (typeof field !== "string") return null;
    info[key] = field;
  }
  return info;
}

/** Start the data request on selection, in parallel with the lazy component.
 * Only the latest selection may replace the displayed rows or end its spinner. */
export function createRecordReader(api = sources) {
  const current = createLatestRead();

  async function load(tab: RecordTab, signal: AbortSignal, page: number, search: string): Promise<AdminRecords | null> {
    switch (tab) {
      case "albums": {
        const albums = rows<AlbumRow>(await api.albums(signal), row =>
          typeof row.title === "string" && isAccessMode(row.permissionType));
        return albums && { tab, rows: albums };
      }
      case "pages": {
        const result = await api.pages(signal);
        const pages = rows<PageRow>(result, row => typeof row.title === "string" &&
          typeof row.slug === "string" && typeof row.content === "string" && typeof row.draft === "boolean");
        const linked = result.linkedPages ?? [];
        const policies = parseLegal(result.legal);
        if (!pages || !Array.isArray(linked) || !linked.every(validId) || (result.legal != null && !policies)) return null;
        return { tab, rows: pages, policies, linked };
      }
      case "friends": {
        const [list, site] = await Promise.all([
          api.friends(signal), api.site(signal).then(friendInfo, () => null),
        ]);
        const friends = rows<FriendDto>(list, row => typeof row.name === "string" &&
          typeof row.url === "string" && (row.accepted === 0 || row.accepted === 1));
        // A failed settings read must not turn fallback text into saved configuration.
        return friends && { tab, rows: friends, info: site };
      }
      case "users": {
        if (!validId(page)) return null;
        while (!signal.aborted) {
          const result = await api.users({ page, pageSize: 30, search }, signal);
          const users = rows<MemberRow>(result, row => typeof row.username === "string" &&
            (row.role === "admin" || row.role === "superadmin" || row.role === "user") &&
            (row.status === "active" || row.status === "banned"));
          const total = result.pagination?.totalPages ?? 1;
          if (!users || !Number.isSafeInteger(total) || total < 0 ||
              (result.pagination?.page !== undefined && result.pagination.page !== page)) return null;
          const pages = Math.max(1, total);
          if (page <= pages) return { tab, rows: users, page, pages, search };
          // A deletion can leave the current page beyond the last result.
          page = pages;
        }
        return null;
      }
    }
  }

  async function read(tab: RecordTab, commit: (data: AdminRecords | null) => void, page = 1, search = "") {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await current.read(controller => {
        timer = setTimeout(() => controller.abort(), 30_000);
        return load(tab, controller.signal, page, search);
      }, commit);
    } finally {
      clearTimeout(timer);
    }
  }
  return { read, cancel: current.cancel };
}
