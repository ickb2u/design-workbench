import { create } from 'zustand'
import { hashPasswordSync, type AuthSession, type PublicUser, type UserAccount, type UserRole } from '../../../shared/auth/userTypes'
import { getBrowserStorage, readStoredJson, writeStoredJson } from '../utils/uiHelpers'

const USERS_KEY = 'zaojing-users-v1'
const SESSION_KEY = 'zaojing-session-v1'
const VALID_ROLES = new Set<UserRole>(['admin', 'designer', 'trial'])

function createDefaultUsers(): UserAccount[] {
  const now = new Date().toISOString()
  const trialExpiry = new Date(Date.now() + 7 * 86400_000).toISOString()
  const seeds: Array<[string, string, string, UserRole, number, number, string, string?]> = [
    ['u-admin', 'admin', '主理人（管理员）', 'admin', -1, 0, 'admin123'],
    ['u-designer', 'designer', '主案设计师', 'designer', 500, 18, 'design123'],
    ['u-trial', 'trial', '同事体验账号', 'trial', 50, 0, 'trial123', trialExpiry]
  ]
  return seeds.map(([id, username, displayName, role, quotaCredits, usedCredits, pw, expiresAt]) => ({
    id, username, displayName, role, status: 'active', quotaCredits, usedCredits,
    ...(expiresAt ? { expiresAt } : {}), passwordHash: hashPasswordSync(username, pw), createdAt: now
  }))
}

const toPublicUser = ({ passwordHash: _ignored, ...pub }: UserAccount): PublicUser => pub
const safeNonNeg = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback)
const isUserExpired = (u: Pick<UserAccount, 'expiresAt'>): boolean => {
  if (!u.expiresAt) return false
  const ms = Date.parse(u.expiresAt)
  return Number.isNaN(ms) || Date.now() > ms
}
const isLiveUserForRole = (u: UserAccount | undefined, role: UserRole): u is UserAccount =>
  Boolean(u && u.status === 'active' && !isUserExpired(u) && u.role === role)

const clearPersistedSession = (): void => { try { getBrowserStorage()?.removeItem(SESSION_KEY) } catch { /* ignore */ } }
const persistSession = (session: AuthSession | null): void => {
  if (!session) clearPersistedSession()
  else writeStoredJson(SESSION_KEY, session)
}

function loadUsers(): UserAccount[] {
  const parsed = readStoredJson<UserAccount[] | null>(USERS_KEY, null)
  if (Array.isArray(parsed) && parsed.length > 0) return parsed
  const seeded = createDefaultUsers()
  writeStoredJson(USERS_KEY, seeded)
  return seeded
}

function loadSession(usersList?: UserAccount[]): AuthSession | null {
  try {
    const raw = getBrowserStorage()?.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as AuthSession | null
    if (!parsed || typeof parsed !== 'object' || typeof parsed.token !== 'string' || !parsed.token || !parsed.user || typeof parsed.user !== 'object' || typeof parsed.user.id !== 'string') {
      clearPersistedSession()
      return null
    }
    const matched = (usersList ?? loadUsers()).find((u) => u.id === parsed.user.id)
    if (!isLiveUserForRole(matched, parsed.user.role)) {
      clearPersistedSession()
      return null
    }
    return { ...parsed, user: toPublicUser(matched) }
  } catch {
    clearPersistedSession()
    return null
  }
}

interface AuthStoreState {
  users: UserAccount[]
  session: AuthSession | null
  hydrate: () => void
  login: (username: string, password: string) => { ok: boolean; error?: string }
  registerTrial: (username: string, displayName: string, password: string) => { ok: boolean; error?: string }
  logout: () => void
  consumeCredit: (amount?: number) => { ok: boolean; error?: string; remaining?: number }
  createUser: (input: { username: string; displayName: string; password: string; role: UserRole; quotaCredits: number; validDays?: number }) => { ok: boolean; error?: string }
  toggleUserStatus: (id: string) => void
  addUserQuota: (id: string, delta: number) => void
  resetUserPassword: (id: string, newPassword: string) => void
  deleteUser: (id: string) => void
}

