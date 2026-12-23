# Paid plans

This page records the pricing, relay and licensing research for the owner's for-pay question.
It is a decision input, not a commitment: no code sells anything, and every price below was fetched
on 2026-12-21 in USD and is not legal or tax advice.

Source brief: `reports/2026-12-21-researcher-videodyne-4.md` (topic 4, 2026-12-21).

## What the comparables sell

| Server | Paid tier | Price on 2026-12-21 | What is gated |
|---|---|---|---|
| Plex | Plex Pass | $6.99/mo, $69.99/yr, $749.99 lifetime | Remote streaming, hardware transcoding, downloads, Skip Intro/Credits, DVR and extras |
| Plex | Remote Watch Pass | $2.99/mo, $29.99/yr | Remote viewing from someone else's server, without Plex Pass |
| Emby | Emby Premiere | $4.99/mo, $54/yr, $119 lifetime | Offline media, DVR, hardware transcoding, Skip Intro, cover art, folder sync; 30-device limit |
| Jellyfin | None | Free | Nothing; donations cover infrastructure |

Plex's Relay is bundled rather than metered, caps streams at **2 Mbps**, and refuses downloads. Local
streaming is free on all three. The realistic shape for a fork of the MIT server is therefore the same:
keep local playback free and charge for the hosted relay or managed convenience, not for permission to
run the software.

## Merchant of record and fees

| Route | Fee formula | Net on $6.99/mo | Net on $69.99/yr | Who files sales tax/VAT |
|---|---|---|---|---|
| Paddle (merchant of record) | 5% + $0.50 per Checkout transaction | $6.14 (87.8%) | $65.99 (94.3%) | Paddle |
| Stripe Managed Payments (merchant of record) | 2.9% + $0.30 + 3.5% = 6.4% + $0.30 | $6.24 (89.3%) | $65.21 (93.2%) | Stripe |
| Stripe direct + Billing + Tax Basic | 2.9% + $0.30 + 0.7% + 0.5% = 4.1% + $0.30 | $6.40 (91.6%) | $66.82 (95.5%) | The operator registers, collects and files |
| Lemon Squeezy (legacy only) | 5% + $0.50 + 0.5% subscription | $6.11 (87.4%) | $65.64 (93.8%) | Closed to new sign-ups on 2026-11-16; stops processing 2027-03-31 |

Paddle is the cheapest merchant-of-record route on annual and lifetime plans and carries no monthly
fee; Stripe Managed Payments is a few cents cheaper on the $6.99 monthly tier and is the successor path
for a seller leaving Lemon Squeezy. Direct Stripe only wins if the operator takes on tax registration
and filing. Paddle's onboarding needs a public site with terms, privacy and refund pages and prices that
match the catalog.

## Relay egress is the cost, not compute

The relay only proxies; outbound traffic is what grows. At the 3 Mbps 720p ceiling a viewer-hour is
about **1.35 GB** (`REMOTE.md`), so a viewer at two hours a day is about 81 GB a month and one who
never stops is about 1,000 GB.

- Oracle Always Free gives **10 TB/month outbound**; a small bundled VPS offers roughly 500 GiB to
  20 TB depending on provider and price.
- Fly.io bills **$0.02/GB**, so 1,000 GB is $20/month against a $6.99 subscription: per-GB clouds are a
  burst or control-plane choice, not the primary relay.
- Cloudflare Workers/Durable Objects are useful for auth and webhooks, not for a continuously forwarding
  video socket.

Start on Oracle Always Free or a small bundled-traffic VPS, enforce a Plex-style bitrate cap, and keep
per-GB egress as an overflow rather than the default. The dated relay comparison is in
[REMOTE.md](REMOTE.md).

## License keys and the MIT boundary

Videodyne is MIT licensed, so a license gate inside the server can be removed. The durable check belongs
at the hosted relay, where an expired or revoked subscription actually stops a connection.

| Option | Cost | How it works |
|---|---|---|
| Paddle Billing with self-issued keys | $0 extra | On `transaction.completed` the app generates a key and stores it against Paddle customer/subscription IDs; revoke on `subscription.canceled` |
| Self-issued Ed25519 token | $0 | The server signs `{sub, plan, exp, iat}`; the relay embeds the public key and verifies each session offline, with no license server |
| Keygen Cloud | Free Dev tier; from $99/mo | Hosted licensing and activation API; only worth it for license analytics or a larger device-activation product |
| Lemon Squeezy License API | Included | Do not adopt; the service is winding down |

The brief's recommendation is Paddle Billing for checkout plus an Ed25519 token issued from the payment
webhook and checked by the relay per session. A short expiry (for example 30 days) can be renewed on
each billing event, so cancellation needs no remote call from the self-hosted server.
