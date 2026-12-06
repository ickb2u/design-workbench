/**
 * Zero-Dependency Deterministic Shrinking Property-Based Testing (PBT) Engine
 *
 * Provides:
 * - Mulberry32 deterministic PRNG (`createRng`)
 * - Composable generators (`arb`) including adversarial strings, edge floats, and SSRF URLs
 * - Greedy structural counterexample shrinker (`shrinkValue`)
 * - Sync/async property runner (`forall`) with minimal counterexample reporting
 * - Suite harness (`runPropertySuites`) with trial counters and timing summary
 */

const DEFAULT_ALPHABET =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 _-./:@#'

const CJK_SNIPPETS = [
  '客厅', '主卧', '餐厅', '书房', '轻法式', '胡桃木', '微水泥', '黄铜',
  '大酒柜', '钢琴位', '入户玄关', '主卫干湿分离', '开放式厨房', '全屋地暖'
]

const ADVERSARIAL_TOKENS = [
  '</script>',
  '</SCRIPT><img src=x onerror=alert(1)>',
  '</style><script>alert(1)</script>',
  '-->',
  '<!--',
  '[/DW_INTAKE_V1]',
  '[DW_INTAKE_V1]',
  '[/DW_REVIEW_V1]',
  '[DW_REVIEW_V1]',
  '\u2028',
  '\u2029',
  "'",
  '"',
  '&',
  '<',
  '>',
  '\0',
  '\x01',
  '\x07',
  '\x1b',
  '\x7f',
  'javascript:alert(1)',
  'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
  '../../etc/passwd',
  '${process.env.SECRET}'
]

let activeTrialRecorder = null

