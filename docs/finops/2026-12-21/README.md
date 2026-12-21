# Claude Opus 5.6 and Sonnet 5.6 pricing — 21 December 2026

Both models keep their 5.5 predecessors’ Standard rates, including all cache categories. The native API covers the full 1M-token context at the same rates, with up to 128K output tokens.

| Model | Fresh input | Cache read | 5-minute write | 1-hour write | Output |
|---|---:|---:|---:|---:|---:|
| Opus 5.6 | $4 | $0.20 | $5 | $8 | $20 |
| Sonnet 5.6 | $2 | $0.10 | $2.50 | $4 | $10 |

All rates are USD per million tokens. A cache hit costs 5% of fresh input. Native Batch halves the token rates, including cache rates, and US-only inference adds 10% to all token categories. The two modifiers stack. Native Batch inputs/outputs are $2/$10 for Opus and $1/$5 for Sonnet before the geography modifier.

## Fast and routed prices

- **Opus 5.6 Fast:** Anthropic quotes $8 input, $0.40 read, $10 five-minute write, $16 one-hour write and $40 output on **Claude Models on Google Cloud (Anthropic managed)**. The last three cache amounts follow the published multipliers. US-only adds 10%; Fast and Batch cannot be combined. Anthropic documents Google-managed Fast availability but leaves its price to Google Cloud. Native Claude API Fast was announced as coming soon. No Sonnet 5.6 Fast offer was listed.
- **OpenRouter:** The exact `anthropic/claude-opus-5.6` and `anthropic/claude-sonnet-5.6` catalogue rows independently match the native Standard prices, including both cache-write durations. Account, provider endpoint and gateway fees can still differ.
- **Amazon Bedrock:** The sampled US East (N. Virginia) and EU (Ireland) price files list global Standard at the native amounts and global Batch input/output at half price. The sampled `us-east-1` non-global SKUs add 10% to Standard and Batch categories that are listed; the sampled `eu-west-1` file has only global 5.6 SKUs. `bedrock-sampled-rates.csv` records 42 exact SKUs, including effective dates. The sample does not establish prices for other regions or unlisted meters.
- **Marketplace billing:** Claude Platform on AWS and Microsoft Foundry use Anthropic’s model rates and invoice in Claude Consumption Units at $0.01 per CCU before marketplace taxes (negotiated discounts affect the conversion). Anthropic-managed Google Cloud also bills in CCUs. Opus 5.6 on Foundry requires **Hosted on Anthropic**. This is separate from AWS-operated Bedrock and independently priced Google-managed Claude. The Google pricing link redirected to a generic page without retrievable 5.6 rows; no Google-managed Standard or Fast numbers are inferred.
- **GitHub Copilot and Radius:** Neither public pricing capture listed the two models at retrieval. No tariff or account entitlement is inferred.

The estimator adds only the four verified Anthropic Standard and OpenRouter catalogue routes. It uses the five-minute write meter; the dossier preserves one-hour writes, Batch, geography and Fast separately. A base model ID does not identify those request-level options. No billing, authentication or model selection changes follow from this update.

## Subscription and cost per task

Anthropic lists both models across paid Claude plans and Sonnet 5.6 as the free default. Its holiday offer halves qualifying usage counted against plan limits from **21 December 2026, 11 am PT through 3 January 2027, 4 pm PT**, subject to the published eligibility cutoff at 10 am PT on 21 December. Eligible existing subscribers also get a reset usable through 24 December at 11:59 pm PT. The offer does not discount API tokens, purchased usage credits or cloud partner usage. Extra holiday guest passes are not available to EU-billed customers.

Both models require adaptive thinking; disabling it returns an error. The launch reports around 10% higher Sonnet 5.6 cost at default effort in its Claude Code evaluation despite unchanged tariffs. Treat that as a workload result, not a price increase. Retest successful-task cost and cache reuse before switching defaults. Anthropic’s web search and Managed Agents runtime charges remain separate from model rates.

## Equal-token examples

Cold and short cached requests each have 100K prompt tokens and 10K output. Cached requests use 90% reads, 5% short writes and 5% fresh input. The long example is 400K prompt and 40K output, with the same split. Claude uses five-minute writes and OpenAI uses 30-minute writes; these are different retention products. No tools or infrastructure fees are included.

| Standard model | Cold short | Cached short | Cached long |
|---|---:|---:|---:|
| Opus 5.6 | $0.6000 | $0.2630 | $1.0520 |
| Sonnet 5.6 | $0.3000 | $0.1315 | $0.5260 |
| Fable 5.2 | $1.2000 | $0.5080 | $2.0320 |
| GPT-6.2 Sol | $0.3000 | $0.1315 | $0.8520 |
| GPT-6.3 Astra | $1.2000 | $0.5260 | $3.4080 |

[OpenAI comparison tariffs](../2026-12-11/README.md) apply the whole-request long-context tier above 272K input. Sonnet 5.6 matches Sol’s short-context example and costs about 38% less in this long example. Tokenisers, reasoning, tool calls and completed-task rates can change the comparison.

## Sources and verification

- [Launch announcement](https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6), [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing), [Fast availability](https://platform.claude.com/docs/en/build-with-claude/fast-mode#availability), [holiday terms](https://support.claude.com/en/articles/19096155).
- [OpenRouter public catalogue](https://openrouter.ai/api/v1/models), [GitHub Copilot table](https://docs.github.com/en/copilot/reference/copilot-billing/models-and-pricing), [Radius catalogue](https://radius.earendil.com/v1/model-pricing), [Bedrock regional price lists](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrockFoundationModels/current/region_index.json).

`pricing.json`, `rates.csv` and `bedrock-sampled-rates.csv` retain the rate cards and comparisons. `sources/manifest.json` records the URLs, timestamps and hashes of the uncompressed HTTP bodies. Run `bun docs/finops/2026-12-21/verify.ts` to check them and the estimator offline.
