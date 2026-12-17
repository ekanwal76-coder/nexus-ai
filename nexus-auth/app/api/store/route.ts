import { z } from "zod";
import { apiUser, denied } from "@/lib/api";
import { db } from "@/lib/db";

const id = z.string().regex(/^c[a-z0-9]{1,30}$/);
const chat = z.object({ p: z.string().max(30).optional(), title: z.string().max(80), t: z.number(), msgs: z.array(z.object({
  r: z.enum(["user", "assistant"]), c: z.string().max(100_000), x: z.string().max(20_000).optional(),
  n: z.array(z.string().max(80)).max(3).optional(), v: z.number().optional(), q: z.array(z.string().max(90)).max(3).optional(),
})).max(40) });
const memory = z.object({ on: z.boolean(), items: z.array(z.string().max(200)).max(100), projects: z.array(z.object({ id: z.string().max(30), name: z.string().max(60) })).max(50).default([]) });

export async function GET(req: Request) {
  const userId = await apiUser(req);
  if (!userId) return denied();
  const me = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { chats: true, memories: true, projects: true, settings: true } });
  return Response.json({ id: userId, name: me.username, docs: [
    ...me.chats.map((c) => ({ id: c.id, data: { p: c.p ?? undefined, title: c.title, t: c.t, msgs: c.messages } })),
    { id: "mem", data: { on: me.settings?.memoryOn ?? true, items: me.memories.map((m) => m.text), projects: me.projects.map(({ id, name }) => ({ id, name })) } },
  ] });
}
export async function PUT(req: Request) {
  const userId = await apiUser(req);
  if (!userId) return denied();
  const body = await req.json();
  if (body.id === "mem") {
    const m = memory.parse(body.data);
    await db.$transaction([
      db.memory.deleteMany({ where: { userId } }),
      db.project.deleteMany({ where: { userId } }),
      db.project.createMany({ data: m.projects.map((x) => ({ ...x, userId })) }),
      db.memory.createMany({ data: m.items.map((text) => ({ userId, text })) }),
      db.settings.upsert({ where: { userId }, create: { userId, memoryOn: m.on }, update: { memoryOn: m.on } }),
    ]);
  } else {
    const key = id.parse(body.id), d = chat.parse(body.data);
    const data = { p: d.p ?? null, title: d.title, t: d.t, messages: d.msgs };
    await db.chat.upsert({ where: { userId_id: { userId, id: key } }, create: { userId, id: key, ...data }, update: data });
  }
  return new Response(null, { status: 204 });
}
export async function DELETE(req: Request) {
  const userId = await apiUser(req);
  if (!userId) return denied();
  await db.chat.deleteMany({ where: { userId, id: id.parse((await req.json()).id) } });
  return new Response(null, { status: 204 });
}
