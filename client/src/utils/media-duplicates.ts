import { stripExifFromBuffer } from "../../../shared/exif";
import { digest, resumeFor } from "../../../shared/transfer";
import { imageLimit, imageType } from "../../../shared/image-type";
import { browserStorage } from "./browser-storage";
import { estimatedBytes, type MediaFile } from "./media-library";

export function imageIdentity(file: MediaFile) {
  if (file.isPreset) return;
  const sig = file.key.match(
    /(?:^|\/)uploads\/([a-f\d]{40})-[a-f\d]{8}(?:-(?:[a-f\d]{4}-){3}[a-f\d]{12})?\.(?:png|jpe?g|webp|gif|avif)$/i,
  );
  return sig ? sig[1].toLowerCase() + ":" + file.size : undefined;
}

export async function localImageIdentity(file: File) {
  if (file.size > imageLimit || file.type.startsWith("audio/")) return;
  const buffer = await file.arrayBuffer();
  const type = imageType(buffer);
  if (!type) return;
  const stripped = stripExifFromBuffer(buffer, type);
  return (await digest(stripped, "SHA-1")) + ":" + stripped.byteLength;
}

export function duplicateImages(files: MediaFile[]) {
  const groups = new Map<string, MediaFile[]>();
  const index = new Map<string, number>();
  let extra = 0,
    count = 0;
  for (const file of files) {
    const id = imageIdentity(file);
    if (!id) continue;
    const group = groups.get(id) ?? [];
    group.push(file);
    groups.set(id, group);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    count++;
    for (const [i, file] of list.entries()) {
      index.set(file.key, count);
      if (i) extra += estimatedBytes(file);
    }
  }
  return { index, count, extra, known: new Set(groups.keys()) };
}

type Completed = { key: string; until: number };

// A retry includes failed files only. Keep the receipts of earlier successes
// with the failure list so that finishing it removes exactly those receipts.
export function settleMediaReceipts(
  history: { complete(saved: Map<string, string>): void },
  previous: Map<string, string> | undefined,
  current: Map<string, string>,
  retry: boolean,
  filesFailed: boolean,
) {
  if (filesFailed) return new Map([...(previous ?? []), ...current]);
  if (current.size) history.complete(current);
  if (!retry) return previous;
  if (previous?.size) history.complete(previous);
}

export function batchHistory(actor: number, storage: string) {
  const name = "shirine:media-batch:" + actor + ":" + storage;
  function read() {
    try {
      const data: Record<string, Completed> = JSON.parse(browserStorage.getItem(name) || "{}");
      return Object.fromEntries(
        Object.entries(data)
          .filter(
            ([hash, row]) => /^[a-f\d]{64}$/.test(hash) && row?.until > Date.now() && typeof row.key === "string",
          )
          .slice(-500),
      );
    } catch {
      return {} as Record<string, Completed>;
    }
  }
  return {
    read,
    save(hash: string, key: string) {
      browserStorage.setItem(
        name,
        JSON.stringify({ ...read(), [hash]: { key, until: Date.now() + resumeFor * 1000 } }),
      );
    },
    complete(saved: Map<string, string>) {
      const pending = read();
      for (const [hash, key] of saved) if (pending[hash]?.key === key) delete pending[hash];
      if (Object.keys(pending).length) browserStorage.setItem(name, JSON.stringify(pending));
      else browserStorage.removeItem(name);
    },
    reset() {
      browserStorage.removeItem(name);
    },
  };
}
