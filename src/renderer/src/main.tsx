import React from 'react'
import ReactDOM from 'react-dom/client'
import '@xyflow/react/dist/style.css'
import './index.css'
import App from './App'

interface ErrorBoundaryProps {
  children: React.ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
  errorMessage: string
  errorStack?: string
}

class WorkbenchErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false, errorMessage: '' }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || '未知渲染异常',
      errorStack: error?.stack
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[Workbench ErrorBoundary] Uncaught render error:', error, info.componentStack)
  }

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <div
        className="h-screen w-screen flex items-center justify-center p-6"
        style={{ background: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      >
        <div
          className="apple-modal-panel max-w-lg w-full rounded-[20px] p-7 space-y-4"
          style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-strong)' }}
        >
          <div className="space-y-1.5">
            <div
              className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium"
              style={{
                background: 'var(--accent-brass-soft)',
                color: 'var(--accent-brass)',
                border: '1px solid var(--accent-brass-border)'
              }}
            >
              工作台渲染保护
            </div>
            <h1 className="text-[18px] font-semibold tracking-tight">造境工作台遇到意外异常</h1>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              已拦截本次渲染错误以防止白屏或黑屏，本地项目资产与配置均未受损。您可以点击下方按钮重新加载工作台。
            </p>
          </div>

          <div
            className="rounded-xl p-3 font-mono text-[11px] max-h-36 overflow-auto break-words"
            style={{
              background: 'var(--bg-base)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-secondary)'
            }}
          >
            {this.state.errorMessage}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '', errorStack: undefined })}
              className="wb-btn-secondary px-3.5 py-2 rounded-[10px] text-xs cursor-pointer"
            >
              尝试继续
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="wb-btn-primary px-4 py-2 rounded-[10px] text-xs cursor-pointer"
            >
              重新加载工作台
            </button>
          </div>
        </div>
      </div>
    )
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WorkbenchErrorBoundary>
      <App />
    </WorkbenchErrorBoundary>
  </React.StrictMode>
)
