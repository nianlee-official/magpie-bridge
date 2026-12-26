# Magpie Bridge

See today's Magpie requests, tokens, estimated cost and cache hit rate on Kettu's Usage page. Open Magpie in the sidebar to explore trends by model or agent for today, the last 7 days or the last 30 days. The session status bar shows the tightest remaining quota or balance for the account most recently used by the gateway.

The dashboard and settings are in Simplified Chinese.

## Setup

1. Add your accounts in Magpie and start a gateway that supports the two endpoints below. Check that Magpie can read your quotas and usage.
2. Install Magpie Bridge in Kettu. For a local installation, select the ZIP or the extracted folder containing `plugin.json`.
3. Enter the gateway address under “Magpie 网关地址”, for example `http://127.0.0.1:3425`. Adjust the port to match your installation. Use a trusted HTTPS address for remote gateways.
4. If authentication is required, enter a key with usage and quota read access under “网关密钥”. The plugin adds the Bearer prefix.
5. Open Magpie in the sidebar and refresh. The refresh interval defaults to 60 seconds and accepts values from 15 to 3600 seconds.

## Reading quotas

- The date range applies to usage charts and breakdowns. Quotas and balances always show the latest Magpie snapshot.
- Matching is on by default. Kettu matches native subscriptions by provider and email and uses the newer reading. The progress bar may stay the same if Kettu already has the newer reading or both values agree. Expired or undated records appear separately.
- The default Codex Plus view shows a pool and individual accounts. With at least two eligible accounts reporting both 5-hour and 7-day limits, ★ Codex Plus averages usage percentages across accounts with equal weights for each window. A reset time appears only when all members share it.
- Choose “合并账号池” to hide pool members while keeping other accounts visible, or “独立账号” to see individual accounts only. Magpie controls routing.

## Permission and privacy

The only requested permission is `network.custom`. The plugin sends read-only requests to the gateway you specify. It reads the optional key from Kettu's secret setting and sends it in the Authorization header.

- `GET /v1/magpie/quotas?kept=1` reads accounts, plans, quotas, reset times and balances.
- `GET /v1/magpie/usage?period=today` reads usage totals and breakdowns. Other periods are `7d` and `30d`.

Codex cards may show full email addresses. Matching passes eligible account emails to Kettu. The plugin saves only the selected period in its own storage. Marketplace screenshots use sample data.

## Troubleshooting

- For connection issues, check the gateway process, port and network permission in Kettu. For access errors, check the key and its read permissions.
- Refresh stale or failed accounts in Magpie. If the usage response is too large, select a shorter period.
- The manifest requires Kettu 0.1.99 or later. Checks used Kettu 0.1.108 and Magpie 0.1.7493. Clients without custom views use the standard dashboard.
