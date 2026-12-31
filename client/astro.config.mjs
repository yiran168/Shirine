import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import cloudflare from "@astrojs/cloudflare";
import mdx from "@astrojs/mdx";
import svelte from "@astrojs/svelte";
import { pluginCollapsibleSections } from "@expressive-code/plugin-collapsible-sections";
import { pluginLineNumbers } from "@expressive-code/plugin-line-numbers";
import swup from "@swup/astro";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import expressiveCode from "astro-expressive-code";
import icon from "astro-icon";
import { adminStyles, deferredAdminStyles } from "./admin-styles.mjs";
import { readerStyleFilter, installReaderStyles } from "./shell-styles.mjs";
import { browserChunks } from "./browser-chunks.mjs";
import { assetRecovery, mascotBootstrap } from "./inline-scripts.mjs";
import { adminNavigationLabels } from "./src/i18n/navigation-labels.ts";
import { readerIcons } from "./reader-icons.mjs";
import { readingImages } from "./reading-images.mjs";
import { lockedScenes, momentPreviews } from "./moment-previews.mjs";
import { ownerPreviews, packagedMascot, presetMedia } from "./public-assets.mjs";
import { expressiveCodeConfig } from "./src/config/expressiveCodeConfig.ts";
import { resolvedFontOptions } from "./src/config/fontConfig.ts";
import { musicConfig, resolveMusicOptions } from "./src/config/musicConfig.ts";
import { sidebarConfig } from "./src/config/sidebarConfig.ts";
import { siteConfig } from "./src/config/siteConfig.ts";
import { pluginCustomCopyButton } from "./src/plugins/expressive-code/custom-copy-button.ts";
import { pluginLanguageBadge } from "./src/plugins/expressive-code/language-badge.ts";
import iconManifest from "./src/generated/icon-manifest.json" with {
	type: "json",
};
import iconCollections from "./src/generated/local-icon-collections.json" with {
	type: "json",
};
import { createSiteMarkdownProcessor } from "./src/utils/markdown-processor.mjs";

// Iconify adds the parent of every requested alias to the bundle automatically.
// Request it once, keeping both names available for SSR and the browser.
const astroIcons = Object.fromEntries(
	Object.values(iconCollections).map(({ prefix, aliases }) => {
		const names = iconManifest[prefix];
		const parents = new Set(names.map((name) => aliases?.[name]?.parent));
		return [prefix, names.filter((name) => !parents.has(name))];
	}),
);

const musicWidgetEnabled =
	sidebarConfig.enable &&
	sidebarConfig.components.some(
		(widget) => widget.type === "music" && widget.enable,
	);
const musicFeatureEnabled =
	resolveMusicOptions(musicConfig) !== null && musicWidgetEnabled;

const musicSidebarModuleId = "virtual:shirine-music-sidebar";
const resolvedMusicSidebarModuleId = `\0${musicSidebarModuleId}`;

const optionalMusicSidebarPlugin = {
	name: "shirine-optional-music-sidebar",
	enforce: "pre",
	resolveId(source) {
		return source === musicSidebarModuleId
			? resolvedMusicSidebarModuleId
			: null;
	},
	load(id) {
		if (id !== resolvedMusicSidebarModuleId) return null;
		return musicFeatureEnabled
			? 'export { default } from "/src/components/organisms/music/MusicSidebar.astro";'
			: "export default null;";
	},
	generateBundle(_options, bundle) {
		if (!musicFeatureEnabled) {
			for (const fileName of Object.keys(bundle)) {
				if (
					fileName.includes("MusicSidebarClient") ||
					fileName.startsWith("_astro/music.") ||
					fileName.includes("/music.")
				) {
					delete bundle[fileName];
				}
			}
		}
	},
};

const isBuildCommand = process.argv.includes("build");
const isDevCommand = process.argv.includes("dev");
const workspaceStyles = adminStyles();
const previews = momentPreviews(isBuildCommand);
const scenes = await lockedScenes();
const ownerImages = ownerPreviews(isBuildCommand);
const images = await readingImages(isBuildCommand);
const mascot = packagedMascot(isBuildCommand);

const prismVirtualPlugin = {
	name: "vite-plugin-astro-cloudflare-prism-virtual",
	resolveId(id) {
		if (id === "virtual:astro-cloudflare:prism") {
			return "\0virtual:astro-cloudflare:prism";
		}
	},
	load(id) {
		if (id === "\0virtual:astro-cloudflare:prism") {
			return "export const bundledLanguages = {};\nexport default bundledLanguages;";
		}
	},
};

