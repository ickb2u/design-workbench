import React, { useState } from 'react'
import { Eye, EyeOff, Lock, User, Sparkles, ShieldCheck, ArrowRight } from 'lucide-react'
import { useAuthStore } from '../store/useAuthStore'
import { BrandMark } from './BrandMark'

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
          'radial-gradient(960px 620px at 18% 18%, var(--accent-brass-soft), transparent 64%), radial-gradient(700px 500px at 85% 84%, rgba(94,234,212,0.06), transparent 60%), var(--bg-canvas)',
        color: 'var(--text-primary)'
      }}
    >
      {/* macOS 隐式标题栏拖动条（兼容 hiddenInset 交通灯） */}
      <div className="app-drag-region fixed top-0 inset-x-0 h-11 z-10" />
      <div className="apple-modal-panel relative z-20 w-full max-w-[960px] rounded-[22px] overflow-hidden grid grid-cols-12">
        {/* 左侧 Apple Keynote 级品牌展陈 */}
        <div
          className="col-span-6 p-10 flex flex-col justify-between relative"
          style={{
            background: 'linear-gradient(155deg, var(--bg-base) 0%, var(--bg-surface) 100%)',
            borderRight: '1px solid var(--border-default)'
          }}
        >
          <div className="flex items-center gap-3.5">
            <BrandMark size={48} className="drop-shadow-lg" />
            <div>
              <div className="font-editorial text-[20px] font-semibold tracking-tight">造境工作台</div>
              <div className="text-[10px] tracking-[0.26em] uppercase mt-0.5" style={{ color: 'var(--text-muted)' }}>
                ZAOJING STUDIO · PRO EDITION
              </div>
            </div>
          </div>

          <div className="space-y-4 my-8">
            <div
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px]"
              style={{
                background: 'var(--accent-brass-soft)',
                color: 'var(--accent-brass)',
                border: '1px solid var(--accent-brass-border)'
              }}
            >
              <Sparkles className="w-3.5 h-3.5" />
              全链路 AI 室内 / 建筑 / 庭院设计平台
            </div>
            <h1 className="text-[32px] font-semibold leading-[1.18] tracking-[-0.02em]">
              一张原始平面图
              <br />
              <span style={{ color: 'var(--accent-brass)' }}>5 分钟交付可落地全案</span>
            </h1>
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              融合 10 大一键工坊、画笔/魔棒局部重绘换灯换材、GPU 实时光追 3D 建模、4 阶段多列工作流、房主第一视角全屋漫游视频、国标 CAD 套图与可编辑 .pptx / 带公式 .xlsx / 离线 720° VR 一键交付。
            </p>
          </div>

          <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>支持团队角色权限隔离、体验版额度管控与到期自动校验</span>
          </div>
        </div>

        {/* 右侧玻璃登录 / 注册表单 */}
        <div className="col-span-6 p-10 flex flex-col justify-center">
          <div className="wb-seg-track inline-flex self-start p-1 rounded-full mb-7 gap-1">
            <button
              type="button"
              onClick={() => {
                setMode('login')
                setError('')
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                mode === 'login' ? 'wb-btn-primary' : 'opacity-75 hover:opacity-100'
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
              className={`px-4 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                mode === 'register' ? 'wb-btn-primary' : 'opacity-75 hover:opacity-100'
              }`}
            >
              注册体验账号
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="login-username" className="block text-xs mb-1.5 font-medium" style={{ color: 'var(--text-secondary)' }}>
                用户名
              </label>
              <div className="apple-input flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl">
                <User className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <input
                  id="login-username"
                  name="username"
                  autoComplete="username"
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
                <label htmlFor="login-display-name" className="block text-xs mb-1.5 font-medium" style={{ color: 'var(--text-secondary)' }}>
                  昵称 / 姓名
                </label>
                <div className="apple-input flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl">
                  <input
                    id="login-display-name"
                    name="displayName"
                    autoComplete="name"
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
              <label htmlFor="login-password" className="block text-xs mb-1.5 font-medium" style={{ color: 'var(--text-secondary)' }}>
                密码
              </label>
              <div className="apple-input flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl">
                <Lock className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <input
                  id="login-password"
                  name="password"
                  type={showPwd ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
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
                  aria-label={showPwd ? '隐藏密码' : '显示密码'}
                  title={showPwd ? '隐藏密码' : '显示密码'}
                  className="cursor-pointer opacity-65 hover:opacity-100 transition-opacity"
                >
                  {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="px-3.5 py-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-400">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="wb-btn-primary w-full py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer mt-2"
            >
              <span>{mode === 'login' ? '进入造境工作台' : '创建 7 天免费体验账号并登录'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </form>

          {mode === 'login' && (
            <div className="mt-6 pt-5" style={{ borderTop: '1px solid var(--border-subtle)' }}>
              <div className="text-[11px] mb-2.5" style={{ color: 'var(--text-muted)' }}>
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
                    className="wb-btn-secondary py-1.5 rounded-[9px] text-[11px] cursor-pointer"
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
