import { getAdminText } from "../i18n/adminI18n";
import { getPermissionText } from "../i18n/permission";
import { videoDirective } from "./video-directive";

export type WritingExample = { id: string; label: string; source: string; hint?: string };

export function writingExamples(lang: string): WritingExample[] {
  const { writing, syntax: t } = getAdminText(lang);
  const sample = t.sample;
  const bilibili = videoDirective({ provider: "bilibili", id: "BV1GJ411x7h7", page: 1 });
  const youtube = videoDirective({ provider: "youtube", id: "dQw4w9WgXcQ", page: 1 });
  return [
    { id: "guide-basic", label: t.basic, source: [
      "## " + writing.h2, "### " + writing.h3,
      "**" + writing.bold + "** · *" + writing.italic + "* · ~~" + writing.strike + "~~",
      "> " + writing.quote, "- " + sample + " A\n- " + sample + " B",
      "[Shirine](/)",
    ].join("\n\n") },
    { id: "guide-table", label: writing.table, source:
      `| Markdown | ${t.result} |\n| --- | --- |\n| **A** | ${writing.bold} |\n| *B* | ${writing.italic} |` },
    { id: "guide-kbd", label: t.kbd, source:
      `<kbd>Ctrl</kbd> + <kbd>S</kbd> · ${writing.save}\n\nH<sub>2</sub>O · x<sup>2</sup>` },
    { id: "guide-image", label: writing.image, source: "![Shirine](/logo/icon.webp)" },
    { id: "guide-member", label: getPermissionText(lang).loginRequired, hint: t.memberHint, source:
      `${t.public}\n\n::: login\n${writing.member}\n:::\n` },
    { id: "guide-details", label: t.details, source:
      `<details>\n<summary>${t.details}</summary>\n\n**${sample}**\n\n</details>` },
    { id: "guide-code", label: writing.code, source: '```ts\nconst blog = "Shirine";\nconsole.log(blog);\n```' },
    { id: "guide-formula", label: writing.formula, source: "$E = mc^2$\n\n$$\n\\sum_{k=1}^n k = \\frac{n(n+1)}{2}\n$$" },
    { id: "guide-mermaid", label: "Mermaid", source:
      '```mermaid\nflowchart LR\n  A["Markdown"] --> B["HTML"]\n  B --> C["Shirine"]\n```' },
    { id: "guide-github", label: "GitHub", source: '::github{repo="yiran168/Shirine"}' },
    { id: "guide-video", label: writing.video, hint: t.videoHint, source: bilibili + "\n\n" + youtube },
  ];
}
