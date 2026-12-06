export type UserRole = 'admin' | 'designer' | 'trial'
export type UserStatus = 'active' | 'disabled'

export interface UserAccount {
  id: string; username: string; displayName: string; role: UserRole; status: UserStatus
  quotaCredits: number; usedCredits: number; expiresAt?: string; passwordHash: string; createdAt: string; lastLoginAt?: string
}

export type PublicUser = Omit<UserAccount, 'passwordHash'>
export interface AuthSession { token: string; user: PublicUser; loggedInAt: string }

export function hashPasswordSync(username: string, password: string): string {
  const input = `zaojing-v1::${username.trim().toLowerCase()}::${password}`
  let h1 = 0xdeadbeef ^ input.length
  let h2 = 0x41c6ce57 ^ input.length
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
}