const shikiVirtualPlugin = {
	name: "vite-plugin-astro-cloudflare-shiki-virtual",
	enforce: "pre",
	resolveId(id) {
		if (id.includes("rehype-shiki")) {
			return "\0virtual:astro-cloudflare:rehype-shiki";
		}
	},
	load(id) {
		if (id === "\0virtual:astro-cloudflare:rehype-shiki") {
			return "export const rehypeShiki = () => () => {};\nexport default rehypeShiki;";
		}
	},
};

// Astro's client-only island discovers these imports after blocking styles.
// Follow the client build's static edges only. Dynamic imports include the
// whole admin workspace and must stay behind the session check.
const clientImports = new Map();
const lazyImports = new Map();
const clientSheets = new Map();
const adminPreloadPlugin = {
	name: "shirine-admin-preload",
	generateBundle(_options, bundle) {
		for (const chunk of Object.values(bundle)) {
			if (chunk.type === "chunk" && chunk.fileName.startsWith("_astro/")) {
				clientImports.set(chunk.fileName, chunk.imports);
				lazyImports.set(chunk.fileName, chunk.dynamicImports);
				clientSheets.set(chunk.fileName, new Set(chunk.viteMetadata?.importedCss ?? []));
			}
		}
	},
};

// Only remove links covered by the shared stylesheet or their lazy import.
function dedupeComponentStyles(manifest, dir) {
	const sources = new Map();
	const read = file => {
		if (!sources.has(file)) sources.set(file, readFileSync(join(fileURLToPath(dir), file), "utf8").trim());
		return sources.get(file);
	};
	// AccountDialogs initially renders no panel. Only defer CSS when the
	// matching panel is lazy and Vite schedules that exact asset on import.
	const host = manifest.entryModules["@components/auth/AccountDialogs.svelte"];
	const authStyles = new Set();
	if (host && lazyImports.has(host)) {
		const panels = new Set(lazyImports.get(host).map(file => file.split(".")[0]));
		for (const name of read(host).match(/_astro\/(?:AuthModal|AvatarModal|UserDrawer)\.[\w-]+\.css/g) ?? []) {
			if (panels.has(name.split(".")[0])) authStyles.add(name);
		}
	}
	const filter = readerStyleFilter(read);
	for (const page of manifest.routes) {
		if (!page.styles?.length) continue;
		page.styles = filter(page.styles.filter(style =>
			style.type !== "external" || !authStyles.has(style.src)));
	}
}

function modulePreloads(manifest, ...entries) {
	const assets = new Set();
	function collect(file) {
		if (assets.has(file) || !clientImports.has(file)) return;
		assets.add(file);
		for (const dependency of clientImports.get(file)) collect(dependency);
	}
	for (const entry of entries) collect(entry);
	collect(manifest.entryModules["@astrojs/svelte/client.js"]);
	return [...assets].filter((file) => /^_astro\/[\w.-]+\.js$/.test(file)).join(",");
}

function adminPreloads(manifest, dir) {
	const login = manifest.entryModules["@components/admin/AdminEntry.svelte"];
	// Astro also hoists workspace styles into the login page. Drop only the
	// files that Vite already schedules when their lazy modules are opened.
	const page = manifest.routes.find(({ routeData }) => routeData.route === "/admin");
	if (page && login) {
		const script = (file) => readFileSync(join(fileURLToPath(dir), file), "utf-8");
		const initial = Object.entries(manifest.entryModules)
			.filter(([id]) => id === "@astrojs/svelte/client.js" || id.replaceAll("\\", "/").endsWith("/features/pio/Live2DControl.svelte"))
			.map(([, file]) => file);
		const deferred = deferredAdminStyles({
			login, initial, imports: clientImports, lazy: lazyImports, css: clientSheets, read: script,
		});
		const previews = [...clientImports.keys()].filter(file => /^_astro\/formula-runtime\.[\w-]+\.js$/.test(file))
			.map(script);
		page.styles = page.styles.filter(style => {
			if (style.type !== "external") return true;
			// Math and diagram styles are scheduled by the editor's dynamic
			// preview imports. Never remove a sheet without that lazy reference.
			if (/^_astro\/(dynamic-formula|mermaid)\.[\w-]+\.css$/.test(style.src)) {
				return !previews.some(source => source.includes(style.src));
			}
			return !deferred.has(style.src);
		});
	}
	return modulePreloads(manifest, login);
}

