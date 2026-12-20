import { expect, test } from "bun:test";
import { createTestEnv } from "../helpers/test-env";
import { focusAt, focusStyle, validFocus } from "../../shared/cover-focus";

test("points clamp to the image, never interpreting custom styles", () => {
  expect(focusAt(.833,.244)).toBe("83% 24%");
  expect(focusAt(-.3,1.4)).toBe("0% 100%");
  for(const bad of ["200% 5%",null,"50%;background:url(https://test)","10 20","50% 30%\n"]) {
    expect(validFocus(bad)).toBe(false);
    expect(focusStyle(bad,"top")).toBe("top");
  }
});
test("post, album and banner focus stay separate across list views, history and crop reset",async()=>{
  const env=createTestEnv();
  try {
    const {cookie}=await env.createSuperadmin();
    const api=async(path:string,body?:object,method=body?"PUT":"GET") =>
      env.requestJson("/api/"+path,{method,headers:{Cookie:cookie,"Content-Type":"application/json"},body:JSON.stringify(body)});
    const image="/assets/images/demo-avatar.webp";
    const common={title:"Crop",slug:"focus",description:"A test",content:"New",coverFocus:"80% 37%"};
    expect((await api("posts",{...common,image},"POST")).status).toBe(201);
    expect((await api("albums",{...common,cover:image,coverFocus:"17% 49%"},"POST")).status).toBe(200);
    const post=(await api("posts/1")).data.post;
    expect(post.coverFocus).toBe("80% 37%");
    expect((await api("posts?view=metadata")).data.data[0].coverFocus).toBe(post.coverFocus);
    expect((await api("albums")).data.data[0].coverFocus).toBe("17% 49%");
    expect((await api("albums/focus")).data.data.coverFocus).toBe("17% 49%");
    expect((await api("posts/1",{coverFocus:"5% 28%",editToken:post.editToken})).status).toBe(200);
    expect((await api("posts/1",{coverFocus:"",editToken:post.editToken})).status).toBe(409);
    expect(env.d1.sqlite.query("SELECT cover_focus FROM post_revisions").get()).toEqual({cover_focus:"80% 37%"});
    for (const path of ["posts/1","albums/1"]) {
      expect((await api(path,{coverFocus:"background:red"})).status).toBe(400);
      expect((await api(path,{coverFocus:""})).status).toBe(200);
    }
    const bannerFocus={desktop:"30% 0%",mobile:"80% 88%"};
    expect((await api("config/site",{bannerFocus})).status).toBe(200);
    expect((await api("config/site",{bannerFocus:{desktop:77}})).status).toBe(400);
    expect((await api("config/site")).data.data.site.bannerFocus).toEqual(bannerFocus);
  } finally{ env.close(); }
});
