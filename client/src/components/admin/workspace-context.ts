import { getContext, setContext } from "svelte";
import { createMediaApi } from "@services/media";
import { createStorageChoices } from "@services/storage";
import { createWorkspaceRequest } from "@services/workspace";
import { createWritingApi } from "@services/writing";

const context = Symbol("admin-workspace");

// AdminEntry remounts the dashboard on an account change. Its outstanding
// requests and masked storage catalog must stay with that instance.
export function provideWorkspace(actor: number | null) {
  const request = createWorkspaceRequest(actor);
  return setContext(context, {
    actor, request, writing: createWritingApi(request), storage: createStorageChoices(request),
    mediaApi: createMediaApi(request),
  });
}

export function workspace() {
  return getContext<ReturnType<typeof provideWorkspace>>(context);
}
