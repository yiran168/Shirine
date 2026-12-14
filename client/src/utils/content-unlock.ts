/** Only the matching detail view should change after an inline unlock. */
export function listenForUnlock(target: string | undefined, onUnlock: () => void) {
	if (!target) return;
	const handle = (event: Event) => {
		const detail = (event as CustomEvent).detail;
		if (detail && `${detail.itemType}:${detail.postId}` === target) onUnlock();
	};
	window.addEventListener("shirine-content-unlocked", handle);
	return () => window.removeEventListener("shirine-content-unlocked", handle);
}
