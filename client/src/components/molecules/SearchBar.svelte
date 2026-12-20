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
}: {
	value?: string;
	expanded?: boolean;
	id?: string;
	name?: string;
	placeholder?: string;
	onfocus?: () => void;
} = $props();

let input: HTMLInputElement;

function expand() {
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

<div
    class="hidden lg:flex items-center h-10 rounded-full transition-all duration-300 top-app-bar__search-shell overflow-hidden relative z-30
           {expanded ? 'top-app-bar__search-shell--expanded w-60 md:w-72 bg-[var(--surface-container-highest)] border border-[var(--outline-variant)]/60 shadow-lg backdrop-blur-xl' : 'w-10 bg-transparent hover:bg-[var(--surface-container)]'}"
>
    <button type="button"
        class="w-10 h-10 flex items-center justify-center shrink-0 rounded-full cursor-pointer"
        aria-label={placeholder} aria-controls={id} aria-expanded={expanded}
        onclick={expand}>
        <Icon
            icon="material-symbols:search"
            class="pointer-events-none text-[1.25rem] transition-all text-[var(--on-surface)]"
        ></Icon>
    </button>
    <input
        bind:this={input}
        {id}
        {name}
        {placeholder}
        aria-label={placeholder}
        bind:value
        tabindex={expanded ? 0 : -1}
        {onfocus}
        class="h-full bg-transparent outline-0 text-[var(--on-surface)] caret-[var(--primary)] text-sm transition-all
               {expanded ? 'flex-1 pr-3 opacity-100' : 'w-0 opacity-0 pointer-events-none'}"
    />
</div>
