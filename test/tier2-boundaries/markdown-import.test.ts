import { expect, test, spyOn } from "bun:test";
import { inspectMarkdown, documentChoices, transferMarkdown, type MarkdownPlan } from "../../client/src/utils/markdown-import";
import { imageFile, publicImageUrl, remoteImage } from "../../client/src/utils/import-media";
import { TestEnvironment } from "../helpers/test-env";

const png="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6wS8AAAAASUVORK5CYII=";
const bytes=Buffer.from(png,"base64");
function file(name:string,body:string|Buffer=bytes, type="image/jpeg") {
  const data=new File([body],name.split("/").at(-1)!,{type});
  if (name.includes("/")) Object.defineProperty(data,"webkitRelativePath",{value:name});
  return data;
}
const md=(text:string,name="note.md")=>file(name,text,"text/markdown");
const setup=()=>({signal:new AbortController().signal,done:new Map(),storage:"photo",
  remote:false,progress:()=>{},upload:async(file:File,bucket:string)=>({success:true,url:"/api/blob/_storage/"+bucket+"/"+file.name})});
const run=(plan:MarkdownPlan,options=setup())=>transferMarkdown(plan,plan.fields,options);
test("count unique images after resolving duplicates, including the last image", async()=>{
  const refs=Array.from({length:250},(_,i)=>"![](https://example.org/"+i+".jpg)").join("\n");
  const doc=md(refs+"\n![](https://example.org/1.jpg)");
  expect((await inspectMarkdown(doc,[])).assets).toHaveLength(250);
  const overflow=md(refs+"\n![](missing.jpg)");
  await expect(inspectMarkdown(overflow,[])).rejects.toMatchObject({reason:"mdCount"});
});

