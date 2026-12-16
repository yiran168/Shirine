// Keep both styles in one lazy chunk. A separate small CSS-only import can
// disappear during Astro's inlining pass but remain in Vite's preload table.
import "@fancyapps/ui/dist/fancybox/fancybox.css";
import "../styles/fancybox-custom.css";

export { Fancybox } from "@fancyapps/ui";
