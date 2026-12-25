// Decode using the browser's camera orientation, then send just the resized
// pixels. The original file and its location metadata stay on the device.
export async function prepareProductPhoto(file: File) {
  if (file.size > 20 * 1024 * 1024) throw new Error('Choose a photo under 20 MB.')
  if (!/^image\/(jpeg|png|webp|heic|heif|avif)$/i.test(file.type))
    throw new Error('Choose a JPG, PNG or WebP photo.')

  const image = new Image()
  const url = URL.createObjectURL(file)
  try {
    image.src = url
    await image.decode().catch(() => {
      throw new Error('This photo could not be opened. Try a JPG or PNG.')
    })
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 960 / Math.max(image.naturalWidth, image.naturalHeight))
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not prepare this photo. Try a smaller file.')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.88, 0.76, 0.6, 0.45]) {
      const data = canvas.toDataURL('image/jpeg', quality)
      const prefix = 'data:image/jpeg;base64,'
      if (data.startsWith(prefix) && data.length - prefix.length <= (300 * 1024 * 4) / 3)
        return data
    }
    throw new Error('This photo is too detailed. Try a smaller file.')
  } finally {
    URL.revokeObjectURL(url)
  }
}
