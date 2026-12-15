/** Only the matching detail view should change after an inline unlock. */
export function listenForUnlock(target: string | undefined, onUnlock: () => void, onPurchase?: () => void) {
	if (!target) return;
	const handle = (event: Event) => {
		const detail = (event as CustomEvent).detail;
		if (!detail || `${detail.itemType}:${detail.postId}` !== target) return;
		if (event.type === "shirine-content-purchased") onPurchase?.();
		else onUnlock();
	};
	window.addEventListener("shirine-content-unlocked", handle);
	if (onPurchase) window.addEventListener("shirine-content-purchased", handle);
	return () => {
		window.removeEventListener("shirine-content-unlocked", handle);
		if (onPurchase) window.removeEventListener("shirine-content-purchased", handle);
	};
}
