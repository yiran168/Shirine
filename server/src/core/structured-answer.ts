import { readBoundedJson } from "./response-json";
import type { resolveAI } from "./ai-config";

type Service = Awaited<ReturnType<typeof resolveAI>>;
export class InvalidAnswer extends Error {}

// Shared, single-turn transport for structured editorial suggestions. It has no
// tool dispatch and discards provider diagnostics, extra choices and reasoning.
export async function structuredAnswer(
  service: Service & {reportUsage?:import("./token-usage").UsageReporter},
  spec: { system: string; data: unknown; limit: number },
  writing: boolean,
  image?: string,
) {
  const response = await fetch(service.apiUrl + "/chat/completions", {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(writing ? 90000 : 15000),
    headers: { Authorization: "Bearer " + service.apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: service.model,
      stream: false,
      temperature: writing ? 0.55 : 0,
      max_tokens: spec.limit,
      messages: [
        { role: "system", content: spec.system },
        { role: "user", content: image ? [
          {type:"text",text:JSON.stringify(spec.data)},
          {type:"image_url",image_url:{url:image,detail:"low"}}
        ] : JSON.stringify(spec.data) },
      ],
    }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error();
  }
  const answer = await readBoundedJson(response, 160000);
  await service.reportUsage?.(answer?.usage);
  const choice = answer?.choices?.[0],
    result = choice?.message?.content;
  if (
    typeof result !== "string" ||
    (choice.finish_reason && choice.finish_reason !== "stop") ||
    choice.message.tool_calls ||
    choice.message.function_call
  )
    throw new InvalidAnswer();
  try {
    return JSON.parse(result.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1")) as unknown;
  } catch {
    throw new InvalidAnswer();
  }
}
