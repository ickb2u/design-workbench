import { create } from 'zustand'
import {
  hashPasswordSync,
  type AuthSession,
  type PublicUser,
  type UserAccount,
  type UserRole
} from '../../../shared/auth/userTypes'

const USERS_KEY = 'zaojing-users-v1'
const SESSION_KEY = 'zaojing-session-v1'

function createDefaultUsers(): UserAccount[] {
  const now = new Date().toISOString()
  const trialExpiry = new Date(Date.now() + 7 * 86400_000).toISOString()
  return [
    {
      id: 'u-admin',
      username: 'admin',
      displayName: '主理人（管理员）',
      role: 'admin',
      status: 'active',
      quotaCredits: -1,
      usedCredits: 0,
      passwordHash: hashPasswordSync('admin', 'admin123'),
      createdAt: now
    },
    {
      id: 'u-designer',
      username: 'designer',
      displayName: '主案设计师',
      role: 'designer',
      status: 'active',
      quotaCredits: 500,
      usedCredits: 18,
      passwordHash: hashPasswordSync('designer', 'design123'),
      createdAt: now
    },
    {
      id: 'u-trial',
      username: 'trial',
      displayName: '同事体验账号',
      role: 'trial',
      status: 'active',
      quotaCredits: 50,
      usedCredits: 0,
      expiresAt: trialExpiry,
      passwordHash: hashPasswordSync('trial', 'trial123'),
      createdAt: now
    }
  ]
}

function toPublicUser(u: UserAccount): PublicUser {
  const { passwordHash: _ignored, ...pub } = u
  return pub
}

function loadUsers(): UserAccount[] {
  try {
    const raw = window.localStorage.getItem(USERS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as UserAccount[]
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
  } catch {
    // fallback to seed
  }
  const seeded = createDefaultUsers()
  try {
    window.localStorage.setItem(USERS_KEY, JSON.stringify(seeded))
  } catch {
    // ignore
  }
  return seeded
}

function loadSession(): AuthSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY)
    return raw ? (JSON.parse(raw) as AuthSession) : null
  } catch {
    return null
  }
}

interface AuthStoreState {
  users: UserAccount[]
  session: AuthSession | null
  login: (username: string, password: string) => { ok: boolean; error?: string }
  registerTrial: (username: string, displayName: string, password: string) => { ok: boolean; error?: string }
  logout: () => void
  createUser: (input: {
    username: string
    displayName: string
    password: string
    role: UserRole
    quotaCredits: number
    validDays?: number
  }) => { ok: boolean; error?: string }
  toggleUserStatus: (id: string) => void
  addUserQuota: (id: string, delta: number) => void
  resetUserPassword: (id: string, newPassword: string) => void
  deleteUser: (id: string) => void
}

export const useAuthStore = create<AuthStoreState>((set, get) => {
  const persistUsers = (users: UserAccount[]) => {
    try {
      window.localStorage.setItem(USERS_KEY, JSON.stringify(users))
    } catch {
      // ignore
    }
  }

  return {
    users: loadUsers(),
    session: loadSession(),

    login: (username, password) => {
      const uname = username.trim().toLowerCase()
      const user = get().users.find((u) => u.username.toLowerCase() === uname)
      if (!user) return { ok: false, error: '账号不存在，请核对用户名或联系管理员开通' }
      if (user.status === 'disabled') return { ok: false, error: '该账号已被管理员禁用' }
      if (user.expiresAt && new Date(user.expiresAt).getTime() < Date.now()) {
        return { ok: false, error: '体验账号已过期，请联系管理员续期' }
      }
      if (user.passwordHash !== hashPasswordSync(user.username, password)) {
        return { ok: false, error: '密码错误，请重新输入' }
      }

      const now = new Date().toISOString()
      const updatedUsers = get().users.map((u) => (u.id === user.id ? { ...u, lastLoginAt: now } : u))
      persistUsers(updatedUsers)

      const session: AuthSession = {
        token: `zj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
        user: toPublicUser({ ...user, lastLoginAt: now }),
        loggedInAt: now
      }
      try {
        window.localStorage.setItem(SESSION_KEY, JSON.stringify(session))
      } catch {
        // ignore
      }
      set({ users: updatedUsers, session })
      return { ok: true }
    },

    registerTrial: (username, displayName, password) => {
      const uname = username.trim().toLowerCase()
      if (!/^[a-z0-9_.-]{3,24}$/.test(uname)) {
        return { ok: false, error: '用户名需为 3–24 位字母、数字或下划线' }
      }
      if (password.length < 6) return { ok: false, error: '密码长度至少 6 位' }
      if (get().users.some((u) => u.username.toLowerCase() === uname)) {
        return { ok: false, error: '该用户名已被注册' }
      }
      const res = get().createUser({
        username: uname,
        displayName: displayName.trim() || uname,
        password,
        role: 'trial',
        quotaCredits: 30,
        validDays: 7
      })
      if (!res.ok) return res
      return get().login(uname, password)
    },

    logout: () => {
      try {
        window.localStorage.removeItem(SESSION_KEY)
      } catch {
        // ignore
      }
      set({ session: null })
    },

    createUser: (input) => {
      const uname = input.username.trim().toLowerCase()
      if (!uname || !input.password) return { ok: false, error: '用户名与初始密码不能为空' }
      if (get().users.some((u) => u.username.toLowerCase() === uname)) {
        return { ok: false, error: '用户名已存在' }
      }
      const now = new Date().toISOString()
      const newUser: UserAccount = {
        id: `u-${Date.now().toString(36)}`,
        username: uname,
        displayName: input.displayName.trim() || uname,
        role: input.role,
        status: 'active',
        quotaCredits: input.role === 'admin' ? -1 : Math.max(0, input.quotaCredits),
        usedCredits: 0,
        expiresAt: input.validDays ? new Date(Date.now() + input.validDays * 86400_000).toISOString() : undefined,
        passwordHash: hashPasswordSync(uname, input.password),
        createdAt: now
      }
      const next = [...get().users, newUser]
      persistUsers(next)
      set({ users: next })
      return { ok: true }
    },

    toggleUserStatus: (id) => {
      const next = get().users.map((u) =>
        u.id === id && u.username !== 'admin'
          ? { ...u, status: (u.status === 'active' ? 'disabled' : 'active') as 'active' | 'disabled' }
          : u
      )
      persistUsers(next)
      set({ users: next })
    },

    addUserQuota: (id, delta) => {
      const next = get().users.map((u) =>
        u.id === id && u.quotaCredits >= 0 ? { ...u, quotaCredits: Math.max(0, u.quotaCredits + delta) } : u
      )
      persistUsers(next)
      const curSession = get().session
      const syncedUser = curSession ? next.find((u) => u.id === curSession.user.id) : null
      set({
        users: next,
        session: curSession && syncedUser ? { ...curSession, user: toPublicUser(syncedUser) } : curSession
      })
    },

    resetUserPassword: (id, newPassword) => {
      if (!newPassword.trim()) return
      const next = get().users.map((u) =>
        u.id === id ? { ...u, passwordHash: hashPasswordSync(u.username, newPassword.trim()) } : u
      )
      persistUsers(next)
      set({ users: next })
    },

    deleteUser: (id) => {
      const next = get().users.filter((u) => !(u.id === id && u.username !== 'admin'))
      persistUsers(next)
      set({ users: next })
    }
  }
})
