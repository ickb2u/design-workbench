import React, { useState } from 'react'
import { Compass, Eye, EyeOff, Lock, User, Sparkles, ShieldCheck, ArrowRight } from 'lucide-react'
import { useAuthStore } from '../store/useAuthStore'

export const LoginScreen: React.FC = () => {
  const { login, registerTrial } = useAuthStore()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('admin')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('admin123')
  const [showPwd, setShowPwd] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    const res =
      mode === 'login' ? login(username, password) : registerTrial(username, displayName, password)
    if (!res.ok) setError(res.error || '登录失败')
  }

  return (
    <div
      className="h-screen w-screen flex items-center justify-center p-8 overflow-hidden relative"
      style={{
        background:
          'radial-gradient(900px 600px at 18% 20%, var(--accent-brass-soft), transparent 65%), var(--bg-canvas)',
        color: 'var(--text-primary)'
      }}
    >
      <div
        className="w-full max-w-[960px] rounded-2xl overflow-hidden grid grid-cols-12 shadow-2xl"
        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-strong)' }}
      >
        {/* 左侧品牌展陈 */}
        <div
          className="col-span-6 p-10 flex flex-col justify-between relative"
          style={{
            background:
              'linear-gradient(155deg, var(--bg-base) 0%, var(--bg-surface) 100%)',
            borderRight: '1px solid var(--border-default)'
          }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center"
              style={{ background: 'var(--accent-brass-soft)', border: '1px solid var(--accent-brass-border)' }}
            >
              <Compass className="w-5 h-5" style={{ color: 'var(--accent-brass)' }} />
            </div>
            <div>
              <div className="font-editorial text-lg font-semibold tracking-widest">造境工作台</div>
              <div className="text-[10px] tracking-[0.26em] uppercase" style={{ color: 'var(--text-muted)' }}>
                DESIGN WORKBENCH STUDIO
              </div>
            </div>
          </div>

          <div className="space-y-4 my-8">
            <div
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px]"
              style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)', border: '1px solid var(--accent-brass-border)' }}
            >
              <Sparkles className="w-3.5 h-3.5" />
              全链路 AI 室内 / 建筑 / 庭院设计平台
            </div>
            <h1 className="text-3xl font-semibold leading-snug tracking-wide">
              一张原始平面图
              <br />
              <span style={{ color: 'var(--accent-brass)' }}>5 分钟交付全案</span>
            </h1>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              集成真 3D 毫米建模、4 阶段多列工作流、2×2 宫格同生、国标 4 张 CAD 施工套图、12 区家具 BOM 与 3MB 微信暗黑画廊提案。
            </p>
          </div>

          <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>支持团队账号权限隔离、体验版额度管控与到期自动校验</span>
          </div>
        </div>

        {/* 右侧登录 / 注册表单 */}
        <div className="col-span-6 p-10 flex flex-col justify-center">
          <div className="flex items-center gap-2 mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login')
                setError('')
              }}
              className={`px-4 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${
                mode === 'login' ? 'wb-btn-primary' : 'wb-btn-secondary'
              }`}
            >
              账号登录
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register')
                setUsername('')
                setPassword('')
                setError('')
              }}
              className={`px-4 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${
                mode === 'register' ? 'wb-btn-primary' : 'wb-btn-secondary'
              }`}
            >
              注册体验账号
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                用户名
              </label>
              <div
                className="flex items-center gap-2 px-3 py-2.5 rounded-xl"
                style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
              >
                <User className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="请输入账号（如 admin / designer / trial）"
                  className="flex-1 bg-transparent text-xs outline-none"
                  style={{ color: 'var(--text-primary)' }}
                  required
                />
              </div>
            </div>

            {mode === 'register' && (
              <div>
                <label className="block text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  昵称 / 姓名
                </label>
                <div
                  className="flex items-center gap-2 px-3 py-2.5 rounded-xl"
                  style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                >
                  <input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="如：张工（室内主案）"
                    className="flex-1 bg-transparent text-xs outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                密码
              </label>
              <div
                className="flex items-center gap-2 px-3 py-2.5 rounded-xl"
                style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
              >
                <Lock className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
                <input
                  type={showPwd ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入密码"
                  className="flex-1 bg-transparent text-xs outline-none"
                  style={{ color: 'var(--text-primary)' }}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="cursor-pointer opacity-70 hover:opacity-100"
                >
                  {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="px-3 py-2 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="wb-btn-primary w-full py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>{mode === 'login' ? '进入造境工作台' : '创建 7 天免费体验账号并登录'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </form>

          {mode === 'login' && (
            <div className="mt-6 pt-5" style={{ borderTop: '1px solid var(--border-subtle)' }}>
              <div className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>
                一键填入内置演示账号：
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: '管理员', u: 'admin', p: 'admin123' },
                  { label: '设计师', u: 'designer', p: 'design123' },
                  { label: '体验版', u: 'trial', p: 'trial123' }
                ].map((acc) => (
                  <button
                    key={acc.u}
                    type="button"
                    onClick={() => {
                      setUsername(acc.u)
                      setPassword(acc.p)
                      setError('')
                    }}
                    className="wb-btn-secondary py-1.5 rounded-lg text-[11px] cursor-pointer"
                  >
                    {acc.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