function hashSeed(baseSeed, label) {
  let h = (baseSeed >>> 0) ^ 0x811c9dc5
  for (let i = 0; i < label.length; i++) {
    h ^= label.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

/**
 * Deterministic Mulberry32 PRNG.
 * Callable directly (`rng() -> [0, 1)`) and exposes ergonomic helper methods.
 */
export function createRng(seed = 0x20260410) {
  let state = (Number(seed) >>> 0) || 1
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const rng = () => next()
  rng.seed = Number(seed) >>> 0
  rng.next = next
  rng.int = (min, max) => {
    const lo = Math.ceil(Math.min(min, max))
    const hi = Math.floor(Math.max(min, max))
    return lo + Math.floor(next() * (hi - lo + 1))
  }
  rng.float = (min, max) => min + next() * (max - min)
  rng.bool = (pTrue = 0.5) => next() < pTrue
  rng.pick = (arr) => arr[Math.floor(next() * arr.length)]
  return rng
}

function isBlockedPublicIpv4(a, b, c) {
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true
  if (a === 192 && b === 168) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 198 && b === 51 && c === 100) return true
  if (a === 203 && b === 0 && c === 113) return true
  return false
}

function samplePrivateIpv4(rng) {
  const kind = rng.int(0, 10)
  switch (kind) {
    case 0: return `127.${rng.int(0, 255)}.${rng.int(0, 255)}.${rng.int(0, 255)}`
    case 1: return `10.${rng.int(0, 255)}.${rng.int(0, 255)}.${rng.int(0, 255)}`
    case 2: return `172.${rng.int(16, 31)}.${rng.int(0, 255)}.${rng.int(0, 255)}`
    case 3: return `192.168.${rng.int(0, 255)}.${rng.int(0, 255)}`
    case 4: return `169.254.${rng.int(0, 255)}.${rng.int(0, 255)}`
    case 5: return `100.${rng.int(64, 127)}.${rng.int(0, 255)}.${rng.int(0, 255)}`
    case 6: return `0.${rng.int(0, 255)}.${rng.int(0, 255)}.${rng.int(0, 255)}`
    case 7: return `192.0.2.${rng.int(0, 255)}`
    case 8: return `198.${rng.int(18, 19)}.${rng.int(0, 255)}.${rng.int(0, 255)}`
    case 9: return `203.0.113.${rng.int(0, 255)}`
    default: return `${rng.int(224, 255)}.${rng.int(0, 255)}.${rng.int(0, 255)}.${rng.int(0, 255)}`
  }
}

function hex16(rng) {
  return rng.int(0, 0xffff).toString(16)
}

export const arb = {
  int(min, max) {
    return (rng) => rng.int(min, max)
  },

  float(min, max) {
    return (rng) => rng.float(min, max)
  },

  edgeFloat() {
    const edges = [
      NaN,
      Infinity,
      -Infinity,
      -0,
      0,
      -1e6,
      1e6,
      -1e-6,
      1e-6,
      Number.MAX_SAFE_INTEGER,
      -Number.MAX_SAFE_INTEGER
    ]
    return (rng) => (rng.bool(0.55) ? rng.pick(edges) : rng.float(-10000, 10000))
  },

  bool(pTrue = 0.5) {
    return (rng) => rng.bool(pTrue)
  },

  oneOf(...vals) {
    return (rng) => rng.pick(vals)
  },

  pick(arr) {
    return (rng) => rng.pick(arr)
  },

  choose(...gens) {
    return (rng) => rng.pick(gens)(rng)
  },

  array(gen, minLen = 0, maxLen = 8) {
    return (rng) => {
      const len = rng.int(minLen, maxLen)
      const out = new Array(len)
      for (let i = 0; i < len; i++) out[i] = gen(rng)
      return out
    }
  },

  record(shape) {
    const entries = Object.entries(shape)
    return (rng) => {
      const obj = {}
      for (const [key, gen] of entries) {
        obj[key] = gen(rng)
      }
      return obj
    }
  },

  tuple(...gens) {
    return (rng) => gens.map((g) => g(rng))
  },

  map(gen, fn) {
    return (rng) => fn(gen(rng))
  },

  string(minLen = 0, maxLen = 32, alphabet = DEFAULT_ALPHABET) {
    return (rng) => {
      const len = rng.int(minLen, maxLen)
      let out = ''
      for (let i = 0; i < len; i++) {
        out += alphabet[Math.floor(rng() * alphabet.length)]
      }
      return out
    }
  },

  adversarialString() {
    return (rng) => {
      const parts = rng.int(2, 6)
      let out = ''
      for (let i = 0; i < parts; i++) {
        const mode = rng.int(0, 3)
        if (mode === 0) out += rng.pick(ADVERSARIAL_TOKENS)
        else if (mode === 1) out += rng.pick(CJK_SNIPPETS)
        else if (mode === 2) out += arb.string(1, 8)(rng)
        else out += `${rng.pick(ADVERSARIAL_TOKENS)}${rng.pick(CJK_SNIPPETS)}`
      }
      return out
    }
  },

  privateOrBadUrl() {
    return (rng) => {
      const cls = rng.int(0, 15)
      const path = `/img_${rng.int(1, 999)}.png`
      switch (cls) {
        case 0: return `https://${samplePrivateIpv4(rng)}${path}`
        case 1: return `https://[::ffff:${samplePrivateIpv4(rng)}]${path}`
        case 2: return `https://[::ffff:7f00:${rng.int(1, 255).toString(16)}]${path}`
        case 3: return `https://[64:ff9b::${samplePrivateIpv4(rng)}]${path}`
        case 4: return `https://[2002:7f00:${hex16(rng)}::1]${path}`
        case 5: return `https://[2001:0:${hex16(rng)}:${hex16(rng)}:${hex16(rng)}:${hex16(rng)}:${hex16(rng)}:${hex16(rng)}]${path}`
        case 6: return `https://[fe80::5efe:${samplePrivateIpv4(rng)}]${path}`
        case 7: return `https://[2001:db8::200:5efe:${samplePrivateIpv4(rng)}]${path}`
        case 8: return `https://[fd${rng.int(0, 255).toString(16).padStart(2, '0')}:${hex16(rng)}::1]${path}`
        case 9: return `https://[::1]${path}`
        case 10: return `https://localhost${'.'.repeat(rng.int(1, 4))}${path}`
        case 11: return `https://app.${rng.pick(['localhost', 'local', 'internal', 'lan', 'home.arpa'])}${path}`
        case 12: return `https://93.184.216.34:${rng.pick([80, 8080, 8443, 3000, 9222])}${path}`
        case 13: return `${rng.pick(['http', 'ftp', 'file', 'gopher'])}://93.184.216.34${path}`
        case 14: return `https://user:pass@93.184.216.34${path}`
        default: return `https://${rng.pick(['2130706433', '0x7f000001', '0177.0.0.1', '[::]', 'localhost..'])}${path}`
      }
    }
  },

  publicIpv4Url() {
    return (rng) => {
      for (let i = 0; i < 64; i++) {
        const a = rng.int(1, 223)
        const b = rng.int(0, 255)
        const c = rng.int(0, 255)
        const d = rng.int(1, 254)
        if (!isBlockedPublicIpv4(a, b, c)) {
          return `https://${a}.${b}.${c}.${d}/asset_${rng.int(1, 9999)}.png`
        }
      }
      return 'https://93.184.216.34/fallback.png'
    }
  }
}

/**
 * Produce progressively smaller structural shrink candidates for numbers, strings,
 * arrays, and plain objects.
 */
export function shrinkValue(val) {
  if (val === null || val === undefined || typeof val === 'boolean') return []

  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return [0]
    if (val === 0) return []
    const out = [0]
    const half = Number.isInteger(val) ? Math.trunc(val / 2) : Math.round((val / 2) * 1000) / 1000
    if (half !== 0 && half !== val) out.push(half)
    const towardZero = val > 0 ? Math.max(0, val - 1) : Math.min(0, val + 1)
    if (towardZero !== val && !out.includes(towardZero)) out.push(towardZero)
    if (!Number.isInteger(val)) {
      const rounded = Math.trunc(val)
      if (rounded !== val && !out.includes(rounded)) out.push(rounded)
    }
    return out
  }

  if (typeof val === 'string') {
    if (val.length === 0) return []
    const out = ['']
    if (val.length > 1) {
      const mid = Math.floor(val.length / 2)
      out.push(val.slice(0, mid), val.slice(mid))
      const step = Math.max(1, Math.floor(val.length / 8))
      for (let i = 0; i < val.length && out.length < 14; i += step) {
        out.push(val.slice(0, i) + val.slice(i + 1))
      }
      out.push(val[0], val[val.length - 1])
    }
    return [...new Set(out)].filter((s) => s.length < val.length)
  }

  if (Array.isArray(val)) {
    if (val.length === 0) return []
    const out = [[]]
    if (val.length > 1) {
      const mid = Math.floor(val.length / 2)
      out.push(val.slice(0, mid), val.slice(mid))
      const maxDrops = Math.min(val.length, 8)
      for (let i = 0; i < maxDrops; i++) {
        out.push([...val.slice(0, i), ...val.slice(i + 1)])
      }
    }
    const maxElemShrinks = Math.min(val.length, 6)
    for (let i = 0; i < maxElemShrinks; i++) {
      for (const shrunkElem of shrinkValue(val[i]).slice(0, 3)) {
        const copy = val.slice()
        copy[i] = shrunkElem
        out.push(copy)
      }
    }
    return out
  }

  if (typeof val === 'object' && Object.getPrototypeOf(val) === Object.prototype) {
    const out = []
    const keys = Object.keys(val)
    for (const k of keys) {
      for (const shrunkField of shrinkValue(val[k]).slice(0, 3)) {
        out.push({ ...val, [k]: shrunkField })
      }
    }
    return out
  }

  return []
}

