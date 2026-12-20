import AccessibleDialog from '../components/AccessibleDialog'

export default function CaptureSheet({ children, onClose }) {
  return (
    <AccessibleDialog label="Capture" onClose={onClose} closeOnBackdrop={false}
      overlayClassName="!items-end" panelClassName="flex flex-col w-full max-w-lg max-h-full overflow-hidden bg-card text-ink rounded-2xl">
      <div className="flex shrink-0 items-center justify-between px-4 pt-4">
        <span className="font-mono text-xs uppercase tracking-widest">Capture</span>
        <button type="button" className="w-11 text-2xl" aria-label="Close" onClick={onClose}>×</button>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4">
        {children}
      </div>
    </AccessibleDialog>
  )
}
