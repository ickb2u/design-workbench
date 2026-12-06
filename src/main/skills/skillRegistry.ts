import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { SkillSummary } from '../../shared/bridgeApi'

export interface LoadedSkill extends SkillSummary {
  filePath: string
  body: string
}

function parseFrontmatter(markdown: string): { meta: Record<string, string | string[]>; body: string } {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!match) throw new Error('SKILL.md is missing YAML frontmatter delimited by ---')
  const meta: Record<string, string | string[]> = {}
  let currentArrayKey: string | null = null
  for (const rawLine of match[1].split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const item = line.match(/^-\s+(.*)$/)
    if (item && currentArrayKey && Array.isArray(meta[currentArrayKey])) {
      ;(meta[currentArrayKey] as string[]).push(item[1].trim().replace(/^['"]|['"]$/g, ''))
      continue
    }
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/)
    if (!kv) continue
    const [, key, val] = kv
    if (val === '') { meta[key] = []; currentArrayKey = key }
    else { meta[key] = val.trim().replace(/^['"]|['"]$/g, ''); currentArrayKey = null }
  }
  return { meta, body: match[2].trim() }
}

function resolveSkillsDir(customDir?: string): string {
  if (customDir && existsSync(customDir)) return customDir
  const res = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const candidates = [
    ...(res ? [resolve(res, 'skills'), resolve(res, 'app.asar.unpacked', 'skills')] : []),
    resolve(process.cwd(), 'skills'),
    resolve(__dirname, '../../skills')
  ]
  return candidates.find((d) => existsSync(d)) ?? resolve(process.cwd(), 'skills')
}

export class SkillRegistry {
  private readonly skillsDir: string

  constructor(customDir?: string) {
    this.skillsDir = resolveSkillsDir(customDir)
  }

  loadAll(): LoadedSkill[] {
    if (!existsSync(this.skillsDir)) return []
    const skills: LoadedSkill[] = []
    for (const entry of readdirSync(this.skillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const filePath = join(this.skillsDir, entry.name, 'SKILL.md')
      if (!existsSync(filePath)) continue
      const { meta, body } = parseFrontmatter(readFileSync(filePath, 'utf-8'))
      const id = typeof meta.id === 'string' && meta.id ? meta.id : entry.name
      skills.push({
        id,
        name: typeof meta.name === 'string' && meta.name ? meta.name : id,
        description: typeof meta.description === 'string' ? meta.description : '',
        triggers: Array.isArray(meta.triggers) ? meta.triggers : [],
        stages: Array.isArray(meta.stages) ? meta.stages : [],
        filePath,
        body
      })
    }
    return skills.sort((a, b) => a.id.localeCompare(b.id))
  }

  listSummaries(): SkillSummary[] {
    return this.loadAll().map(({ id, name, description, triggers, stages }) => ({ id, name, description, triggers, stages }))
  }

  routeSkills(prompt: string, explicitSkillId?: string): LoadedSkill[] {
    const all = this.loadAll()
    const byId = new Map(all.map((s) => [s.id, s]))
    const selected: LoadedSkill[] = [], seen = new Set<string>()
    const add = (skill?: LoadedSkill) => {
      if (skill && !seen.has(skill.id)) { seen.add(skill.id); selected.push(skill) }
    }
    if (explicitSkillId) add(byId.get(explicitSkillId))
    const lower = prompt.toLowerCase()
    for (const skill of all) {
      if (skill.triggers.some((kw) => lower.includes(kw.toLowerCase()))) add(skill)
    }
    if (selected.length === 0) {
      add(byId.get('interior-design-director'))
      add(byId.get('style-ref-extract-zh'))
    }
    add(byId.get('consistency-qa-loop'))
    return selected
  }
}
