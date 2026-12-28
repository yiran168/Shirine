import { digest, partBytes, partCount, resumeFor } from "../../../shared/transfer";
import { readerHeaders } from "./session-headers";
import { browserStorage } from "../utils/browser-storage";

type Ticket = { until: number; ticket: string };
type Tickets = Record<string, Ticket>;
export type TransferUI = { actor: number; signal?: AbortSignal; progress?: (fraction: number) => void };
const ticketsKey = "shirine:pending-parts:v1";
const inFlight = new Set<string>();

function activeTickets(): Tickets {
  try {
    const all = JSON.parse(browserStorage.getItem(ticketsKey) || "{}");
    return Object.fromEntries(
      Object.entries(all as Tickets)
        .filter(
          ([key, ticket]) =>
            /^[\da-f]{64}$/.test(key) && ticket?.until > Date.now() && /^[\da-f-]{36}$/.test(ticket.ticket),
        )
        .slice(-50),
    );
  } catch {
    return {};
  }
}

// Persist opaque tickets only. Neither bytes, names, account IDs, links nor
// credentials are needed to reconnect after the user reselects the file.
const manifests = new WeakMap<File, Awaited<ReturnType<typeof hashFile>>>();
async function hashFile(file: File, signal?: AbortSignal) {
  const hashes: string[] = [];
  for (let i = 0; i < partCount(file.size); i++) {
    signal?.throwIfAborted();
    hashes.push(await digest(await file.slice(i * partBytes, (i + 1) * partBytes).arrayBuffer()));
  }
  return { name: file.name, size: file.size, type: file.type, hashes };
}

// File objects are immutable. Share digests between batch reconciliation,
// the transfer itself and retries without keeping any File alive.
export async function fileManifest(file: File, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const manifest = manifests.get(file) ?? (await hashFile(file, signal));
  manifests.set(file, manifest);
  return manifest;
}

export async function resumeFile(
  url: string,
  file: File,
  storage: string,
  preview: FormDataEntryValue | null,
  ui: TransferUI,
) {
  ui.signal?.throwIfAborted();
  const manifest = await fileManifest(file, ui.signal);
  const key = await digest(new TextEncoder().encode(JSON.stringify([ui.actor, storage, manifest])).buffer);
  // An independent simultaneous upload must not adopt the first one's key.
  // A previous interrupted upload, on the other hand, must reuse its ticket.
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  const run = () => transfer(url, file, storage, preview, ui, manifest, key);
  if (locks) return locks.request("shirine:upload:" + key, { signal: ui.signal }, run);
  if (inFlight.has(key)) return transfer(url, file, storage, preview, ui, manifest, crypto.randomUUID());
  inFlight.add(key);
  try {
    return await run();
  } finally {
    inFlight.delete(key);
  }
}

async function transfer(
  url: string,
  file: File,
  storage: string,
  preview: FormDataEntryValue | null,
  ui: TransferUI,
  manifest: Awaited<ReturnType<typeof fileManifest>>,
  key: string,
) {
  const { signal, progress } = ui;
  signal?.throwIfAborted();
  const all = activeTickets();
  const { ticket } = (all[key] ??= { until: Date.now() + (resumeFor - 120) * 1000, ticket: crypto.randomUUID() });
  browserStorage.setItem(ticketsKey, JSON.stringify(all));
  const send = async (path: string, body?: BodyInit, headers?: Record<string, string>) => {
    signal?.throwIfAborted();
    const deadline = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(180_000) : undefined;
    return fetch(url + "/resume" + path, {
      method: "POST",
      credentials: "include",
      body,
      headers: { ...headers, ...(ui.actor ? readerHeaders(ui.actor) : {}) },
      signal:
        deadline && signal && typeof AbortSignal.any === "function"
          ? AbortSignal.any([deadline, signal])
          : (signal ?? deadline),
    });
  };
  const done = async (res: Response) => {
    if (res.ok && (await res.clone().json())?.key) {
      const pending = activeTickets();
      if (pending[key]?.ticket === ticket) delete pending[key];
      browserStorage.setItem(ticketsKey, JSON.stringify(pending));
      progress?.(1);
    }
    return res;
  };
  const opened = await send("", JSON.stringify({ ...manifest, ticket, storage }), {
    "Content-Type": "application/json",
  });
  if (!opened.ok) return opened;
  const task = await opened.clone().json();
  if (task.key) return done(opened);
  if (
    !task.success ||
    typeof task.id !== "string" ||
    !/^[\da-f-]{36}$/.test(task.id) ||
    !Number.isInteger(task.received)
  )
    return new Response(null, { status: 502 });
  const count = manifest.hashes.length;
  let received = manifest.hashes.filter((_, i) => task.received & (1 << i)).length;
  progress?.(received / (count + 1));
  for (let i = 0; i < count; i++) {
    if (task.received & (1 << i)) continue;
    const response = await send(
      "/" + task.id + "/" + i,
      file.slice(i * partBytes, (i + 1) * partBytes, "application/octet-stream"),
    );
    if (!response.ok) return response;
    await response.body?.cancel();
    progress?.(++received / (count + 1));
  }
  const form = new FormData();
  if (preview instanceof Blob) form.append("thumbnail", preview, "preview.webp");
  return done(await send("/" + task.id + "/finish", form));
}
