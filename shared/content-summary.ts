import { memberContent } from "./member-content";
import { audioCaptions, publicExcerpt } from "./content-excerpt";

// Descriptions are displayed as text. Remove links before the media signer
// runs, so repeating a restricted cover in a caption never reveals its key.
export function readerSummary(value: string, signedIn: boolean) {
  return publicExcerpt(memberContent(value,signedIn,false))
    .replace(/(?:\/\/|data:[a-z0-9.+-]+\/)\S+/gi," ").replace(/\s+/g," ").trim();
}

export function momentSummary(markdown: string) {
  // Preserve public track names even when the database cuts a directive
  // inside its src. Remove the attributes before filtering other media.
  const source = audioCaptions(memberContent(markdown, false, false))
    .replace(/^[ \t]*:(?:audio|video|github)[^\r\n]*/gmi, " ")
    .replace(/(?:https?:\/\/|\/\/|data:|\/api\/)[^\s<>"')]+/gi, " ");
  return Array.from(publicExcerpt(source).replace(/\s+/g," ").trim().slice(0, 400)).slice(0,180).join("");
}
