import { useEffect, useState } from 'react'

/** The dark modules of a QR code, as one SVG path in module units. */
interface Drawn {
  size: number
  path: string
}

async function draw(text: string): Promise<Drawn> {
  // Only fetched when a party is hosted: solo play never loads it.
  const { default: qrcode } = await import('qrcode-generator')
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const size = qr.getModuleCount()
  let path = ''
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) if (qr.isDark(row, col)) path += `M${col} ${row}h1v1h-1z`
  }
  return { size, path }
}

/** A QR code for `text`, dark on light with a quiet zone, so any phone camera reads it. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const [drawn, setDrawn] = useState<Drawn & { text: string }>()
  useEffect(() => {
    let active = true
    draw(text)
      .then((result) => active && setDrawn({ ...result, text }))
      .catch(() => {})
    return () => void (active = false)
  }, [text])
  if (!drawn || drawn.text !== text) return <div className="qr" aria-busy="true" />
  const margin = 2
  const box = drawn.size + margin * 2
  return (
    <svg
      className="qr"
      role="img"
      aria-label={label}
      viewBox={`${-margin} ${-margin} ${box} ${box}`}
      shapeRendering="crispEdges"
    >
      <rect x={-margin} y={-margin} width={box} height={box} fill="#fff" />
      <path d={drawn.path} fill="#000" />
    </svg>
  )
}
