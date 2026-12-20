import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { LoaderCircle, X } from 'lucide-react'

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  children,
  className,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'outline' | 'ghost' | 'soft' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
  icon?: ReactNode
}) {
  return (
    <button
      type={type}
      className={clsx('btn', `btn-${variant}`, `btn-${size}`, loading && 'is-loading', className)}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading ? <LoaderCircle size={16} className="spin" aria-hidden="true" /> : icon}
      {children !== undefined && children !== null && <span>{children}</span>}
    </button>
  )
}

export function IconButton({
  label,
  children,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }) {
  return (
    <button type="button" className={clsx('icon-btn', className)} aria-label={label} title={label} {...props}>
      {children}
    </button>
  )
}

export function Card({ children, className, as: Tag = 'div', onClick }: { children: ReactNode; className?: string; as?: 'div' | 'section' | 'article'; onClick?: () => void }) {
  return <Tag className={clsx('card', className)} onClick={onClick}>{children}</Tag>
}

export function SectionHead({ title, sub, action, eyebrow }: { title: ReactNode; sub?: ReactNode; action?: ReactNode; eyebrow?: string }) {
  return (
    <div className="section-head">
      <div>
        {eyebrow && <div className="eyebrow mono">{eyebrow}</div>}
        <h2 className="section-title">{title}</h2>
        {sub && <p className="section-sub">{sub}</p>}
      </div>
      {action && <div className="section-action">{action}</div>}
    </div>
  )
}

export function PageHeader({ eyebrow, title, sub, action }: { eyebrow?: string; title: ReactNode; sub?: ReactNode; action?: ReactNode }) {
  return (
    <header className="page-header">
      <div className="page-header-text">
        {eyebrow && <div className="eyebrow mono">{eyebrow}</div>}
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {action && <div className="page-header-action">{action}</div>}
    </header>
  )
}

export function ProgressBar({ value, className, tone = 'ink' }: { value: number; className?: string; tone?: 'ink' | 'inverse' }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)))
  return (
    <div className={clsx('progress', tone === 'inverse' && 'progress-inverse', className)} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${pct}%` }} />
    </div>
  )
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (next: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="toggle-row">
      <span className="toggle-copy">
        <span className="toggle-label">{label}</span>
        {hint && <span className="toggle-hint">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={clsx('toggle', checked && 'is-on')}
        onClick={() => onChange(!checked)}
      >
        <span />
      </button>
    </label>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'md',
  ariaLabel,
}: {
  value: T
  onChange: (next: T) => void
  options: { value: T; label: ReactNode; title?: string }[]
  className?: string
  size?: 'sm' | 'md'
  ariaLabel?: string
}) {
  return (
    <div className={clsx('segmented', `segmented-${size}`, className)} role="tablist" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          title={option.title}
          className={clsx('segmented-item', value === option.value && 'is-active')}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Spinner({ label = '正在加载' }: { label?: string }) {
  return (
    <div className="loading-inline" role="status">
      <span className="signal-bars" aria-hidden="true"><i /><i /><i /></span>
      <span>{label}</span>
    </div>
  )
}

export function EmptyState({
  title,
  text,
  action,
  illustration,
  compact = false,
}: {
  title: string
  text?: string
  action?: ReactNode
  illustration?: ReactNode
  compact?: boolean
}) {
  return (
    <div className={clsx('empty-state', compact && 'is-compact')}>
      {illustration && <div className="empty-art">{illustration}</div>}
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  )
}

export function Modal({
  open,
  onClose,
  title,
  eyebrow,
  children,
  footer,
  size = 'md',
  hideClose = false,
}: {
  open: boolean
  onClose: () => void
  title?: ReactNode
  eyebrow?: string
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
  hideClose?: boolean
}) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    const timer = window.setTimeout(() => {
      const root = panelRef.current
      const focusable = root?.querySelector<HTMLElement>('[data-autofocus]')
        || root?.querySelector<HTMLElement>('.modal-body input, .modal-body textarea, .modal-body select')
        || root?.querySelector<HTMLElement>('.modal-body button')
        || root?.querySelector<HTMLElement>('.modal-foot button')
        || root?.querySelector<HTMLElement>('.modal-head button')
      focusable?.focus({ preventScroll: true })
    }, 40)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
      window.clearTimeout(timer)
    }
  }, [open])
  if (!open) return null
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={panelRef} className={clsx('modal-panel', `modal-${size}`)} role="dialog" aria-modal="true" aria-labelledby={title ? titleId : undefined}>
        {(title || !hideClose) && (
          <div className="modal-head">
            <div>
              {eyebrow && <div className="eyebrow mono">{eyebrow}</div>}
              {title && <h2 id={titleId} className="modal-title">{title}</h2>}
            </div>
            {!hideClose && (
              <IconButton label="关闭" onClick={onClose}><X size={18} /></IconButton>
            )}
          </div>
        )}
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

export function ConfirmDialog({
  open,
  title,
  text,
  confirmLabel = '确定',
  cancelLabel = '取消',
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  text?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  loading?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      footer={(
        <>
          <Button variant="ghost" onClick={onCancel} disabled={loading}>{cancelLabel}</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
        </>
      )}
    >
      {text && <p className="modal-text">{text}</p>}
    </Modal>
  )
}

export function Tag({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={clsx('tag', className)}>{children}</span>
}

export function Field({ label, hint, children, error }: { label: ReactNode; hint?: ReactNode; children: ReactNode; error?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && !error && <span className="field-hint">{hint}</span>}
      {error && <span className="field-error">{error}</span>}
    </label>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>
}
