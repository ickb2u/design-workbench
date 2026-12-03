import React, { useEffect, useState } from 'react'
import { CheckCircle2, Info, AlertTriangle, AlertCircle, X } from 'lucide-react'
import { useWorkbenchStore, type ToastItem } from '../store/useWorkbenchStore'

const ToastCard: React.FC<{
  toast: ToastItem
  onDismiss: (id: string) => void
}> = ({ toast, onDismiss }) => {
  const [entered, setEntered] = useState(false)

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setEntered(true))
    return () => window.cancelAnimationFrame(raf)
  }, [])

  const renderIcon = () => {
    switch (toast.kind) {
      case 'success':
        return <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
      case 'warning':
        return <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
      case 'error':
        return <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
      case 'info':
      default:
        return <Info className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent-brass)' }} />
    }
  }

  return (
    <div
      role={toast.kind === 'error' ? 'alert' : 'status'}
      className={`pointer-events-auto w-full rounded-[14px] px-3.5 py-2.5 flex items-start gap-2.5 backdrop-blur-xl transition-all duration-200 ease-out ${
        entered ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-2 scale-[0.97]'
      }`}
      style={{
        background: 'var(--bg-elevated)',
        border: '1px solid var(--border-strong)',
        color: 'var(--text-primary)',
        boxShadow: '0 18px 42px -12px rgba(0, 0, 0, 0.42), inset 0 1px 0 var(--specular-rim)'
      }}
    >
      {renderIcon()}
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="text-[12px] font-semibold leading-snug break-words" style={{ color: 'var(--text-primary)' }}>
          {toast.title}
        </div>
        {toast.detail && (
          <div className="text-[11px] leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>
            {toast.detail}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="关闭通知"
        className="shrink-0 p-1 -mr-1 -mt-0.5 rounded-[7px] opacity-65 hover:opacity-100 transition-opacity cursor-pointer"
        style={{ color: 'var(--text-secondary)' }}
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}

export const ToastViewport: React.FC = () => {
  const toasts = useWorkbenchStore((s) => s.toasts)
  const dismissToast = useWorkbenchStore((s) => s.dismissToast)

  if (toasts.length === 0) return null

  return (
    <div
      role="region"
      aria-label="工作台通知"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[80] flex flex-col gap-2 w-[360px] max-w-[min(360px,calc(100vw-2rem))] pointer-events-none"
    >
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} onDismiss={dismissToast} />
      ))}
    </div>
  )
}
