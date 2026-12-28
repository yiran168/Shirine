import type { Snippet } from "svelte";
import type { PendingDialog } from "@utils/admin-panel.svelte";
import type { AdminRecords, RecordTab } from "@utils/admin-records";
import type { uploadFile } from "@services/api";

export type RecordPage<T extends RecordTab> = Extract<AdminRecords, { tab: T }>;
export interface RecordPanel {
  changed(): boolean;
  busy(): boolean;
}

export interface RecordProps<T extends RecordTab> {
  records?: RecordPage<T>;
  adminLang: string;
  loading: boolean;
  failed: boolean;
  errorMsg: string;
  signingOut: boolean;
  savingContent: boolean;
  showMessage: (message: string, isError?: boolean) => void;
  submitContent: (write: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
}

export interface EditorProps {
  editor: boolean;
  manager: boolean;
  mediaStorage: string;
  changeMediaStorage: () => void;
  pendingUploads: number;
  pendingDialog: PendingDialog;
}

export interface AlbumProps extends RecordProps<"albums">, EditorProps {
  openComments: (target: string, title: string) => void;
  copyToClipboard: (text: string) => Promise<void>;
  uploadFile: (file:File,destination?:string)=>ReturnType<typeof uploadFile>;
  handleGenericUpload: (event: Event, uploaded: (url: string) => void) => Promise<void>;
}
export interface PageProps extends RecordProps<"pages">, EditorProps {
  owner: boolean;
  handleSeedPresets: (overwrite?: boolean) => Promise<void>;
  uploadWritingFiles: (files: File[], destination: string) => Promise<string[]>;
}
export interface MemberProps extends RecordProps<"users"> {
  owner: boolean;
  manager: boolean;
  search: string;
  query: string;
  loadUsers: (page: number, search: string) => Promise<void>;
  listPager: Snippet<[number, number, (next: number) => void]>;
}
