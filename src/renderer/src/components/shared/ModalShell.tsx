import React from 'react'
import { X } from 'lucide-react'

export interface ModalShellProps {
  open: boolean
  onClose: () => void
  title: React.ReactNode
  subtitle?: React.ReactNode
  icon?: React.ReactNode
  headerExtra?: React.ReactNode
  footer?: React.ReactNode
  zClass?: string
  maxWidthClass?: string
  heightClass?: string
  backdropClickCloses?: boolean
  children: React.ReactNode
}

/** Unified 4-skin architectural modal frame eliminating duplicated backdrop/chrome across studio modals. */
export const ModalShell: React.FC<ModalShellProps> = ({
  open,
  onClose,
  title,
  subtitle,
  icon,
  headerExtra,
  footer,
  zClass = 'z-50',
  maxWidthClass = 'max-w-[1160px]',
  heightClass = 'max-h-[90vh]',
  backdropClickCloses = true,
  children,
}) => {
  if (!open) return null
  return (
    <div
      className={`fixed inset-0 ${zClass} flex items-center justify-center p-3 sm:p-5 bg-black/70 backdrop-blur-sm`}
      onMouseDown={(e) => {
        if (backdropClickCloses && e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className={`w-full ${maxWidthClass} ${heightClass} flex flex-col rounded-2xl border overflow-hidden shadow-2xl`}
        style={{ background: 'var(--bg-elevated)', borderColor: 'var(--border-default)', color: 'var(--text-primary)' }}
      >
        <div
          className="flex items-center justify-between gap-3 px-4 py-3 border-b shrink-0"
          style={{ background: 'var(--bg-base)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {icon && (
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border"
                style={{ background: 'var(--accent-brass-soft)', borderColor: 'var(--accent-brass-border)', color: 'var(--accent-brass)' }}
              >
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[14px] font-semibold tracking-tight truncate">{title}</div>
              {subtitle && <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>{subtitle}</div>}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {headerExtra}
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭弹窗"
              className="w-7 h-7 rounded-lg flex items-center justify-center border cursor-pointer transition-colors hover:opacity-80"
              style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>
        {footer && (
          <div
            className="px-4 py-2.5 border-t shrink-0 flex items-center justify-between gap-3"
            style={{ background: 'var(--bg-base)', borderColor: 'var(--border-subtle)' }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
