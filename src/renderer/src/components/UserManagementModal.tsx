import React, { useMemo, useState } from 'react'
import { X, Users, Plus, Shield, Ban, CheckCircle2, Trash2, KeyRound, Coins } from 'lucide-react'
import { useAuthStore } from '../store/useAuthStore'
import type { UserRole } from '../../../shared/auth/userTypes'

interface Props {
  open: boolean
  onClose: () => void
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin: '管理员',
  designer: '主案设计师',
  trial: '体验版用户'
}

export const UserManagementModal: React.FC<Props> = ({ open, onClose }) => {
  const { users, createUser, toggleUserStatus, addUserQuota, resetUserPassword, deleteUser } = useAuthStore()
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all')
  const [newUsername, setNewUsername] = useState('')
  const [newName, setNewName] = useState('')
  const [newPwd, setNewPwd] = useState('123456')
  const [newRole, setNewRole] = useState<UserRole>('trial')
  const [newQuota, setNewQuota] = useState(50)
  const [newDays, setNewDays] = useState(7)
  const [msg, setMsg] = useState('')

  const visible = useMemo(
    () => (roleFilter === 'all' ? users : users.filter((u) => u.role === roleFilter)),
    [users, roleFilter]
  )

  if (!open) return null

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    const res = createUser({
      username: newUsername,
      displayName: newName,
      password: newPwd,
      role: newRole,
      quotaCredits: newQuota,
      validDays: newRole === 'trial' ? newDays : undefined
    })
    if (!res.ok) {
      setMsg(`❌ ${res.error}`)
      return
    }
    setMsg(`✓ 已创建账号 ${newUsername}（初始密码：${newPwd}）`)
    setNewUsername('')
    setNewName('')
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className="apple-modal-panel w-full max-w-[980px] h-[82vh] rounded-[20px] flex flex-col overflow-hidden"
        style={{ color: 'var(--text-primary)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="h-14 px-5 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--border-default)' }}
        >
          <div className="flex items-center gap-2.5">
            <Users className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
            <span className="text-sm font-semibold">用户与团队权限管理中心</span>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              共 {users.length} 个账号 · 活跃 {users.filter((u) => u.status === 'active').length}
            </span>
          </div>
          <button onClick={onClose} className="wb-btn-secondary p-1.5 rounded-lg cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Create New User Bar */}
        <form
          onSubmit={handleCreate}
          className="p-4 grid grid-cols-12 gap-2 items-end"
          style={{ background: 'var(--bg-base)', borderBottom: '1px solid var(--border-default)' }}
        >
          <div className="col-span-2">
            <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>用户名</label>
            <input
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="如 lisi"
              className="w-full px-2.5 py-1.5 rounded-lg text-xs outline-none"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }}
              required
            />
          </div>
          <div className="col-span-2">
            <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>显示姓名</label>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="如 李工(体验)"
              className="w-full px-2.5 py-1.5 rounded-lg text-xs outline-none"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }}
            />
          </div>
          <div className="col-span-2">
            <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>初始密码</label>
            <input
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg text-xs outline-none font-mono"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }}
              required
            />
          </div>
          <div className="col-span-2">
            <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>角色</label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="w-full px-2 py-1.5 rounded-lg text-xs outline-none"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }}
            >
              <option value="trial">体验版用户</option>
              <option value="designer">主案设计师</option>
              <option value="admin">管理员</option>
            </select>
          </div>
          <div className="col-span-1">
            <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>额度</label>
            <input
              type="number"
              value={newQuota}
              onChange={(e) => setNewQuota(Number(e.target.value))}
              className="w-full px-2 py-1.5 rounded-lg text-xs outline-none font-mono"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }}
            />
          </div>
          <div className="col-span-1">
            <label className="text-[10px] block mb-1" style={{ color: 'var(--text-muted)' }}>有效天</label>
            <input
              type="number"
              value={newDays}
              onChange={(e) => setNewDays(Number(e.target.value))}
              className="w-full px-2 py-1.5 rounded-lg text-xs outline-none font-mono"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }}
            />
          </div>
          <div className="col-span-2">
            <button type="submit" className="wb-btn-primary w-full py-1.5 rounded-lg text-xs flex items-center justify-center gap-1 cursor-pointer">
              <Plus className="w-3.5 h-3.5" />
              开通新账号
            </button>
          </div>
          {msg && (
            <div
              className={`col-span-12 text-[11px] mt-1 ${
                msg.startsWith('❌') ? 'text-rose-500' : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {msg}
            </div>
          )}
        </form>

        {/* Filter + User Table */}
        <div className="px-5 py-2.5 flex items-center gap-2" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          {(['all', 'admin', 'designer', 'trial'] as const).map((r) => (
            <button
              key={r}
              onClick={() => setRoleFilter(r)}
              className={`px-3 py-1 rounded-full text-[11px] cursor-pointer ${
                roleFilter === r ? 'wb-btn-primary' : 'wb-btn-secondary'
              }`}
            >
              {r === 'all' ? '全部角色' : ROLE_LABELS[r]}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-default)', color: 'var(--text-muted)' }}>
                <th className="text-left py-2.5 px-3">账号 / 姓名</th>
                <th className="text-left py-2.5 px-3">角色</th>
                <th className="text-left py-2.5 px-3">状态</th>
                <th className="text-left py-2.5 px-3">生图额度</th>
                <th className="text-left py-2.5 px-3">到期时间</th>
                <th className="text-right py-2.5 px-3">操作</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((u) => (
                <tr key={u.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <td className="py-3 px-3">
                    <div className="font-medium">{u.displayName}</div>
                    <div className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>@{u.username}</div>
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px]"
                      style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
                    >
                      <Shield className="w-3 h-3" />
                      {ROLE_LABELS[u.role]}
                    </span>
                  </td>
                  <td className="py-3 px-3">
                    {u.status === 'active' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 text-[11px]">
                        <CheckCircle2 className="w-3.5 h-3.5" /> 正常
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 text-[11px]">
                        <Ban className="w-3.5 h-3.5" /> 已禁用
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 font-mono">
                    {u.quotaCredits < 0 ? '无限' : `${u.quotaCredits - u.usedCredits} / ${u.quotaCredits}`}
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {u.expiresAt ? u.expiresAt.slice(0, 10) : '永久有效'}
                  </td>
                  <td className="py-3 px-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {u.quotaCredits >= 0 && (
                        <button
                          onClick={() => addUserQuota(u.id, 50)}
                          className="wb-btn-secondary px-2 py-1 rounded text-[10px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Coins className="w-3 h-3" /> +50
                        </button>
                      )}
                      <button
                        onClick={() => {
                          resetUserPassword(u.id, '123456')
                          setMsg(`✓ 已将 @${u.username} 密码重置为 123456`)
                        }}
                        className="wb-btn-secondary px-2 py-1 rounded text-[10px] inline-flex items-center gap-1 cursor-pointer"
                        title="重置密码为 123456"
                      >
                        <KeyRound className="w-3 h-3" /> 重置
                      </button>
                      {u.username !== 'admin' && (
                        <>
                          <button
                            onClick={() => toggleUserStatus(u.id)}
                            className="wb-btn-secondary px-2 py-1 rounded text-[10px] cursor-pointer"
                          >
                            {u.status === 'active' ? '禁用' : '启用'}
                          </button>
                          <button
                            onClick={() => deleteUser(u.id)}
                            className="p-1 rounded hover:bg-red-500/20 text-red-400 cursor-pointer"
                            title="删除账号"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