test("Markdown imports use the leading title, frontmatter, folder paths, captions and inline references",async()=>{
  const source=md([
    "---","title: Backup","description: Intro", "category: Notes","tags: [daily, art, daily]",
    "image: ../pics/a.jpg","pinned: true","draft: false","---","# **Photo** walk","","Hello",
    '![alt](../pics/a.jpg?v=4 "my title")', "![second][id]", "", '[id]: <../pics/a.jpg> "caption"',
    "", "![side](/root.png)", "![more](<a b.png>)",
    "", "`![code](missing.jpg)`", "", "```markdown", "![demo](missing.png)", "```", "",
    "![old](/api/blob/from-library.png)", "![cover](/assets/demo.webp)",
  ].join("\n"),"folder/notes/doc.md");
  const files=[source,file("folder/pics/a.jpg"),file("folder/root.png"),file("folder/notes/root.png"),file("folder/notes/a b.png")];
  const plan=await inspectMarkdown(source,files);
  expect(plan.missing).toHaveLength(0);
  expect(plan.assets).toHaveLength(3);
  const {draft}=await run(plan);
  expect(draft).toMatchObject({title:"Photo walk",description:"Intro",category:"Notes",tags:["daily","art"],draft:true,image:"/api/blob/_storage/photo/a.png"});
  expect(draft).not.toHaveProperty("pinned");
  expect(draft.content).toContain('![alt](/api/blob/_storage/photo/a.png "my title")');
  expect(draft.content).toContain('[id]: </api/blob/_storage/photo/a.png> "caption"');
  expect(draft.content).toContain('![more](</api/blob/_storage/photo/a b.png>)');
  expect(draft.content).toContain("![code](missing.jpg)");
  expect(draft.content).toContain("![demo](missing.png)");
  expect(draft.content).not.toContain("# **Photo**");
  expect(draft.content).toContain("/api/blob/from-library.png");
});
test("UTF-8, UTF-16, parser failures, missing or ambiguous local files prevent writes",async()=>{
  const sources=[md("text"),md("# hi\n\nhello","blog/b.md"),file("two.markdown",Buffer.from("\ufeff---\ntitle: 窗台\n---\n早上","utf16le"))];
  expect(documentChoices([...sources,file("a.png")])).toHaveLength(3);
  expect((await inspectMarkdown(sources[2],[])).fields.title).toBe("窗台");
  expect((await inspectMarkdown(sources[0],[])).fields.title).toBe("note");
  await expect(inspectMarkdown(file("bad.md",Buffer.from([0x80,0x80])),[])).rejects.toMatchObject({reason:"mdEncoding"});
  for(const header of ["a: &aa [x, y]\nb: *aa","title: x\ntitle: y","tags: ["]) {
    await expect(inspectMarkdown(md("---\n"+header+"\n---\nok"),[])).rejects.toMatchObject({reason:"mdHeader"});
  }
  const missing=await inspectMarkdown(md("![ok](ok.png) ![bad](bad.png) ![x](x.png)"),[file("ok.png"),file("x.png"),file("x.png")]);
  expect(missing.missing.map(err=>err.reason)).toEqual(["mdMissing","mdAmbiguous"]);
  const options=setup();
  await expect(run(missing,options)).rejects.toMatchObject({reason:"mdMissing"});
  expect(options.done.size).toBe(0);
});
test("duplicate embedded images upload once, leaving code examples and remote links intact",async()=>{
  const original="data:image/png;base64,"+png;
  const plan=await inspectMarkdown(md("![a]("+original+") ![b]("+original+") \n\n`"+original+"` ![remote](https://img.example/a.png)"),[]);
  expect(plan.assets).toHaveLength(2);
  expect(plan.external).toBe(1);
  const options=setup();
  const {draft}=await run(plan,options);
  expect(options.done.size).toBe(1);
  expect(draft.content.match(/\/api\/blob\//g)).toHaveLength(2);
  expect(draft.content).toContain("`"+original+"`");
  expect(draft.content).toContain("https://img.example/a.png");
  const bad=await inspectMarkdown(md("![fake](data:image/gif;base64,ZmFrZQ==)"),[]);
  await expect(run(bad)).rejects.toMatchObject({reason:"mdInvalid"});
});
test("unsafe origins stay unfetched and CORS errors preserve URLs and inform the writer",async()=>{
  for(const url of ["http://test.org","https://192.168.1.1/a","https://foo.local","https://localhost/",
    "https://[::1]/","https://a:b@site.org","https://site.org:999/","https://example.org/api/blob/file"])
    expect(publicImageUrl(url)).toBeNull();
  const calls:RequestInit[]=[];
  const mock=spyOn(globalThis,"fetch").mockImplementation(async(_url,init)=>{
    calls.push(init!);
    if(calls.length===1) throw new Error("CORS");
    if(calls.length===2) return new Response(bytes,{headers:{"Content-Length":"12000000"}});
    return new Response(bytes,{headers:{"Content-Type":"image/jpeg"}});
  });
  try {
    const plan=await inspectMarkdown(md("![a](https://img.example/x.png?token=hidden)"),[]);
    expect(calls.length).toBe(0);
    const first=await run(plan,{...setup(),remote:true});
    expect(first.draft.content).toContain("img.example/x.png");
    expect(first.warnings[0].reason).toBe("mdFetch");
    expect(first.warnings[0].item).not.toContain("hidden");
    expect(calls[0]).toMatchObject({credentials:"omit",referrerPolicy:"no-referrer",mode:"cors",redirect:"error"});
    await expect(remoteImage("https://img.example/b","test",new AbortController().signal)).rejects.toMatchObject({reason:"mdLargeImage"});
    const saved=await run(plan,{...setup(),remote:true});
    expect(saved.warnings).toHaveLength(0);
    expect(saved.draft.content).toContain("/api/blob/_storage/photo/remote-1.png");
  } finally {mock.mockRestore();}
});
test("actual bytes determine file names and content types, failure retry reuses completed transfers",async()=>{
  const plan=await inspectMarkdown(md("![a](a.jpg) ![b](b.png)"),[file("a.jpg"),file("b.png")]);
  const calls:string[]=[];
  const options={...setup(),upload:async(file:File,bucket:string)=>{
    calls.push(bucket+":"+file.name);
    return calls.length===2 ? {success:false,error:"quota"} : {success:true,url:"/api/blob/"+file.name+"?expires=123&signature="+"f".repeat(64)};
  }};
  await expect(run(plan,options)).rejects.toMatchObject({reason:"mdTransfer",item:"b.png · quota"});
  expect(options.done.size).toBe(1);
  expect((await run(plan,options)).draft.content).toBe("![a](/api/blob/a.png) ![b](/api/blob/b.png)");
  expect(calls).toEqual(["photo:a.png","photo:b.png","photo:b.png"]);
  await expect(imageFile(new Blob(["<svg onload='bad'>"]),"a.png")).rejects.toMatchObject({reason:"mdInvalid"});
  const large=await inspectMarkdown(md("a".repeat(1_000_000)+"\n\n![b](b.png)"),[file("b.png")]);
  await expect(run(large,options)).rejects.toMatchObject({reason:"mdLargeDoc"});
  expect(calls.length).toBe(3);
});
test("upload stores corrected type in R2 and refuses mislabeled text, SVG and cross-type audio",async()=>{
  const env=new TestEnvironment();
  try {
    const admin=await env.createSuperadmin();
    async function upload(f:File) {
      const form=new FormData();
      form.append("file",f);
      return env.requestJson("/api/upload",{method:"POST",headers:{Cookie:admin.cookie},body:form});
    }
    const result=await upload(file("photo.jpg"));
    expect(result.data).toMatchObject({type:"image/png",originalName:"photo.png"});
    expect(result.data.key.endsWith(".png")).toBe(true);
    expect((await env.storage.head(result.data.key))?.httpMetadata.contentType).toBe("image/png");
    for (const f of [file("a.png","<html>bad</html>","image/png"),file("a.svg","<svg></svg>","image/svg+xml"),
        file("sound.mp3",bytes,"audio/mpeg"),file("sound.mp3",bytes,"application/octet-stream")]) {
      const response=await upload(f);
      expect(response.status).toBe(400);
      expect(response.data.code).toMatch(/^UPLOAD_/);
    }
  } finally {env.close();}
});
