import { NextResponse } from "next/server";
import { z } from "zod";
import {
  MAX_CHAT_BYTES,
  assertChatSyncEnabled,
  chatSchema,
  deleteChat,
  saveChat,
} from "@/lib/server/chats";
import { assertJsonContentType } from "@/lib/server/guard";
import { fromHttpError, HttpError, readJsonBody } from "@/lib/server/http";
import { reportError } from "@/lib/server/monitoring";
import { chatRouteUser, NO_STORE } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

async function chatId(context: { params: Promise<{ id: string }> }): Promise<string> {
  const { id } = await context.params;
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) throw new HttpError("Invalid chat id.", 400, "bad_request");
  return parsed.data;
}

/** Saves one chat. Older copies (by the client's edit time) are ignored. */
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await chatRouteUser(request, { write: true });
    assertJsonContentType(request);
    assertChatSyncEnabled();
    const id = await chatId(context);

    // Room for the JSON envelope around the chat itself.
    const body = await readJsonBody<{ chat?: unknown }>(request, MAX_CHAT_BYTES + 16_384);
    const parsed = chatSchema.safeParse(body?.chat);
    if (!parsed.success || parsed.data.id !== id) {
      throw new HttpError("That chat is not in a format this server accepts.", 400, "bad_request");
    }
    // A timestamp far in the future would pin the chat against later edits.
    if (parsed.data.updatedAt > Date.now() + 5 * 60_000) {
      throw new HttpError("Your device clock looks wrong; check it and try again.", 400, "clock_skew");
    }

    const result = await saveChat(user.id, parsed.data);
    if (result === "deleted") {
      return NextResponse.json(
        { error: { message: "That chat was deleted on another device.", code: "chat_deleted" } },
        { status: 410, headers: NO_STORE },
      );
    }
    return NextResponse.json({ ok: true, result }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    reportError(error, { where: "api/chats/[id] PUT" });
    return NextResponse.json(
      { error: { message: "Could not save the chat.", code: "server_error" } },
      { status: 500, headers: NO_STORE },
    );
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await chatRouteUser(request, { write: true });
    assertChatSyncEnabled();
    await deleteChat(user.id, await chatId(context));
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    reportError(error, { where: "api/chats/[id] DELETE" });
    return NextResponse.json(
      { error: { message: "Could not delete the chat.", code: "server_error" } },
      { status: 500, headers: NO_STORE },
    );
  }
}
