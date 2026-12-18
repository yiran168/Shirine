<script lang="ts">
/**
 * M3E SearchBar — 导航栏折叠式胶囊搜索条分子。
 * 折叠时为 40px 图标按钮，点击后展开为
 * w-48 胶囊输入条，失焦延迟自动折叠。value / expanded 可双向绑定，
 * 展开折叠交互细节全部内聚在此，Search 有机体只负责搜索与结果面板。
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
	oncollapse = () => {},
}: {
	value?: string;
	expanded?: boolean;
	id?: string;
	name?: string;
	placeholder?: string;
	onfocus?: () => void;
	oncollapse?: () => void;
} = $props();

let blurTimer: ReturnType<typeof setTimeout>;
let launcher: HTMLButtonElement;
let input: HTMLInputElement;

const expand = (): void => {
	clearTimeout(blurTimer);
	expanded = true;
	tick().then(() => { if (expanded) input?.focus(); });
};

function collapse() {
	clearTimeout(blurTimer);
	expanded = false;
	oncollapse();
}

function handleKey(event: KeyboardEvent) {
	if (event.key !== "Escape" || !expanded) return;
	event.preventDefault();
	collapse();
	launcher.focus({ preventScroll: true });
	clearTimeout(blurTimer);
}

// 失焦后延迟折叠，允许搜索结果点击先执行
const handleBlur = (): void => {
	blurTimer = setTimeout(collapse, 200);
};

const handleFocus = (): void => {
	clearTimeout(blurTimer);
	onfocus();
};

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
    <button type="button" bind:this={launcher}
        class="w-10 h-10 flex items-center justify-center shrink-0 rounded-full cursor-pointer"
        aria-label={placeholder} aria-controls={id} aria-expanded={expanded}
        onclick={expand} onkeydown={handleKey}>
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
        onkeydown={handleKey}
        bind:value
        tabindex={expanded ? 0 : -1}
        onfocus={handleFocus}
        onblur={handleBlur}
        class="h-full bg-transparent outline-0 text-[var(--on-surface)] caret-[var(--primary)] text-sm transition-all
               {expanded ? 'flex-1 pr-3 opacity-100' : 'w-0 opacity-0 pointer-events-none'}"
    />
</div>
