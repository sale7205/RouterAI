![Router — One conversation, seven providers](docs/banner.svg)

[![CI](https://github.com/sale7205/RouterAI/actions/workflows/ci.yml/badge.svg)](https://github.com/sale7205/RouterAI/actions/workflows/ci.yml)
![Node.js 22.12+](https://img.shields.io/badge/Node.js-22.12%2B-277653)
[![MIT license](https://img.shields.io/badge/license-MIT-5563c1)](LICENSE)

**Ask one model to write the code. Ask another to find the bug.** Router keeps the conversation together as you switch between 28 models. Replies stream into the same thread with token counts and estimated costs. Your provider keys stay on the server.

[Quickstart](#quickstart) · [Providers](#providers) · [How it works](#how-it-works) · [Hosting](#hosting) · [Contributing](#contributing)

## A second opinion in two turns

![Router chat showing a TypeScript moving average and a second model reviewing its empty input behavior](docs/workspace.png)

*Real Router interface with scripted replies and sample usage from a local test gateway.*

1. Ask Claude to average the last three readings. The first draft divides by the number of readings.
2. Pick GPT in the header and ask “What edge case did we miss?” The previous code is already in context. An empty array gives `0 / 0`, so the review suggests a guard.
3. Use **Export conversation as Markdown** to keep the draft and review together.

## Quickstart

Use Node.js 22.12+ and npm. For personal use, you only need one provider key. You can explore the interface without a key.

```sh
git clone https://github.com/sale7205/RouterAI.git
cd RouterAI
npm ci
cp .env.local.example .env.local
```

Fill in one key from the table below in `.env.local`. Leave `DATABASE_URL` unset. Then run

```sh
npm run dev
```

Open [127.0.0.1:3000](http://127.0.0.1:3000), select a configured model and send a message. Restart after changing keys. The picker shows configuration status. A successful reply confirms your account can use the model.

> [!WARNING]
> Personal mode has no sign-in. Anyone who can reach the app can spend your provider budget. Keep it on loopback. When switching providers, the new provider receives the conversation history needed for the next reply. Start a fresh chat to keep contexts separate.

## Providers

| Provider | Direct key | Models in the [catalog](src/lib/models.ts) |
| --- | --- | ---: |
| Anthropic · Claude | `ANTHROPIC_API_KEY` | 4 |
| OpenAI · GPT | `OPENAI_API_KEY` | 6 |
| Google · Gemini | `GOOGLE_API_KEY` | 6 |
| DeepSeek | `DEEPSEEK_API_KEY` | 4 |
| Moonshot · Kimi | `MOONSHOT_API_KEY` | 3 |
| xAI · Grok | `XAI_API_KEY` | 2 |
| Mistral · Codestral | `MISTRAL_API_KEY` | 3 |

**One gateway key** — Set `AI_GATEWAY_API_KEY` to route through Vercel AI Gateway. If you configure both routes, use `MODEL_ACCESS=direct` or `MODEL_ACCESS=gateway` to choose explicitly.

**Custom endpoints** — The [environment template](.env.local.example) lists base URL overrides. For example, `OPENAI_BASE_URL` should include the API version prefix. Router appends `/chat/completions`. Only use an endpoint you trust with your key and messages.

## How it works

| Stage | What happens |
| --- | --- |
| [Browser](src/hooks/useChats.ts) | Stores personal chats in local storage, sends the selected model and history, and renders streaming Markdown and code. |
| [Chat route](src/app/api/chat/route.ts) | Validates the request, applies limits and selects a server-side credential. |
| [Direct adapters](src/lib/server/providers.ts) or [gateway](src/lib/server/gateway.ts) | Translate provider streams into text, optional reasoning, usage and error events. |
| [Rate card](src/lib/billing/rate-card.ts) | Converts token counts into estimates. Provider invoices can differ. |

Run `npm run models:check` to compare the catalog and prices with the public gateway listing. Direct provider access varies by account and region.

## Hosting

**Personal use** is the default without a database. For a local production build, run `npm run build` followed by `npm start -- -H 127.0.0.1`. Clearing browser storage removes local history. Export important threads first.

**Multi-user mode** enables accounts, metered allowances and optional encrypted sync. To try it locally with Docker, start Postgres with `docker compose up -d`. Uncomment the local `DATABASE_URL` in `.env.local`, set `APP_URL=http://127.0.0.1:3000` and use `openssl rand -base64 32` to generate an `APP_ENCRYPTION_KEY` for sync. Back up that key separately. Run `npm run db:deploy` and restart the app.

Before opening a service to others, review [security and deployment controls](SECURITY.md), configure HTTPS and allowed hosts, and check the email, abuse protection and billing settings in the [template](.env.local.example). Use a dedicated production database.

## Contributing

Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` before submitting changes. Add a regression test for bug fixes. The [CI workflow](.github/workflows/ci.yml) also migrates an isolated Postgres instance and runs the security suite against a temporary server.

For new models, update the catalog and rate card together. Include the gateway check result in your pull request. [Report security issues privately](SECURITY.md#reporting-a-vulnerability).

[MIT licensed](LICENSE)
