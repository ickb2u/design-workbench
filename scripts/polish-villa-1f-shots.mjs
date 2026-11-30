import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const RENDERS_DIR = join(ROOT, 'demo-output', 'villa-1f-challenge', 'renders')
const MAGPIE_BASE = 'http://127.0.0.1:3425/v1'
const MAGPIE_KEY = 'magpie'
const MAGPIE_MODEL = 'gptfree-pool/gpt-image-2'

async function polish(filename, prompt) {
  const path = join(RENDERS_DIR, filename)
  console.log(`→ Polishing ${filename} via Magpie /images/edits...`)
  const form = new FormData()
  form.append('model', MAGPIE_MODEL)
  form.append('prompt', prompt)
  form.append('size', '1536x1024')
  form.append('n', '1')
  form.append('image', new Blob([readFileSync(path)], { type: 'image/png' }), filename)
  const res = await fetch(`${MAGPIE_BASE}/images/edits`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${MAGPIE_KEY}`,
      'x-openai-actor-authorization': MAGPIE_KEY
    },
    body: form
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 220)}`)
  const data = await res.json()
  const item = data?.data?.[0]
  if (item?.b64_json) writeFileSync(path, Buffer.from(item.b64_json, 'base64'))
  else if (item?.url) writeFileSync(path, Buffer.from(await (await fetch(item.url)).arrayBuffer()))
  else throw new Error('No image returned')
  console.log(`✓ Polished ${filename} (${(statSync(path).size / 1024).toFixed(0)} KB)`)
}

await Promise.all([
  polish(
    '02_dining.png',
    `Refine this exact luxury villa dining room photograph while keeping the overall architecture, round black-and-white veined marble dining table, curved leather chairs, brushed bronze halo ring pendant, left dark smoked-oak sideboard, and foreground cantilevered stone stairs intact.
Fix ONLY these specific details cleanly and photorealistically:
1. Inside the rear-right tall glass-door display cabinet: completely REMOVE the two awkward faucets behind the glass doors; replace the interior of that tall glass cabinet with refined warm-backlit wine & crystal glassware display shelves (stemmed wine glasses, ceramic vessels, wine bottles).
2. On the far-right wall below the window/partition: replace the blank flat grey block with clean continuous dark smoked-oak wainscoting and a flush minimalist baseboard matching the rest of the room.
3. Ensure the round dining table clearly seats 8 curved taupe leather chairs cleanly spaced around it, and harmonize the left sideboard backsplash into cool dark grey-and-white veined marble matching the dining table.
Keep Architectural Digest editorial lighting, crisp vertical lines, zero CG artifacts, zero text.`
  ),
  polish(
    '04_foyer.png',
    `Refine this exact luxury villa entry foyer and vertical circulation corridor photograph while keeping the dark honed charcoal limestone floor, smoked-oak paneling, brushed gunmetal elevator portal on the left, open bronze/wood architectural entry screen with celadon vase on the right, and warm 3000K gallery lighting intact.
Fix ONLY these specific architectural details cleanly and photorealistically:
1. Ensure the bottom landing and first step of the cantilevered dark-stone staircase on the left are completely OPEN and unobstructed for walking—remove or pull back any low wood credenza/cabinet that appears to block access to the bottom stair tread.
2. Through the open corridor/screen looking into the dining room in the background, harmonize the dining chairs to warm taupe-cognac leather around the round black marble table to match the rest of the 1F dining room consistently.
Keep Architectural Digest editorial lighting, crisp architectural geometry, zero text.`
  )
])
console.log('✓ 2 处精修完成！')
