export async function readBoundedText(response: Response, limit: number) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error();
  const decoder = new TextDecoder();
  let content = "";
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      throw new Error();
    }
    content += decoder.decode(value, { stream: true });
  }
  return content + decoder.decode();
}

export async function readBoundedJson(response: Response, limit = 2_000_000) {
  return JSON.parse(await readBoundedText(response, limit));
}
