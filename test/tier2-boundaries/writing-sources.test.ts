import { expect, test } from "bun:test";
import { annotateDraft,publicReference,sourceNotes } from "../../shared/writing-sources";

const sources = [
  { title:"资料 [1]",url:"https://docs.example/entry_(a)",excerpt:"已核对的资料" },
  { title:"其他资料",url:"",excerpt:"摘录" },
];
test("citation links stay local and private excerpts cannot enter the notes", () => {
  expect(sourceNotes(sources)).toEqual(sources.map(({ title,excerpt }) => ({title,excerpt})));
  expect(publicReference(sources[0].url)).toBe("https://docs.example/entry_%28a%29");
  for (const url of ["javascript:void(0)","http://example.org/","https://u:p@example.org/",
    "https://photos.r2.dev/file","https://docs.example/api/blob/picture","https://localhost/path",
    "https://docs.example/a?X-Amz-Signature=XXX","https://docs.example/a?token=xxx"]) expect(publicReference(url)).toBeNull();
  for (const excerpt of ["::: login\nreader material\n:::","   ","https://docs.example/path","api_key=private-value",
    "x".repeat(2001),"⟦URL9⟧"])
    expect(sourceNotes([{title:"Official",excerpt}])).toBeNull();
  expect(sourceNotes(Array(6).fill(sources[0]))).toBeNull();
});

test("numbered sources are deduplicated, ungrounded paragraphs are marked and fenced code is preserved", () => {
  const draft = annotateDraft("# Heading\n\nA [[S1]]\n\nB [[S1]][[S2]]\n\nC [[S8]]\n\nD [[CHECK]]\n\nE\n\n~~~\n[[S2]]\n~~~",sources,"Check","References");
  expect(draft).toMatchObject({checks:3,used:2});
  expect(draft.text).toContain("B 〔1〕〔2〕");
  expect(draft.text).toContain("C 〔Check〕");
  expect(draft.text).toContain("~~~\n[[S2]]\n~~~");
  expect(draft.text.match(/https:\/\//g)).toHaveLength(1);
  expect(draft.text).toContain("**References**");
  expect(draft.text).toContain("\\[1\\]");
  expect(draft.text).toEndWith("〔2〕其他资料");
});


test("the model cannot invent active references or remote images in a sourced draft",()=>{
  const input=[
    "# Heading [[S1]]",
    "A [made up source](https://unverified.example/doc) [[S1]]",
    "",
    "![Image](//cdn.example/marker) [[S2]]",
    "",
    "Text https://bad.example/a?signature=untrusted [[S1]]",
    "",
    "Other [[S0]] [[S-1]]",
    "",
    "~~~",
    "https://code.example/example",
    "~~~",
  ].join("\n");
  const result=annotateDraft(input,sources,"Check","References");
  expect(result.text).not.toMatch(/unverified\.example|cdn\.example|bad\.example|\[\[S/);
  expect(result.text).toStartWith("# Heading\n");
  expect(result.text).toContain("made up source");
  expect(result.text).toContain("https://code.example/example");
  expect(result.text).toContain("https://docs.example/entry_%28a%29");
  expect(result).toMatchObject({checks:4,used:2});
  expect(publicReference("https://docs.example/page?ref=token%3Dnot-public")).toBeNull();
});