function safeFormat(value) {
  try {
    const str = JSON.stringify(value, (_k, v) => {
      if (typeof v === 'number' && !Number.isFinite(v)) return String(v)
      if (typeof v === 'bigint') return `${v}n`
      return v
    })
    return str && str.length > 320 ? `${str.slice(0, 320)}...` : str
  } catch {
    return String(value)
  }
}

export class PropertyFailureError extends Error {
  constructor(details) {
    super(
      `Property "${details.name}" failed on trial #${details.trial} (seed=${details.seed}, shrinks=${details.shrinkSteps}):\n` +
        `  Reason: ${details.reason}\n` +
        `  Minimal Counterexample: ${safeFormat(details.minimalCounterexample)}\n` +
        `  Original Input:         ${safeFormat(details.originalInput)}`
    )
    this.name = 'PropertyFailureError'
    this.details = details
  }
}

async function evaluatePredicate(predicate, input) {
  try {
    const res = await predicate(input)
    if (res === false) {
      return { failed: true, reason: 'Predicate returned false' }
    }
    return { failed: false, reason: '' }
  } catch (err) {
    return {
      failed: true,
      reason: err instanceof Error ? err.message : String(err)
    }
  }
}

/**
 * Run `runs` deterministic randomized trials of `predicate(gen(rng))`.
 * On first failure, greedily shrinks the failing value to a minimal counterexample.
 */
