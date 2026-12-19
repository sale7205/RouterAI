import { NextResponse } from "next/server";
import {
  assertChatSyncEnabled,
  chatSyncEnabled,
  deleteAllChats,
  listChats,
} from "@/lib/server/chats";
import { fromHttpError, HttpError } from "@/lib/server/http";
import { reportError } from "@/lib/server/monitoring";
import { chatRouteUser, NO_STORE } from "./shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every saved chat for the signed-in user, decrypted, plus deletion markers. */
export async function GET(request: Request) {
  try {
    const user = await chatRouteUser(request, { write: false });
    if (!chatSyncEnabled()) {
      return NextResponse.json({ enabled: false }, { headers: NO_STORE });
    }
    const listing = await listChats(user.id);
    return NextResponse.json({ enabled: true, ...listing }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    reportError(error, { where: "api/chats GET" });
    return NextResponse.json(
      { error: { message: "Could not load chats.", code: "server_error" } },
      { status: 500, headers: NO_STORE },
    );
  }
}

/** Deletes the whole history. */
export async function DELETE(request: Request) {
  try {
    const user = await chatRouteUser(request, { write: true });
    assertChatSyncEnabled();
    const count = await deleteAllChats(user.id);
    return NextResponse.json({ ok: true, deleted: count }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof HttpError) return fromHttpError(error);
    reportError(error, { where: "api/chats DELETE" });
    return NextResponse.json(
      { error: { message: "Could not delete chats.", code: "server_error" } },
      { status: 500, headers: NO_STORE },
    );
  }
}
