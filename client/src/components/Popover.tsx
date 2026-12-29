import { useEffect, useRef, useState, type ReactNode } from 'react'

/** A button that opens a small panel; closes on Escape or a click outside. */
export default function Popover({ label, title, active, children }: { label: ReactNode; title: string; active?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', esc) }
  }, [open])

  return (
    <div className="popover" ref={box}>
      <button ref={button} type="button" className={active ? 'on' : ''} aria-expanded={open} onClick={() => setOpen(!open)}>{label}</button>
      {open && <div className="popover-panel" role="dialog" aria-label={title}>{children}</div>}
    </div>
  )
}