export async function forall(name, gen, predicate, opts = {}) {
  const runs = opts.runs ?? 100
  const baseSeed = opts.seed ?? 0x20260410
  const seed = opts.exactSeed ? baseSeed : hashSeed(baseSeed, name)
  const maxShrinks = opts.maxShrinks ?? 60
  const rng = createRng(seed)
  const t0 = Date.now()

  for (let trial = 1; trial <= runs; trial++) {
    const input = gen(rng)
    if (activeTrialRecorder) activeTrialRecorder(1)
    const outcome = await evaluatePredicate(predicate, input)
    if (outcome.failed) {
      let best = input
      let bestReason = outcome.reason
      let shrinkSteps = 0

      while (shrinkSteps < maxShrinks) {
        const candidates = shrinkValue(best)
        let improved = false
        for (const cand of candidates) {
          const check = await evaluatePredicate(predicate, cand)
          if (check.failed) {
            best = cand
            bestReason = check.reason
            shrinkSteps++
            improved = true
            break
          }
        }
        if (!improved) break
      }

      throw new PropertyFailureError({
        name,
        seed,
        trial,
        shrinkSteps,
        originalInput: input,
        minimalCounterexample: best,
        reason: bestReason
      })
    }
  }

  return { name, runs, seed, ms: Date.now() - t0 }
}

/**
 * Execute an ordered list of `{ name, fn }` property test suites,
 * print a crisp pass/fail summary table, and set non-zero exitCode on failure.
 */
export async function runPropertySuites(suites, { seed = 0x20260410 } = {}) {
  const globalStart = Date.now()
  const results = []
  let totalTrials = 0

  console.log(`\nDesign Workbench — Property-Based & Formal Invariant Verification (seed=${seed})\n`)

  for (const suite of suites) {
    let suiteTrials = 0
    activeTrialRecorder = (n) => {
      suiteTrials += n
    }
    const start = Date.now()
    try {
      const res = await suite.fn({ seed })
      const ms = Date.now() - start
      let detail = ''
      if (typeof res === 'string') {
        detail = res
      } else if (res && typeof res === 'object') {
        if (typeof res.extraTrials === 'number') suiteTrials += res.extraTrials
        detail = res.detail || ''
      }
      totalTrials += suiteTrials
      results.push({ name: suite.name, passed: true, trials: suiteTrials, ms, detail })
      const trialTag = suiteTrials > 0 ? `${suiteTrials} trials, ` : ''
      console.log(`  PASS  ${suite.name} (${trialTag}${ms}ms)${detail ? ` — ${detail}` : ''}`)
    } catch (error) {
      const ms = Date.now() - start
      totalTrials += suiteTrials
      results.push({ name: suite.name, passed: false, trials: suiteTrials, ms, error })
      console.error(`  FAIL  ${suite.name} (${ms}ms)`)
      console.error(`        ${error instanceof Error ? error.stack || error.message : String(error)}`)
    } finally {
      activeTrialRecorder = null
    }
  }

  const totalMs = Date.now() - globalStart
  const passed = results.filter((r) => r.passed).length
  const failed = results.length - passed
  console.log('\n' + '='.repeat(88))
  console.log(
    `PBT Summary: ${passed}/${results.length} suites passed | ${totalTrials} randomized trials | ${totalMs}ms | seed=${seed}`
  )
  if (failed > 0) {
    console.log(`FAILED SUITES (${failed}):`)
    for (const r of results.filter((x) => !x.passed)) {
      console.log(`  - ${r.name}`)
    }
    process.exitCode = 1
  }
  console.log('='.repeat(88) + '\n')
  return { passed, failed, total: results.length, totalTrials, totalMs, results }
}
