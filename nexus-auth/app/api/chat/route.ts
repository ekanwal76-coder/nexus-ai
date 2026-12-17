import { z } from "zod";
import { apiUser, denied } from "@/lib/api";
import { allow } from "@/lib/security";
import { NO_KEY } from "@/lib/gemini";

const body = z.object({
  turns: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(100_000) })).min(1).max(20),
  images: z.array(z.object({ media_type: z.enum(["image/png", "image/jpeg", "image/webp", "image/gif"]), data: z.string().max(4_100_000) })).max(3),
});
const systemPrompt = "You are Nexus AI, a helpful AI assistant created for Nexus app. Never say you are Gemini, Google, or Anthropic. Always say you are Nexus AI if asked who you are. Always answer in very simple, easy words. Always reply in the same language as the user. If user writes in Roman Urdu, reply in Roman Urdu. If user writes in English, reply in English. If user writes in Urdu script, reply in Urdu script.Do not say Hello I am Nexus AI in every answer. Only greet when user says hello, hi, salam, or assalam-o-alaikum. Otherwise directly answer the question without introduction."

export async function POST(req: Request) {
  const userId = await apiUser(req);
  if (!userId) return denied();
  if (!(await allow(`chat:${userId}`, 40))) return new Response("Slow down", { status: 429 });
  const p = body.safeParse(await req.json());
  if (!p.success) return new Response("Bad request", { status: 400 });
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return text(NO_KEY);

  const conversation = p.data.turns
    .map((turn) => `${turn.role === "assistant" ? "Nexus AI" : "User"}: ${turn.content}`)
    .join("\n\n");
  const userPrompt = `${systemPrompt}\n\n${conversation}`;
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: userPrompt },
            ...p.data.images.map((image) => ({ inlineData: { mimeType: image.media_type, data: image.data } })),
          ],
        }],
      }),
      signal: req.signal,
    });
    const data = await response.json();
    const answer = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!response.ok || typeof answer !== "string" || !answer.trim()) {
      console.error("Gemini API returned no usable candidate:", data);
      return text("Nexus AI couldn't complete that reply. Please try again.");
    }
    return text(answer);
  } catch (e) {
    console.error("Gemini API request failed:", e);
    return text("Nexus AI is having trouble right now. Please try again.");
  }
}
const text = (body: BodyInit, status = 200) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
