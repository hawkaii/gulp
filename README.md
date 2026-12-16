# GULP

A one-screen parody toy: type an AI prompt, watch the page estimate its water bill, and pour that water into the mouths of two cartoon CEOs.

Numbers come from OpenAI's July 2026 report, [How much water and electricity does AI use?](https://openai.com/index/how-much-water-and-electricity-does-ai-use/):

| Measure (median query) | Amount |
|---|---|
| Electricity | 0.33 Wh |
| Water at the data center | 0.002 mL |
| Water to generate the electricity (U.S.) | 0.91 mL |
| CO₂e (U.S.) | 0.15 g |

The prototype uses the median query as its base and scales it by the apparent size of the job (recipe question = 1×, code request = 2.3×, capped at 10×). One animated drop is 0.05 mL. These are estimates for a joke, not measurements.

This is a parody. Not affiliated with OpenAI, Anthropic, or the people caricatured.

## Run

```sh
bun install
bun run dev
```

```sh
bun run build
bun run preview
bun run test
```

## Files

- `index.html` — page structure
- `src/style.css` — risograph / alt-comic look
- `src/main.ts` — canvas drops, gulps, sound, receipt, past-prompt chips, session totals, water meter hooks
- On mobile the bill waits until the pour finishes, then slides up as a sheet with an “ask another” button. Past prompts sit under the input as small chips.
- `src/estimate.ts` — water / power / CO₂ estimate
- `src/meter.ts` — inline SVG cooling water gauge with live needle and readout
- `public/art/` — cartoon cutouts and cartoon campus backdrop (`campus.webp`)
