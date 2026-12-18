import { useState } from 'react'
import { MAX_EVIDENCE_BYTES } from '../lib/evidenceLimits'
import { useLanguage } from '../context/LanguageContext'

export default function CaptureFiles({ onSelect }) {
  const { t } = useLanguage()
  const [oversized, setOversized] = useState(false)
  function choose(event) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (!files.length) return
    const tooLarge = files.some(file => file.size > MAX_EVIDENCE_BYTES)
    setOversized(tooLarge)
    if (!tooLarge) onSelect(files)
  }
  return (
    <div className="mt-4 border-t border-hairline pt-3">
      <div className="grid grid-cols-3 gap-2 text-sm">
        {['Photo', 'Video', 'Files'].map((label, index) => (
          <label key={label} className="relative rounded-lg bg-paper border border-hairline py-3 text-center focus-within:ring-2">
            {label}
            <input className="absolute inset-0 w-full opacity-0" type="file" multiple={index === 2}
              capture={index < 2 ? 'environment' : undefined} accept={['image/*', 'video/*'][index]} onChange={choose} />
          </label>
        ))}
      </div>
      <p className="text-xs text-secondary mt-2">Up to 10 MB per file. Get consent before recording. For voice entry you can also use keyboard dictation.</p>
      {oversized && <p role="alert">Nothing added. Select smaller files.</p>}
      <button type="button" className="underline" onClick={() => onSelect([])}>{t('quickLog.fullForm')}</button>
    </div>
  )
}
