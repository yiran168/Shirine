<script lang="ts">
/**
 * M3E SearchBar — 导航栏折叠式胶囊搜索条分子。
 * 折叠时为 40px 图标按钮，点击后展开为
 * 胶囊输入条。父组件统一管理输入框和搜索结果之间的焦点。
 */
import Icon from "@iconify/svelte";
import { tick } from "svelte";

let {
	value = $bindable(""),
	expanded = $bindable(false),
	id = "search-input",
	name = "search",
	placeholder = "",
	onfocus = () => {},
	oncollapse,
}: {
	value?: string;
	expanded?: boolean;
	id?: string;
	name?: string;
	placeholder?: string;
	onfocus?: () => void;
	oncollapse?: () => void;
} = $props();

let input: HTMLInputElement;

function expand() {
	if (expanded && oncollapse) return oncollapse();
	expanded = true;
	void tick().then(() => { if (expanded) input?.focus(); });
}

$effect(() => {
	if (typeof document !== "undefined") {
		const navbar = document.getElementById("navbar");
		if (expanded) {
			navbar?.classList.add("navbar--search-expanded");
		} else {
			navbar?.classList.remove("navbar--search-expanded");
		}
	}
});
</script>

<!-- Keep the measured toolbar width stable while the field opens over the navigation. -->
<div class="hidden lg:block relative w-10 h-10 shrink-0">
    <div
        class="absolute right-0 top-0 flex items-center h-10 rounded-full top-app-bar__search-shell overflow-hidden z-30
               {expanded ? 'top-app-bar__search-shell--expanded w-60 md:w-72 bg-[var(--surface-container-highest)] border border-[var(--outline-variant)]/60 shadow-lg backdrop-blur-xl' : 'w-10 bg-transparent hover:bg-[var(--surface-container)]'}"
    >
        <button type="button"
            class="w-10 h-10 flex items-center justify-center shrink-0 rounded-full cursor-pointer m3-state-layer"
            aria-label={placeholder} aria-controls={id} aria-expanded={expanded}
            onclick={expand}>
            <Icon
                icon="material-symbols:search"
                class="pointer-events-none text-[1.25rem] transition-all text-[var(--on-surface)]"
            ></Icon>
        </button>
        <input
            bind:this={input}
            type="search"
            {id}
            {name}
            {placeholder}
            aria-label={placeholder}
            bind:value
            inert={!expanded}
            tabindex={expanded ? 0 : -1}
            {onfocus}
            class="min-w-0 h-full bg-transparent outline-0 text-[var(--on-surface)] caret-[var(--primary)] text-sm transition-opacity
                   {expanded ? 'flex-1 pr-3 opacity-100' : 'w-0 opacity-0 pointer-events-none'}"
        />
    </div>
</div>

<style>
    .top-app-bar__search-shell {
        transition: width 185ms var(--control-out), background-color 130ms, box-shadow 140ms;
    }
    /* The shell clips its contents. Keep keyboard focus on the entire
       field, or inset it on the trigger when that button is focused. */
    .top-app-bar__search-shell > button:focus-visible {
        outline-offset: -3px;
    }
    .top-app-bar__search-shell:has(> input:focus) {
        outline: 2px solid var(--primary);
        outline-offset: -2px;
    }
    .top-app-bar__search-shell:has(> input:focus) > input {
        outline: none;
    }
    .top-app-bar__search-shell:not(.top-app-bar__search-shell--expanded) {
        transition-duration: 130ms;
    }
</style>
