import { afterEach, expect, test } from "bun:test";
import { listenForUnlock } from "../../client/src/utils/content-unlock";
import { renderDynamicMarkdown } from "../../client/src/utils/dynamic-markdown";
import { RegistrationReceipts } from "../../client/src/utils/registration-receipts";

test("registration restores the right request and countdown only within this dialog", () => {
  const receipts = new RegistrationReceipts();
  const email = "qa@example.com";
  const phone = "+8613800000000";
  const result = { challengeId: "mail", retryAfter: 60, expiresIn: 300 };
  receipts.save("email", email, result, "sent", 0);
  receipts.save("phone", phone, { ...result, challengeId: "sms" }, "texted", 5000);
  expect(receipts.get("email", "other@example.com", 9800)).toBeUndefined();
  expect(receipts.get("phone", email, 9800)).toBeUndefined();
  expect(receipts.get("email", email, 9800)).toEqual({ challengeId: "mail", notice: "sent", remaining: 51 });
  expect(receipts.get("phone", phone, 60000)).toEqual({ challengeId: "sms", notice: "texted", remaining: 5 });
  expect(receipts.get("email", email, 60000)?.remaining).toBe(0);
  expect(receipts.get("email", email, 299999)?.challengeId).toBe("mail");
  expect(receipts.get("email", email, 300000)).toBeUndefined();
  receipts.save("phone", phone, { ...result, challengeId: "new" }, "resent", 301000);
  expect(receipts.get("phone", phone, 305000)?.challengeId).toBe("new");
  expect(new RegistrationReceipts().get("phone", phone, 305000)).toBeUndefined();
});

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
});

test("each inline unlock updates only the corresponding post or album and stops on navigation", () => {
  const events = new EventTarget();
  Object.defineProperty(globalThis, "window", { configurable: true, value: events });
  const seen: string[] = [];
  const stop = ["post:5", "post:51", "album:5"].map(key => listenForUnlock(key, () => seen.push(key)));
  const emit = (itemType: string, postId: number | string) => events.dispatchEvent(
    new CustomEvent("shirine-content-unlocked", { detail: { itemType, postId } }),
  );
  emit("post", 5);
  emit("album", "5");
  emit("album", 51);
  expect(seen).toEqual(["post:5", "album:5"]);
  for (const unsubscribe of stop) unsubscribe?.();
  emit("post", 5);
  expect(seen).toHaveLength(2);
});

test("a points receipt alone only changes the matching badge, leaving password access pending", () => {
  const events = new EventTarget();
  Object.defineProperty(globalThis, "window", { configurable: true, value: events });
  const seen: string[] = [];
  const stop = listenForUnlock("album:7", () => seen.push("unlocked"), () => seen.push("paid"));
  const receipt = (itemType: string) => events.dispatchEvent(
    new CustomEvent("shirine-content-purchased", { detail: { itemType, postId: 7 } }),
  );
  receipt("post");
  receipt("album");
  expect(seen).toEqual(["paid"]);
  stop?.();
  receipt("album");
  expect(seen).toEqual(["paid"]);
});

test("Markdown used by previews and inline unlocks preserves headings, formatting and local images", () => {
  const html = renderDynamicMarkdown("# 湖畔日落\n\n**旅行日记**\n\n![风景](/images/albums/AcgExample/01.webp)\n\n## 城市夜景");
  expect(html).toContain('<h1 id="湖畔日落">湖畔日落</h1>');
  expect(html).toContain('<h2 id="城市夜景">城市夜景</h2>');
  expect(html).toContain("<strong>旅行日记</strong>");
  expect(html).toContain('src="/images/albums/AcgExample/01.webp"');
  expect(html).toContain('alt="风景"');
});
