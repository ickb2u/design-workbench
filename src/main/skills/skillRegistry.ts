import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { SkillSummary } from '../../shared/bridgeApi'

export interface LoadedSkill extends SkillSummary {
  filePath: string
  body: string
}

function parseFrontmatter(markdown: string): { meta: Record<string, string | string[]>; body: string } {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!match) {
    throw new Error('SKILL.md is missing YAML frontmatter delimited by ---')
  }
  const rawYaml = match[1]
  const body = match[2].trim()
  const meta: Record<string, string | string[]> = {}

  let currentArrayKey: string | null = null
  for (const rawLine of rawYaml.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue

    const itemMatch = line.match(/^-\s+(.*)$/)
    if (itemMatch && currentArrayKey) {
      const list = meta[currentArrayKey]
      if (Array.isArray(list)) {
        list.push(itemMatch[1].trim().replace(/^['"]|['"]$/g, ''))
      }
      continue
    }

    const kvMatch = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/)
    if (!kvMatch) continue
    const [, key, val] = kvMatch
    if (val === '') {
      meta[key] = []
      currentArrayKey = key
    } else {
      meta[key] = val.trim().replace(/^['"]|['"]$/g, '')
      currentArrayKey = null
    }
  }

  return { meta, body }
}

function resolveSkillsDir(customDir?: string): string {
  if (customDir && existsSync(customDir)) return customDir
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const candidates = [
    ...(resourcesPath ? [resolve(resourcesPath, 'skills'), resolve(resourcesPath, 'app.asar.unpacked', 'skills')] : []),
    resolve(process.cwd(), 'skills'),
    resolve(__dirname, '../../skills')
  ]
  for (const dir of candidates) {
    if (existsSync(dir)) return dir
  }
  return resolve(process.cwd(), 'skills')
}

export class SkillRegistry {
  private readonly skillsDir: string

  constructor(customDir?: string) {
    this.skillsDir = resolveSkillsDir(customDir)
  }

  loadAll(): LoadedSkill[] {
    if (!existsSync(this.skillsDir)) return []
    const entries = readdirSync(this.skillsDir, { withFileTypes: true })
    const skills: LoadedSkill[] = []

    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const skillFile = join(this.skillsDir, entry.name, 'SKILL.md')
      if (!existsSync(skillFile)) continue
      const content = readFileSync(skillFile, 'utf-8')
      const { meta, body } = parseFrontmatter(content)
      const id = typeof meta.id === 'string' && meta.id ? meta.id : entry.name
      const name = typeof meta.name === 'string' && meta.name ? meta.name : id
      const description = typeof meta.description === 'string' ? meta.description : ''
      const triggers = Array.isArray(meta.triggers) ? meta.triggers : []
      const stages = Array.isArray(meta.stages) ? meta.stages : []

      skills.push({
        id,
        name,
        description,
        triggers,
        stages,
        filePath: skillFile,
        body
      })
    }

    return skills.sort((a, b) => a.id.localeCompare(b.id))
  }

  listSummaries(): SkillSummary[] {
    return this.loadAll().map(({ id, name, description, triggers, stages }) => ({
      id,
      name,
      description,
      triggers,
      stages
    }))
  }

  routeSkills(prompt: string, explicitSkillId?: string): LoadedSkill[] {
    const all = this.loadAll()
    const byId = new Map(all.map((s) => [s.id, s]))
    const selected: LoadedSkill[] = []
    const seen = new Set<string>()

    const add = (skill?: LoadedSkill) => {
      if (skill && !seen.has(skill.id)) {
        seen.add(skill.id)
        selected.push(skill)
      }
    }

    if (explicitSkillId) {
      add(byId.get(explicitSkillId))
    }

    const lower = prompt.toLowerCase()
    for (const skill of all) {
      if (skill.triggers.some((kw) => lower.includes(kw.toLowerCase()))) {
        add(skill)
      }
    }

    // 默认至少激活室内设计总监与一致性 QA 闭环
    if (selected.length === 0) {
      add(byId.get('interior-design-director'))
      add(byId.get('style-ref-extract-zh'))
    }
    add(byId.get('consistency-qa-loop'))
    return selected
  }
}
