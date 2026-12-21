# GPT-6.3 Astra provider pricing — 21 December 2026

GPT-6.3 Astra keeps its launch prices. Copilot, OpenRouter and Radius now independently list the model at the same Standard token rates in both context tiers. This recheck adds estimator rows alongside the existing [launch dossier](../../2026-12-11/README.md); the launch snapshot remains unchanged.

All rates are USD per million tokens. Each quartet is **fresh input / cache read / short cache write / output**.

| Provider / mode | Base context | Long-context quote |
|---|---:|---:|
| OpenAI Standard | $8 / $0.40 / $10 / $40 | $16 / $0.80 / $20 / $60 |
| OpenAI Fast | $16 / $0.80 / $20 / $80 | $32 / $1.60 / $40 / $120 |
| Codex Standard usage-based | $8 / $0.40 / unquoted / $40 | Not quoted separately in the captured Codex pricing docs |
| GitHub Copilot | $8 / $0.40 / $10 / $40 | $16 / $0.80 / $20 / $60 |
| OpenRouter Standard | $8 / $0.40 / $10 / $40 | $16 / $0.80 / $20 / $60 |
| OpenRouter Batch | $4 / $0.20 / $5 / $20 | $8 / $0.40 / $10 / $30 |
| Radius | $8 / $0.40 / $10 / $40 | $16 / $0.80 / $20 / $60 |

OpenAI, Copilot and Radius specify whole-request long-context pricing above **272,000 input tokens**. OpenRouter publishes an override with `min_prompt_tokens: 272000`; the catalogue value is retained without assuming identical treatment at the boundary. Native 12-hour writes are $20/$40 at Standard and $40/$80 at Fast (base/long). Do not infer other providers’ write retention or 12-hour tariffs.

## How the estimator uses these prices

- Seven rows in the dated snapshot use base-context rates. The chart combines token counts by day and provider/model, so it cannot apply a per-request threshold to those totals. A request in a long context can cost more than the estimate.
- `openai/gpt-6.3-astra` and `openai/gpt-6.3-astra:batch` are the exact OpenRouter model IDs. `gpt-6.3-astra-fast` on the native `openai` provider is an explicit estimator selector; it is neither an upstream model ID nor an inferred request speed. No native Batch selector was added.
- For Codex, the three quoted token rates are source-backed. The estimator uses the native $10/MTok 30-minute price for separated writes as an **API-equivalent assumption**; the Codex write quote remains `null`. Included allowances, credits, and Business's Fast-at-Standard offer through 31 December do not become per-token estimator discounts. Radius membership and top-up fees and other provider-specific adjustments are likewise separate.
- Native Batch is 50% of Standard and bulk background windows remain 30%/40% below Standard where eligible. See the launch dossier for native Batch, geography, background, and audio billing. Flex and Ultrafast are unsupported for general Astra 6.3. Law and Healthcare configurations are distinct offers and have no new estimator rows here.
- The sampled Azure OpenAI price page did not quote this exact model. Azure remains unpriced. A public rate does not establish account access; Smith's authenticated model catalogue returned no Astra 6.3 match at the time of this recheck. No provider/catalogue settings were changed.

## Checks and sources

For 100K prompt tokens (90K reads, 5K writes, 5K fresh) and 10K output, the Standard short-retention example is **$0.526**, matching Astra 6.2 and twice the rate of an equal-token Opus 5.6 example ($0.263). Native OpenAI uses 30-minute writes; Anthropic uses five-minute writes in that comparison. The long 400K/40K example is $3.408 for Astra versus $1.052 for Opus, owing partly to Astra’s long-context tier. These are matched-token costs, not estimates of relative task success or token consumption.

The [OpenAI model](https://developers.openai.com/api/docs/models/gpt-6.3-astra.md), [API pricing](https://developers.openai.com/api/docs/pricing.md), [Codex](https://developers.openai.com/codex/pricing), [Copilot](https://docs.github.com/en/copilot/reference/copilot-billing/models-and-pricing#microsoft), [OpenRouter](https://openrouter.ai/api/v1/models), [Radius](https://radius.earendil.com/v1/model-pricing) and [Azure](https://azure.microsoft.com/en-us/pricing/details/azure-openai/) captures are hashed in `sources/manifest.json`. `pricing.json` records both contexts where quoted. Run `bun docs/finops/2026-12-21/astra63/verify.ts` to check the captures and estimator rows offline.
