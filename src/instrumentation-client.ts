import { initBotId } from "botid/client/core";

/**
 * Runs in the browser before the app. BotID attaches its challenge result to
 * requests on these paths; the matching routes call assertNotBot(). Every path
 * listed here must be checked server-side, and vice versa.
 */
if (process.env.NEXT_PUBLIC_ROUTER_BOTID === "on") {
  initBotId({
    protect: [
      { path: "/api/auth/register", method: "POST" },
      { path: "/api/auth/login", method: "POST" },
      { path: "/api/auth/password/forgot", method: "POST" },
      { path: "/api/chat", method: "POST" },
      { path: "/api/billing/checkout", method: "POST" },
    ],
  });
}
