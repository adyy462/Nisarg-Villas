import React, { useEffect, useId, useRef } from 'react';
import { X, Check, Circle } from 'lucide-react';
import { currency, compactMoney, statusClass } from './model.js';

export function Button({ variant = 'secondary', icon: Icon, children, className = '', type = 'button', ...props }) {
  return <button type={type} className={`button ${variant} ${className}`} {...props}>
    {Icon && <Icon size={17} aria-hidden="true" />}<span>{children}</span>
  </button>;
}

export function Money({ value, compact = false, className = '', ...props }) {
  return <span className={`money ${className}`} aria-label={compact ? currency(value) : undefined} {...props}>{compact ? compactMoney(value) : currency(value)}</span>;
}

export function StatusBadge({ status }) {
  return <span className={`status-badge ${statusClass(status)}`}>
    {status === 'Sold' ? <Check size={12} aria-hidden="true" /> : <Circle size={7} fill="currentColor" aria-hidden="true" />}{status}
  </span>;
}

export function Field({ label, children, hint }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small className="field-hint">{hint}</small>}</label>;
}

export function EmptyState({ icon: Icon, title, description, children }) {
  return <div className="empty-state">{Icon && <span className="empty-icon"><Icon size={28} aria-hidden="true" /></span>}<h3>{title}</h3><p>{description}</p>{children}</div>;
}

export function Modal({ title, subtitle, onClose, children, wide = false }) {
  const ref = useRef(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const element = ref.current;
    if (element && !element.open) {
      try { element.showModal(); } catch { element.setAttribute('open', ''); }
    }
    return () => { if (element?.open) element.close(); };
  }, []);
  return <dialog ref={ref} className={`nv-dialog ${wide ? 'wide' : ''}`} aria-labelledby={titleId}
    onCancel={event => {
      // A file input also emits a bubbling cancel event when its picker closes.
      // Only cancellation of this dialog itself should request closing it.
      if (event.target !== ref.current) return;
      event.preventDefault(); closeRef.current();
    }}
    onClick={event => {
      if (event.target !== ref.current) return;
      const box = ref.current.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose();
    }}>
    <div className="dialog-header"><div><h2 id={titleId}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={21} /></button></div>
    <div className="dialog-body">{children}</div>
  </dialog>;
}

export function ConfirmDialog({ title = 'Remove this record?', description, onCancel, onConfirm }) {
  return <Modal title={title} onClose={onCancel}><p className="confirmation-copy">{description}</p><div className="form-actions"><Button onClick={onCancel}>Keep record</Button><Button variant="danger" onClick={onConfirm}>Remove record</Button></div></Modal>;
}
