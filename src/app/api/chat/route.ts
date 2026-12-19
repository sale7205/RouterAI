import { microsToUsd } from "@/lib/billing/money";
import { priceRequest } from "@/lib/billing/rate-card";
import { getModel } from "@/lib/models";
import { requireUser } from "@/lib/server/account/require-user";
import {
  budgetForRequest,
  estimateTokens,
  getQuota,
  isDenial,
  recordUsage,
} from "@/lib/server/account/usage";
import { assertNotBot } from "@/lib/server/botid";
import { acquireStreamSlot } from "@/lib/server/concurrency";
import { pseudonymise } from "@/lib/server/crypto";
import { verificationRequired } from "@/lib/server/email/transport";
import { MissingKeyError, ProviderError } from "@/lib/server/errors";
import { gatewayCredential, gatewayEnabled, streamGateway } from "@/lib/server/gateway";
import { assertBrowserSafeRequest } from "@/lib/server/guard";
import { errorJson, fromHttpError, HttpError, readJsonBody } from "@/lib/server/http";
import { envKey } from "@/lib/server/keys";
import { isSelfHosted } from "@/lib/server/mode";
import { reportError } from "@/lib/server/monitoring";
import { DEFAULT_MAX_TOKENS, streamCompletion } from "@/lib/server/providers";
import {
  enforceRateLimit,
  enforceSubjectLimit,
  perUserRule,
  RULES,
} from "@/lib/server/rate-limit";
import type { ChatRequestBody, Role, StreamEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_MESSAGES = 100;
const MAX_CHARS = 400_000;

export async function POST(request: Request) {
  let releaseSlot: (() => void) | undefined;

  try {
    // Shape checks first: they are cheap and reject forged requests before
    // anything touches providers or the database.
    assertBrowserSafeRequest(request);
    await enforceRateLimit(request, RULES.chat);

    const selfHosted = isSelfHosted();
    if (!selfHosted) {
      await assertNotBot("chat");
    }

    let saasSession:
      | {
          user: Awaited<ReturnType<typeof requireUser>>["user"];
          subscription: Awaited<ReturnType<typeof requireUser>>["subscription"];
          quota: Awaited<ReturnType<typeof getQuota>>;
        }
      | undefined;

    if (!selfHosted) {
      const { user, subscription } = await requireUser();

      // Free usage is only handed to accounts that proved their address;
      // otherwise throwaway sign-ups could farm the free allowance.
      if (verificationRequired() && !user.emailVerifiedAt) {
        throw new HttpError(
          "Confirm your email address to start chatting. Check your inbox for the link.",
          403,
          "email_unverified",
        );
      }

      const quota = await getQuota(user, subscription);
      // Per-account limit on top of the per-IP one, sized by plan.
      await enforceSubjectLimit(user.id, perUserRule(quota.plan.requestsPerMinute));
      saasSession = { user, subscription, quota };
    }

    releaseSlot = acquireStreamSlot();
    const body = await readJsonBody<ChatRequestBody>(request);

    const model = getModel(body.modelId);
    if (!model) {
      throw new HttpError(
        `Unknown model "${String(body.modelId).slice(0, 64)}".`,
        400,
        "unknown_model",
      );
    }

    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    if (rawMessages.length === 0) {
      throw new HttpError("No messages to send.", 400, "bad_request");
    }
    if (rawMessages.length > MAX_MESSAGES) {
      throw new HttpError(
        `This conversation is too long to send (${rawMessages.length} messages, limit ${MAX_MESSAGES}). Start a new chat.`,
        413,
        "too_many_messages",
      );
    }

    const messages: Array<{ role: Role; content: string }> = rawMessages.map(
      (message, index) => {
        if (!message || typeof message !== "object") {
          throw new HttpError(`Message ${index} is not an object.`, 400, "bad_request");
        }
        const role = (message as { role?: unknown }).role;
        const content = (message as { content?: unknown }).content;
        if (role !== "user" && role !== "assistant" && role !== "system") {
          throw new HttpError(`Message ${index} has an unsupported role.`, 400, "bad_request");
        }
        if (typeof content !== "string") {
          throw new HttpError(`Message ${index} has no text content.`, 400, "bad_request");
        }
        return { role, content };
      },
    );

    const totalChars = messages.reduce((n, m) => n + m.content.length, 0);
    if (totalChars > MAX_CHARS) {
      throw new HttpError(
        "This conversation exceeds the size this app will forward. Start a new chat.",
        413,
        "payload_too_large",
      );
    }

    const systemPrompt =
      typeof body.systemPrompt === "string"
        ? body.systemPrompt.trim().slice(0, 20_000) || undefined
        : undefined;

    const estimatedInputTokens = estimateTokens(
      messages.map((m) => m.content).join("\n") + (systemPrompt ?? ""),
    );

    let maxOutputTokens = DEFAULT_MAX_TOKENS;
    if (saasSession) {
      const budget = budgetForRequest(
        saasSession.quota,
        model.id,
        estimatedInputTokens,
        DEFAULT_MAX_TOKENS,
      );
      if (isDenial(budget)) {
        throw new HttpError(budget.message, 402, budget.code);
      }
      maxOutputTokens = budget.maxOutputTokens;
    }

    // Credentials stay server-side in `.env` / `.env.local`; a browser-supplied
    // key is never accepted. With Vercel AI Gateway one credential covers every
    // provider; otherwise each provider reads its own `*_API_KEY`.
    const useGateway = gatewayEnabled();
    const credential = useGateway ? await gatewayCredential() : envKey(model.provider);
    if (!credential) throw new MissingKeyError(model.provider);

    const temperature =
      typeof body.temperature === "number" && Number.isFinite(body.temperature)
        ? Math.min(1, Math.max(0, body.temperature))
        : undefined;

    const controller = new AbortController();
    request.signal.addEventListener("abort", () => controller.abort());

    const release = releaseSlot;
    releaseSlot = undefined; // ownership passes to the stream
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(streamController) {
        let reportedInput = 0;
        let reportedOutput = 0;
        let producedText = "";
        let closed = false;

        const send = (event: StreamEvent) => {
          if (closed) return;
          streamController.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };

        try {
          const upstream = useGateway
            ? streamGateway({
                model,
                messages,
                systemPrompt,
                temperature,
                credential,
                signal: controller.signal,
                maxOutputTokens,
                endUserId: saasSession
                  ? pseudonymise(saasSession.user.id, "enduser-v1")
                  : undefined,
              })
            : streamCompletion({
                model,
                messages,
                systemPrompt,
                temperature,
                apiKey: credential,
                signal: controller.signal,
                maxOutputTokens,
              });

          for await (const event of upstream) {
            if (event.type === "usage") {
              reportedInput = event.inputTokens;
              reportedOutput = event.outputTokens;
              continue; // usage metadata is attached to the final `done` frame
            }
            if (event.type === "delta" || event.type === "reasoning") {
              producedText += event.text;
            }
            send(event);
          }
        } catch (error) {
          if (controller.signal.aborted) {
            // Client hung up. Tokens were still consumed, so accounting continues.
          } else if (error instanceof ProviderError) {
            send({ type: "error", message: error.message, code: error.code });
          } else if (error instanceof Error && error.name === "AbortError") {
            // Same as above.
          } else {
            reportError(error, {
              where: "api/chat:stream",
              userId: saasSession?.user.id,
            });
            send({
              type: "error",
              message:
                "Could not reach the model provider. Check your connection and try again.",
              code: "network_error",
            });
          }
        } finally {
          try {
            const estimated = reportedInput === 0 && reportedOutput === 0;
            const inputTokens = estimated ? estimatedInputTokens : reportedInput;
            const outputTokens = estimated
              ? estimateTokens(producedText)
              : reportedOutput;

            if (saasSession && (inputTokens > 0 || outputTokens > 0)) {
              const { chargedMicroUsd } = await recordUsage({
                userId: saasSession.user.id,
                modelId: model.id,
                provider: model.provider,
                inputTokens,
                outputTokens,
                estimated,
                periodStart: saasSession.subscription.currentPeriodStart,
                periodEnd: saasSession.subscription.currentPeriodEnd,
                allowanceMicroUsd: saasSession.quota.allowanceMicroUsd,
              });

              send({
                type: "done",
                inputTokens,
                outputTokens,
                costUsd: microsToUsd(chargedMicroUsd),
                remainingUsd: microsToUsd(
                  Math.max(0, saasSession.quota.remainingMicroUsd - chargedMicroUsd),
                ),
              });
            } else if (inputTokens > 0 || outputTokens > 0) {
              // Self-hosted mode reports the estimated direct API cost (no markup).
              const { costMicroUsd } = priceRequest(model.id, inputTokens, outputTokens);
              send({
                type: "done",
                inputTokens,
                outputTokens,
                costUsd: microsToUsd(costMicroUsd),
              });
            } else {
              send({ type: "done" });
            }
          } catch (error) {
            reportError(error, {
              where: "api/chat:record-usage",
              userId: saasSession?.user.id,
            });
            send({ type: "done" });
          }

          release();
          closed = true;
          try {
            streamController.close();
          } catch {
            // Already closed by an aborted request.
          }
        }
      },
      cancel() {
        controller.abort();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Content-Type-Options": "nosniff",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    releaseSlot?.();
    if (error instanceof HttpError) return fromHttpError(error);
    if (error instanceof ProviderError) {
      return errorJson(error.message, error.status, error.code);
    }
    reportError(error, { where: "api/chat" });
    return errorJson("Unexpected server error.", 500, "server_error");
  }
}
