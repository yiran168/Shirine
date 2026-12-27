import { getContext, setContext } from "svelte";
import type { PublicationInput, StoredCheck } from "../../../../../shared/publication-check";

const context = Symbol("publicationCheck");
export type CheckInput = PublicationInput | StoredCheck;
type Check = (doc: CheckInput) => Promise<boolean>;
export function provideChecks(check: Check) {
  return setContext(context, check);
}
export function publicationCheck() {
  return getContext<Check>(context);
}
