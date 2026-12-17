import { ApiError, GoogleGenAI } from "@google/genai";

export const NO_KEY = "Hello! I am Nexus AI, your key is not set yet.";
export type Turn = { role: "user" | "assistant"; content: string };
export type Image = { media_type: string; data: string };

/** Starts a Gemini reply. Errors before the first chunk throw, so the route can send a proper status. */
export async function geminiStream(apiKey: string, turns: Turn[], images: Image[], signal?: AbortSignal, baseUrl?: string) {
  const ai = new GoogleGenAI({ apiKey, httpOptions: baseUrl ? { baseUrl } : undefined });
  const contents = turns.map((t, i) => ({
    role: t.role === "assistant" ? "model" : "user",
    parts: [
      ...(i === turns.length - 1 ? images.map((m) => ({ inlineData: { mimeType: m.media_type, data: m.data } })) : []),
      { text: t.content },
    ],
  }));
  const stream = await ai.models.generateContentStream({
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    contents,
    config: { abortSignal: signal, maxOutputTokens: 8192 },
  });
  const first = await stream.next();
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(out) {
      try {
        let sent = false;
        const push = (t?: string) => { if (t) { sent = true; out.enqueue(enc.encode(t)); } };
        if (!first.done) push(first.value.text);
        for await (const chunk of stream) push(chunk.text);
        if (!sent) out.enqueue(enc.encode("I could not produce an answer to that. Try rephrasing."));
        out.close();
      } catch (e) { out.error(e); }
    },
  });
}

/** Safe, human message. Never includes the key or the raw provider response. */
export function explain(e: unknown): [number, string] {
  if (!(e instanceof ApiError)) return [502, "Network problem: the server could not reach Gemini. Check the connection and retry."];
  if (e.status === 429) return [429, "Gemini free tier limit reached. Wait a minute (or until tomorrow for the daily limit) and retry."];
  if (e.status === 401 || e.status === 403 || /api.?key/i.test(e.message)) return [502, "Gemini rejected the API key. Check GEMINI_API_KEY in .env.local and restart the server."];
  if (e.status === 404) return [502, "That Gemini model was not found. Check GEMINI_MODEL."];
  if (e.status >= 500) return [503, "Gemini is busy right now. Retry shortly."];
  return [502, `Gemini could not process the request (error ${e.status}).`];
}
