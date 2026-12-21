# GPT-6.3 Astra pricing — 11 December 2026

GPT-6.3 Astra keeps GPT-6.2 Astra's native API token prices in both context tiers. Standard short-context prices are **$8 input, $0.40 cached input and $40 output per million tokens**, plus **$10 for 30-minute cache writes or $20 for 12-hour writes**. Its advertised task-efficiency improvements do not change these tariffs.

The [announcement](https://openai.com/index/introducing-gpt-6-3-astra/) and official model, pricing and Codex pages were retrieved directly with HTTP 200. This update adds documentation and research data only. It does not change the runtime estimator, model catalogue, profile, credentials or selected model.

For newer provider listings and the estimator update, see the [21 December recheck](../2026-12-21/astra63/README.md). Prices and availability below describe the 11 December capture.

## Native API rates

USD per million billed tokens, global processing:

| Processing / input context | Input | Cached input | Write 30m | Write 12h | Output |
|---|---:|---:|---:|---:|---:|
| Standard, ≤272K | $8 | $0.40 | $10 | $20 | $40 |
| Standard, >272K | $16 | $0.80 | $20 | $40 | $60 |
| Fast, ≤272K | $16 | $0.80 | $20 | $40 | $80 |
| Fast, >272K | $32 | $1.60 | $40 | $80 | $120 |
| Batch, ≤272K | $4 | $0.20 | $5 | $10 | $20 |
| Batch, >272K | $8 | $0.40 | $10 | $20 | $30 |
| Background 2h, ≤272K | $5.60 | $0.28 | $7 | $14 | $28 |
| Background 2h, >272K | $11.20 | $0.56 | $14 | $28 | $42 |
| Background 8h, ≤272K | $4.80 | $0.24 | $6 | $12 | $24 |
| Background 8h, >272K | $9.60 | $0.48 | $12 | $24 | $36 |

- The **whole request** uses long-context prices above 272,000 input tokens: input/cache prices double and output rises by 50%. The 1,050,000-token context window, 922,000 maximum input and 128,000 maximum output do not remove that price tier.
- Fast costs 2× Standard; Batch costs 0.5×. GPT-6.3 Astra supports **neither Ultrafast nor Flex**. The earlier 6.2 Ultrafast promotion is not copied into a 6.3 offer.
- Discounted background windows are public beta and require eligible Standard Responses API requests. The discounts are 30% for 2h and 40% for 8h, with streaming disabled. They do not stack with Fast or Batch. Cache entries created by discounted requests cannot be reused by Standard requests outside those windows. Follow-up requests must meet the guide's eligibility conditions.
- Regional processing adds 10%; FedRAMP adds 10%. For **GPT-6.3 Astra the combined regional + FedRAMP premium is explicitly 10%**, not two stacked premiums. Private Inference adds 40% to Standard token rates. `pricing.json` records those Standard variants separately; it does not invent a combined private/regional tariff.

Sources: [model](https://developers.openai.com/api/docs/models/gpt-6.3-astra.md), [API prices](https://developers.openai.com/api/docs/pricing.md), [background eligibility](https://developers.openai.com/api/docs/guides/background.md).

## GPT-6.x comparisons

Matched native Standard context tiers, USD per million tokens:

| Model, short context | Input | Cached input | Write 30m | Write 12h | Output |
|---|---:|---:|---:|---:|---:|
| GPT-6.3 Astra | $8 | $0.40 | $10 | $20 | $40 |
| GPT-6.2 Astra | $8 | $0.40 | $10 | $20 | $40 |
| GPT-6 Astra | $10 | $1.00 | $12.50 | $25 | $50 |
| GPT-6.2 Sol | $2 | $0.10 | $2.50 | $5 | $10 |
| GPT-6.1 Terra | $1 | $0.05 | $1.25 | $2.50 | $5 |
| GPT-6 Luna | $0.10 | $0.01 | $0.125 | $0.25 | $0.50 |

Against 6.2 Astra, all five token categories are unchanged. Against GPT-6 Astra, input/output/writes are 20% lower and reads 60% lower. Against 6.2 Sol, all five are 4×. The same relationships hold in matching long context for those three references. Luna's read rate has a different relative discount, so its categories are compared separately in `comparisons.csv`.

### Equal-token requests

All examples use native Standard global processing, 30-minute writes and no tool fees. Read-heavy prompts are 90% cache reads, 5% writes and 5% fresh input.

| Model | Cold 100K prompt + 10K output | Read-heavy 100K + 10K | Read-heavy 400K + 40K |
|---|---:|---:|---:|
| GPT-6.3 Astra | $1.2000 | $0.5260 | $3.4080 |
| GPT-6.2 Astra | $1.2000 | $0.5260 | $3.4080 |
| GPT-6 Astra | $1.5000 | $0.7025 | $4.6200 |
| GPT-6.2 Sol | $0.3000 | $0.1315 | $0.8520 |
| GPT-6.1 Terra | $0.1500 | $0.06575 | $0.4260 |
| GPT-6 Luna | $0.0150 | $0.007025 | $0.0462 |

These compare identical billed token counts. Tokenisers, reasoning effort, subagents, retries, tool use and successful-task rates can change real costs. OpenAI's Terminal-Bench 4.1 comparison reports $4.40 per task for 6.3 Astra versus $49.98 for Fable 5.2 in its evaluation; that is a task/configuration result, not a 10× reduction in the API token tariff.

### MAI coding references

The independently captured Copilot table still quotes MAI Code 2 regular input/read/output at **$1/$0.05/$5** and promotional prices at **$0.50/$0.025/$2.50**. These are respectively 87.5% and 93.75% below native 6.3 Astra's short-context token tariffs in each category. MAI Code 2 Flash regular prices are **$0.10/$0.01/$0.50**, with promotional prices **$0.05/$0.005/$0.25**. All four source-scoped reference records are preserved in `pricing.json`.

The 50% MAI promotion lasts until **17 May 2027**, with regular prices starting that date. GitHub specifies no timezone. These are cross-provider tariff comparisons, not quality parity, task-cost guarantees or evidence of a Copilot 6.3 route. Separate MAI write prices remain unquoted; no write-inclusive MAI scenario is fabricated. [Copilot rate card](https://docs.github.com/en/copilot/reference/copilot-billing/models-and-pricing.md).

## Audio, video and persistent reasoning

- Audio uses about **600 context tokens per minute**, but bills **1,200 input tokens per minute (20/second)**. The billing count **already includes the 2× audio multiplier**. Do not double it again. At ordinary uncached Standard input prices, audio input alone costs **$0.0096/minute short context** or **$0.0192/minute long context**; text, cache writes and generated output add charges. Follow-up cache hits use the published cached-input price when eligible.
- Video charges for processed frames and audio at model input rates, with **no additional video-read fee**. Frame count/resolution/compression and repeated segment reads affect cost. A new read of the same segment is billed again; replaying prior results adds input subject to caching. There is no flat all-in per-video-minute rate.
- Persistent reasoning is a **Responses API beta**. Its only supported deadline value is `24h`; it requires the hosted `clock` tool and cannot be combined with a fixed reasoning effort. It can increase token usage and cost. No flat 24-hour price or separate persistent-mode discount is quoted. The rollout announcement's work exceeding a day is not an unlimited per-request deadline.
- Fixed efforts are `low`, `medium`, `high`, `xhigh` and `max`. Runtime/harness compatibility and account-specific access were not tested or changed by this research.

Sources: [audio billing and caching](https://developers.openai.com/api/docs/guides/audio-understanding.md), [video billing](https://developers.openai.com/api/docs/guides/tools-video-understanding.md), [persistent reasoning](https://developers.openai.com/api/docs/guides/persistent-reasoning.md).

## Access and provider boundaries

The announcement rolls out 6.3 Astra on Plus, Pro, Business, Edu and Enterprise in ChatGPT/Codex and as `gpt-6.3-astra` in the API. Its **3× usage increase** relative to 6.2 Astra is explicitly stated for Plus, Pro and Business. That is a plan-usage claim, not a 3× API price cut or fixed token entitlement; managed workspace access depends on administrator settings.

Codex's separate USD usage-based Standard quote independently matches **$8 input / $0.40 read / $40 output**. Its included credits and message ranges are separate accounting; no subscription cache-write tariff is inferred from native API rates. Codex says ChatGPT Business Fast uses Standard rates through **31 December 2026**, a scoped offer that does not alter native API Fast's 2× rate. [Codex rates and access](https://developers.openai.com/codex/pricing.md).

The captured Copilot price table has **no GPT-6.3 Astra row**. OpenRouter and Azure prices were not independently checked in this update. No price or availability is inferred for those routes, or for unannounced 6.3 Sol/Terra/Luna models.

## Data and offline verification

- `pricing.json`: 18 native tier/context/geography cards, six matched Standard model references, ten percentage-comparison rows, three request scenarios, four MAI reference quotes and provider/access terms.
- `rates.csv` and `comparisons.csv`: equivalent machine-readable native cards and percentage comparisons.
- `sources/manifest.json`: retrieval timestamps and SHA-256 hashes for nine directly fetched official sources plus announcement Markdown derived from the archived HTML. Files are gzip-compressed; hashes cover uncompressed bytes.

```sh
bun docs/finops/2026-12-11/verify.ts
```

The verifier checks source hashes, published rows, processing/context modifiers, source-scoped provider quotes, promotion boundaries, audio arithmetic, comparisons, examples and CSVs. CI is intentionally skipped under the user's docs-only instruction. No runtime source, estimator data, dependencies, configuration or deployment changes are included.
