import { type EngineChoice } from "../models/engine-slots.js";

// A self-hosted operator can explicitly assign a slot to a loopback-only
// media worker. Never derive a target from an app request or a model name.
export const LOCAL_MEDIA = "local-media";

export function localMediaPort(): number | null {
  const value = process.env.VAENYX_LOCAL_MEDIA_PORT;
  if (!value || !/^[1-9][0-9]{3,4}$/.test(value)) return null;
  const port = Number(value);
  return port >= 1024 && port <= 65535 ? port : null;
}

export function isLocalMedia(choice: EngineChoice | null): boolean {
  return (
    choice?.provider === LOCAL_MEDIA &&
    !!choice.model?.trim() &&
    localMediaPort() !== null
  );
}

export async function requestLocalMedia(
  choice: EngineChoice,
  operation: "vision" | "transcribe" | "speak",
  payload: { text?: string; prompt?: string; mimeType?: string; data?: string },
  allowSilentSegment = false,
): Promise<string> {
  if (!isLocalMedia(choice)) throw new Error("LOCAL_MEDIA_NOT_CONFIGURED");
  const model = choice.model!.trim();
  const response = await fetch(
    `http://127.0.0.1:${localMediaPort()}/${operation}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...payload, model }),
      redirect: "error",
      signal: AbortSignal.timeout(85_000),
    },
  );
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`LOCAL_MEDIA_FAILED:${response.status}`);
  }
  if (!response.body) throw new Error("LOCAL_MEDIA_EMPTY");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  const max = operation === "speak" ? 12_000_000 : 128_000;
  let count = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    count += value.byteLength;
    if (count > max) {
      await reader.cancel();
      throw new Error("LOCAL_MEDIA_TOO_LARGE");
    }
    chunks.push(value);
  }
  const result = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
    model?: unknown;
    text?: unknown;
    wav?: unknown;
    error?: unknown;
  };
  if (result?.model !== model) throw new Error("LOCAL_MEDIA_MODEL_MISMATCH");
  const value = operation === "speak" ? result.wav : result.text;
  if (operation === "transcribe" && result.error != null)
    throw new Error("LOCAL_MEDIA_INVALID");
  if (typeof value !== "string") throw new Error("LOCAL_MEDIA_EMPTY");
  const text = value.trim();
  // Only a verified model's explicit string can report silence.
  if (!text && !(operation === "transcribe" && allowSilentSegment))
    throw new Error("LOCAL_MEDIA_EMPTY");
  return text;
}