const cloudflareWorkerManifestIntegration = {
	name: "astro-cloudflare-worker-manifest-fix",
	hooks: {
		"astro:build:ssr": ({ manifest }) => {
			cloudflareWorkerManifestIntegration._manifest = manifest;
		},
		"astro:build:done": ({ dir, logger }) => {
			const ssrManifest = cloudflareWorkerManifestIntegration._manifest;
			if (!ssrManifest) return;
			const workerFile = join(fileURLToPath(dir), "_worker.js", "index.js");
			if (!existsSync(workerFile)) return;
			dedupeComponentStyles(ssrManifest, dir);
			let content = readFileSync(workerFile, "utf-8");
			content = content.replaceAll("@@SHIRINE_ADMIN_PRELOAD@@", adminPreloads(ssrManifest, dir));
			workspaceStyles.install(ssrManifest, fileURLToPath(dir));
			const readerStyle = installReaderStyles(ssrManifest, fileURLToPath(dir));
			// MDX can also propagate the original link from the server module.
			if (readerStyle) content = content.replaceAll(
				JSON.stringify("/" + readerStyle.src), JSON.stringify("/" + readerStyle.output));
			// Resolve exactly the stylesheet the renderer will emit, after the
			// admin split. Never hint the full reader bundle to a login page.
			for (const [route, token, prefix] of [
				["/", "@@SHIRINE_PUBLIC_CSS@@", "index."],
				["/admin", "@@SHIRINE_ADMIN_CSS@@", "admin-shell."],
			]) {
				const page = ssrManifest.routes.find(item => item.routeData.route === route);
				const sheet = page?.styles?.find(style => style.type === "external" &&
					style.src.startsWith("_astro/" + prefix) && /^_astro\/[\w.-]+\.css$/.test(style.src));
				content = content.replaceAll(token, sheet?.src ?? "");
			}
			const component = path => Object.entries(ssrManifest.entryModules)
				.find(([id]) => id.replaceAll("\\", "/").endsWith(path))?.[1];
			// The toolbar always needs the local icons. Hint only its static import,
			// so a future lazy icon set stays deferred. The mascot controller still
			// decides whether this visitor wants to download the model.
			const toolbar = component("/organisms/DisplaySettings.svelte");
			const icons = clientImports.get(toolbar)?.find(file => /^_astro\/Icon\.[\w-]+\.js$/.test(file));
			content = content.replaceAll("@@SHIRINE_MENU_PRELOAD@@", modulePreloads(ssrManifest,
				component("/organisms/UserNavMenu.svelte"), component("/features/pio/Live2DControl.svelte"), icons));
			if (content.includes("@@ASTRO_MANIFEST_REPLACE@@")) {
				const replaceExp = /['"`]@@ASTRO_MANIFEST_REPLACE@@['"`]/g;
				content = content.replace(replaceExp, () => JSON.stringify(ssrManifest));
				logger.info("Injected serialized SSR manifest into Cloudflare worker bundle.");
			}
			writeFileSync(workerFile, content, "utf-8");

			const routesFile = join(fileURLToPath(dir), "_routes.json");
			const routesConfig = {
				version: 1,
				include: ["/*"],
				exclude: [
					"/_astro/*",
					// Keep preset MP3/WAV requests on the Pages worker so it can
					// serve real byte ranges. Images continue to use static delivery.
					"/assets/anime/*",
					"/assets/avatars/*",
					"/assets/images/*",
					"/assets/moments/*",
					"/assets/music/cover/*",
					"/assets/projects/*",
					"/avatars/*",
					"/images/*",
					"/favicon/*",
					"/logo/*",
					"/pio/*"
				]
			};
			writeFileSync(routesFile, JSON.stringify(routesConfig, null, 2), "utf-8");
			logger.info("Generated optimized wildcard _routes.json for Cloudflare Pages.");
		},
	},
};

// https://astro.build/config
export default defineConfig({
	site: siteConfig.site || undefined,
	base: siteConfig.base ?? "/",
	output: "server",
	adapter: cloudflare({
		workerEntryPoint: { path: "./src/worker-entry.ts" },
		platformProxy: {
			enabled: !(isDevCommand && process.env.SHIRINE_LOCAL_API === "1"),
		},
		imageService: "custom",
	}),
	image: { service: { entrypoint: "./src/utils/static-image-service.ts" } },
	trailingSlash: "ignore",
	integrations: [
		swup({
			theme: false,
			// Rendering the mascot can keep the main thread busy indefinitely.
			// Bind navigation without waiting for an idle period or window.load.
			loadOnIdle: false,
			ignore: [
				'a[href="#"], a[download]',
				/^\/(?:admin|api|_astro|assets|avatars|images|pio)(?:[/?#]|$)/,
				/^\/(?:(?:rss|atom|sitemap-[\w-]+)\.xml|(?:robots|llms(?:-full)?)\.txt)(?:[?#]|$)/,
			],
			// Main content stays readable until the replacement has arrived.
			animationClass: false,
			containers: ["main", "#toc", "#config-carrier"],
			smoothScrolling: false,
			cache: false,
			preload: false,
			accessibility: true,
			updateHead: {
				awaitAssets: false,
				persistTags:
					"link[rel=stylesheet]:not([data-swup-optional]), style:not([data-swup-optional]), script[data-asset-recovery]",
			},
			updateBodyClass: false,
			globalInstance: true,
			animateHistoryBrowsing: false,
			skipPopStateHandling: (event) => Boolean(event.state?.url?.includes("#")),
		}),
		icon({
			include: astroIcons,
		}),
		expressiveCode({
			themes: [
				expressiveCodeConfig.lightTheme ?? expressiveCodeConfig.theme,
				expressiveCodeConfig.darkTheme ?? expressiveCodeConfig.theme,
			],
			plugins: [
				pluginCollapsibleSections(),
				pluginLineNumbers(),
				pluginLanguageBadge(),
				pluginCustomCopyButton(),
			],
			defaultProps: {
				wrap: true,
				overridesByLang: {
					shellsession: {
						showLineNumbers: false,
					},
				},
			},
			styleOverrides: {
				codeBackground: "var(--codeblock-bg)",
				borderRadius: "0.75rem",
				borderColor: "none",
				codeFontSize: "0.875rem",
				codeFontFamily: "var(--m3e-font-mono-family)",
				codeLineHeight: "1.5rem",
				frames: {
					editorBackground: "var(--codeblock-bg)",
					terminalBackground: "var(--codeblock-bg)",
					terminalTitlebarBackground: "var(--codeblock-topbar-bg)",
					editorTabBarBackground: "var(--codeblock-topbar-bg)",
					editorActiveTabBackground: "none",
					editorActiveTabIndicatorBottomColor: "var(--primary)",
					editorActiveTabIndicatorTopColor: "none",
					editorTabBarBorderBottomColor: "var(--codeblock-topbar-bg)",
					terminalTitlebarBorderBottomColor: "none",
				},
			},
			frames: {
				showCopyToClipboardButton: false,
			},
		}),
		svelte({
			compilerOptions: {
				cssHash: ({ css, hash }) => `svelte-${hash(css)}`,
				warningFilter: () => !isDevCommand,
			},
		}),
		mdx({
			syntaxHighlight: false,
			optimize: true,
		}),
		previews.integration,
		ownerImages.integration,
		images.integration,
		mascot.integration,
		cloudflareWorkerManifestIntegration,
	],
	markdown: {
		syntaxHighlight: false,
		processor: createSiteMarkdownProcessor(ownerImages.manifest),
	},
	vite: {
		// Astro check and the dev server use different Vite options. Keep
		// their optimized dependencies apart while a preview tab stays open.
		...(isDevCommand ? { cacheDir: fileURLToPath(new URL("./node_modules/.vite-dev", import.meta.url)) } : {}),
		define: {
			__SHIRINE_MOMENT_PREVIEWS__: JSON.stringify(previews.manifest),
			__SHIRINE_LOCK_SCENES__: JSON.stringify(scenes),
			__SHIRINE_OWNER_IMAGES__: JSON.stringify(ownerImages.manifest),
			__SHIRINE_READING_IMAGES__: JSON.stringify(images.manifest),
			__SHIRINE_PACKED_MASCOT__: JSON.stringify(mascot.src),
			__SHIRINE_MASCOT_HOST__: JSON.stringify(mascot.host),
			__SHIRINE_MASCOT_BOOTSTRAP__: JSON.stringify(mascotBootstrap()),
			__SHIRINE_ASSET_RECOVERY__: JSON.stringify(assetRecovery()),
			__SHIRINE_ADMIN_NAV_LABELS__: JSON.stringify(adminNavigationLabels()),
			__SHIRINE_PRESET_MEDIA__: JSON.stringify(presetMedia()),
		},
		resolve: {
			alias: [
				{
					find: "@",
					replacement: fileURLToPath(new URL("./src", import.meta.url)),
				},
				{
					find: /^@iconify\/svelte$/,
					replacement: fileURLToPath(
						new URL(
							"./src/components/atoms/display/Icon.svelte",
							import.meta.url,
						),
					),
				},
			],
		},
		plugins: [
			workspaceStyles.plugin,
			{
				name: "shirine-reader-cover",
				enforce: "pre",
				transform(css, id) {
					// Cache one public landscape in the reader sheet. Astro's
					// define:vars would repeat it on every node in the layout.
					if (!scenes.length || !id.endsWith("/styles/reader-covers.css")) return;
					return { code: `:root{--cover-placeholder:url("${scenes[0]}")}\n${css}`, map: null };
				},
			},
			browserChunks,
			readerIcons(iconCollections),
			adminPreloadPlugin,
			optionalMusicSidebarPlugin,
			prismVirtualPlugin,
			shikiVirtualPlugin,
			tailwindcss(),
		],
		optimizeDeps: {
			include: [
				"markdown-it",
				"sanitize-html",
				"mermaid",
				"@panzoom/panzoom",
				"overlayscrollbars",
				"@fancyapps/ui",
			],
		},
		build: {
			minify: true,
		},
	},
});
