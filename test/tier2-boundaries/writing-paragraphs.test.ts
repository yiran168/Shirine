import { expect, test } from "bun:test";
import { applyParagraphs, paragraphRequest, planParagraphs, reviewParagraphs } from "../../client/src/utils/paragraph-review";

const source = [
  "# 标题","  风吹过树梢。  ","\x60\x60\x60ts\nconst CODE = 22;\n\nprivateCode()\n\x60\x60\x60",
  "第二段。","![图](/api/blob/uploads/key.webp)","[audio](/api/blob/audio/file.mp3)",
  "::: login\n::: tip\n\n只给会员\n\n:::\n仍然私有\n:::","$$\n\nx = a\n\n$$",
  "公式 $y$x","\x60key\x60","password=hidden","风吹过树梢。"
].join("\n\n").replaceAll("\n","\r\n");
test("AI receives only public prose, edits distinct occurrences and preserves CRLF, formatting and skipped paragraphs", () => {
  const plan = planParagraphs(source);
  expect(plan.map(p => p.text)).toEqual(["风吹过树梢。","第二段。","风吹过树梢。"]);
  const request = paragraphRequest("translate","post","token=another-secret",plan,"zh_CN");
  expect(JSON.parse(request.prompt).paragraphs).toHaveLength(3);
  expect(request.prompt).not.toMatch(/会员|私有|CODE|privateCode|api\/blob|key|hidden|another-secret|x = a/);
  const {changes,skipped} = reviewParagraphs(plan, JSON.stringify([
    {id: 3, text:"晚风吹过树梢。"}, {id: 1, text:"清风吹过树梢。"}, {id: 2, text:"拒绝这次修改。"},
  ]));
  expect(skipped).toBe(0);
  expect(applyParagraphs(source,changes,[3,1])).toBe(
    source.replace("  风吹过树梢。","  清风吹过树梢。").replace(/\r\n风吹过树梢。$/,"\r\n晚风吹过树梢。")
  );
  expect(applyParagraphs(source.replace("风","雪"),changes,[1])).toBeNull();
  expect(applyParagraphs(source,changes,[27])).toBeNull();
});

test("unsafe, missing, duplicate and truncated proposals are never used", () => {
  const plan = planParagraphs("AA\n\nBB\n\nCC");
  const duplicate = reviewParagraphs(plan,JSON.stringify([{id:1,text:"OK"},{id:1,text:"again"},{id:3,text:"same ID?"}]));
  expect(duplicate.skipped).toBe(2);
  expect(duplicate.changes.map(p=>p.id)).toEqual([3]);
  for(const text of ["::: login\nsecret\n:::", "[img](https://test)", "A\n\nB", "<video>", "https://site.test","\x60a\x60","$$125$$","","    ","[audio](/x)"]){
    const result = reviewParagraphs(plan,JSON.stringify([{id:2,text}]));
    expect(result.changes).toHaveLength(0);
  }
  expect(reviewParagraphs(plan,'[{"id":1,"text":"hi"}').changes).toEqual([]);
  expect(reviewParagraphs(plan,'\x60\x60\x60json\n[{"id":1,"text":"**AA**"}]\n\x60\x60\x60').changes[0].proposed).toBe("**AA**");
});

test("literal code, lists, tables, front matter and an unfinished member section are excluded", () => {
  const plan = planParagraphs("---\ntitle: secret\n---\n\n公开\n\n- nested\n\n|A|B|\n|---|---|\n|a|b|\n\n~~~\n::: login\n~~~\n\n::: login\n\nprivate");
  expect(plan.map(p=>p.text)).toEqual(["公开"]);
});
