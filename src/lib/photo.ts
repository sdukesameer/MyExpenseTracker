/* A profile photo small enough to live in the synced settings: centre-cropped
   to a square and squeezed on this device before it goes anywhere. No storage
   bucket to set up, and it shows offline like the rest of the settings. */

const SIDE = 224
const MAX_CHARS = 28_000

export async function squarePhoto(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode().catch(() => {
      throw new Error('That file is not a picture this browser can read.')
    })
    const side = Math.min(img.naturalWidth, img.naturalHeight)
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx || !side) throw new Error('This browser cannot resize pictures.')
    canvas.width = canvas.height = SIDE
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, SIDE, SIDE)
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, SIDE, SIDE)
    for (const quality of [0.85, 0.72, 0.6, 0.45, 0.3]) {
      const data = canvas.toDataURL('image/jpeg', quality)
      if (data.length <= MAX_CHARS) return data
    }
    throw new Error('Could not make that picture small enough. Try another.')
  } finally {
    URL.revokeObjectURL(url)
  }
}
