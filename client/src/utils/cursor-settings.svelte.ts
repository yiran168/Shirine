import { onMount } from "svelte";
import { defaultCursorEffect, readCursorEffect, type CursorEffect } from "../../../shared/cursor-effect";
import { saveCursorPreference, showCursorEffect, watchCursorPreferences, watchCursorSupport, type CursorState } from "./cursor-effects";
import "../styles/cursor-effects.css";

export function cursorSettings(surface: "guest" | "admin") {
  let site = $state.raw(defaultCursorEffect());
  let personal = $state.raw<CursorEffect | null>(null);
  let support = $state<CursorState>("mouseOnly");
  const current = $derived(personal ?? site);

  onMount(() => {
    const stopWatching = watchCursorPreferences(surface, (value, defaults) => {
      if (defaults) site = defaults;
      personal = value;
    });
    const stopMedia = watchCursorSupport(value => { support = value; });
    return () => { stopWatching(); stopMedia(); };
  });
  $effect(() => {
    if (support === "ready") return showCursorEffect(current);
  });
  return {
    get current() { return current; },
    get support() { return support; },
    get following() { return personal === null; },
    set(value: CursorEffect | null) {
      personal = value && readCursorEffect(value);
      saveCursorPreference(surface, personal);
    },
  };
}
