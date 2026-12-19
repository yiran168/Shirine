export function emptyMoment() {
  return { id: 0, content: "", mood: "✨", location: "", photos: [] as { src: string; alt: string }[], tags: "", pinned: false, draft: false, imageUrl: "" };
}
export type MomentForm = ReturnType<typeof emptyMoment>;
