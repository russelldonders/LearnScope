import { useEffect, useState } from 'react'

export default function EvidencePreview({ file }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    setUrl(null)
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || !URL.createObjectURL) return
    const local = URL.createObjectURL(file)
    setUrl(local)
    return () => URL.revokeObjectURL(local)
  }, [file])
  return <>
    {url && <img src={url} alt="" className="size-12 rounded-md object-cover" decoding="async" onError={() => setUrl(null)} />}
    <span className="min-w-0 flex-1 truncate">{file.name}
      <span className="block">{file.size < 1048576 ? Math.ceil(file.size / 1024) + ' KB' : (file.size / 1048576).toFixed(1) + ' MB'}</span>
    </span>
  </>
}