export const useAuthStore = create<AuthStoreState>((set, get) => {
  const commit = (users: UserAccount[], session?: AuthSession | null) => {
    writeStoredJson(USERS_KEY, users)
    if (session !== undefined) {
      persistSession(session)
      set({ users, session })
    } else set({ users })
  }

  const initialUsers = loadUsers()
  return {
    users: initialUsers,
    session: loadSession(initialUsers),

    hydrate: () => {
      const users = loadUsers()
      set({ users, session: loadSession(users) })
    },

    login: (username, password) => {
      const uname = username.trim().toLowerCase()
      const user = get().users.find((u) => u.username.toLowerCase() === uname)
      if (!user) return { ok: false, error: '账号不存在，请核对用户名或联系管理员开通' }
      if (user.status === 'disabled') return { ok: false, error: '该账号已被管理员禁用' }
      if (isUserExpired(user)) return { ok: false, error: '体验账号已过期，请联系管理员续期' }
      if (user.passwordHash !== hashPasswordSync(user.username, password)) return { ok: false, error: '密码错误，请重新输入' }
      const now = new Date().toISOString()
      const updated = { ...user, lastLoginAt: now }
      const session: AuthSession = {
        token: `zj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
        user: toPublicUser(updated),
        loggedInAt: now
      }
      commit(get().users.map((u) => (u.id === user.id ? updated : u)), session)
      return { ok: true }
    },

    registerTrial: (username, displayName, password) => {
      const uname = username.trim().toLowerCase()
      if (!/^[a-z0-9_.-]{3,24}$/.test(uname)) return { ok: false, error: '用户名需为 3–24 位字母、数字或下划线' }
      if (password.length < 6) return { ok: false, error: '密码长度至少 6 位' }
      if (get().users.some((u) => u.username.toLowerCase() === uname)) return { ok: false, error: '该用户名已被注册' }
      const res = get().createUser({ username: uname, displayName: displayName.trim() || uname, password, role: 'trial', quotaCredits: 30, validDays: 7 })
      return res.ok ? get().login(uname, password) : res
    },

    logout: () => { clearPersistedSession(); set({ session: null }) },

    consumeCredit: (amount = 1) => {
      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return { ok: false, error: '扣减额度必须为大于 0 的有效数字' }
      const curSession = get().session
      if (!curSession) return { ok: false, error: '请先登录后再消耗算力额度' }
      const users = get().users
      const user = users.find((u) => u.id === curSession.user.id)
      if (!isLiveUserForRole(user, curSession.user.role)) {
        clearPersistedSession()
        set({ session: null })
        return { ok: false, error: '当前登录会话已失效或账号已停用/过期，请重新登录' }
      }
      const safeUsed = safeNonNeg(user.usedCredits, 0)
      const isUnlimited = user.quotaCredits < 0
      const safeQuota = isUnlimited ? -1 : safeNonNeg(user.quotaCredits, 0)
      if (!isUnlimited && safeUsed + amount > safeQuota) {
        return { ok: false, error: '算力额度不足，请联系管理员充值配额', remaining: Math.max(0, safeQuota - safeUsed) }
      }
      const nextUsed = safeUsed + amount
      const updatedUser: UserAccount = { ...user, quotaCredits: isUnlimited ? user.quotaCredits : safeQuota, usedCredits: nextUsed }
      commit(users.map((u) => (u.id === user.id ? updatedUser : u)), { ...curSession, user: toPublicUser(updatedUser) })
      return { ok: true, remaining: isUnlimited ? Infinity : Math.max(0, safeQuota - nextUsed) }
    },

    createUser: (input) => {
      if (!VALID_ROLES.has(input.role)) return { ok: false, error: '无效的用户角色' }
      if (input.role !== 'trial') {
        const curSession = get().session
        const actor = curSession ? get().users.find((u) => u.id === curSession.user.id) : undefined
        if (!curSession || !isLiveUserForRole(actor, 'admin')) return { ok: false, error: '仅管理员可创建管理员或设计师账号' }
      }
      const uname = input.username.trim().toLowerCase()
      if (!uname || !input.password) return { ok: false, error: '用户名与初始密码不能为空' }
      if (get().users.some((u) => u.username.toLowerCase() === uname)) return { ok: false, error: '用户名已存在' }
      const quotaCredits =
        input.role === 'admin' ? -1 : typeof input.quotaCredits === 'number' && Number.isFinite(input.quotaCredits) ? Math.max(0, Math.round(input.quotaCredits)) : 50
      const expiresAt =
        typeof input.validDays === 'number' && Number.isFinite(input.validDays) && input.validDays > 0
          ? new Date(Date.now() + Math.max(1, Math.min(3650, Math.round(input.validDays))) * 86400_000).toISOString()
          : undefined
      const newUser: UserAccount = {
        id: `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        username: uname, displayName: input.displayName.trim() || uname, role: input.role,
        status: 'active', quotaCredits, usedCredits: 0, expiresAt,
        passwordHash: hashPasswordSync(uname, input.password), createdAt: new Date().toISOString()
      }
      commit([...get().users, newUser])
      return { ok: true }
    },

    toggleUserStatus: (id) => {
      const next = get().users.map((u) =>
        u.id === id && u.username !== 'admin' ? { ...u, status: (u.status === 'active' ? 'disabled' : 'active') as 'active' | 'disabled' } : u
      )
      const curSession = get().session
      if (curSession && curSession.user.id === id) {
        const updated = next.find((u) => u.id === id)
        commit(next, !updated || updated.status === 'disabled' ? null : { ...curSession, user: toPublicUser(updated) })
      } else commit(next)
    },

    addUserQuota: (id, delta) => {
      if (typeof delta !== 'number' || !Number.isFinite(delta)) return
      const roundedDelta = Math.round(delta)
      const next = get().users.map((u) => {
        if (u.id !== id || u.quotaCredits < 0) return u
        const safeUsed = safeNonNeg(u.usedCredits, 0)
        return { ...u, quotaCredits: Math.max(safeUsed, safeNonNeg(u.quotaCredits, safeUsed) + roundedDelta) }
      })
      const curSession = get().session
      const synced = curSession ? next.find((u) => u.id === curSession.user.id) : null
      commit(next, curSession && synced ? { ...curSession, user: toPublicUser(synced) } : undefined)
    },

    resetUserPassword: (id, newPassword) => {
      const trimmed = newPassword.trim()
      if (!trimmed) return
      commit(get().users.map((u) => (u.id === id ? { ...u, passwordHash: hashPasswordSync(u.username, trimmed) } : u)))
    },

    deleteUser: (id) => {
      const next = get().users.filter((u) => !(u.id === id && u.username !== 'admin'))
      const curSession = get().session
      commit(next, curSession && !next.some((u) => u.id === curSession.user.id) ? null : undefined)
    }
  }
})
