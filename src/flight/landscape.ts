// Small mip levels unblock first use. Keep the GPU allocation dimensions
// stable when replacing the pixels, including on WebGPU.
const assets = [
  ['aravalli-sky', 2172, 724],
  ['scrub', 1254, 1254],
  ['neem', 576, 576],
] as const
export type LandscapeImage = ImageBitmap | HTMLCanvasElement

export function release(image: LandscapeImage) {
  if ('close' in image) image.close()
}

export function landscape(signal: AbortSignal) {
  async function read(
    index: number,
    small: boolean,
    target?: HTMLCanvasElement,
  ): Promise<LandscapeImage> {
    const [name, width, height] = assets[index]
    const src = '/flight/' + name + (small ? '-small' : '') + '.webp'
    let image: LandscapeImage
    if (typeof document === 'undefined') {
      const response = await fetch(src, { signal })
      if (!response.ok) throw new Error('Landscape unavailable')
      image = await createImageBitmap(await response.blob(), {
        imageOrientation: 'flipY',
        premultiplyAlpha: 'none',
        ...(small ? { resizeWidth: width, resizeHeight: height } : {}),
      })
    } else {
      // Keep the WebKit texture source and channel format unchanged across
      // upgrades. Switching a canvas to an image can tint foliage after a pan.
      const photo = new Image()
      photo.src = src
      await photo.decode()
      signal.throwIfAborted()
      const canvas = target ?? document.createElement('canvas')
      if (!target) {
        canvas.width = width
        canvas.height = height
      }
      const context = canvas.getContext('2d')!
      context.clearRect(0, 0, width, height)
      context.drawImage(photo, 0, 0, width, height)
      image = canvas
    }
    if (signal.aborted) release(image)
    signal.throwIfAborted()
    return image
  }
  return assets.map((_, i) => {
    // Keep older cached copies of the guide usable if a small file is missing.
    const first = read(i, true)
      .then((image) => ({
        image,
        original: () => read(i, false, 'getContext' in image ? image : undefined),
      }))
      .catch(async () => {
        signal.throwIfAborted()
        return { image: await read(i, false), original: undefined }
      })
      .catch(() => undefined)
    return first
  })
}
export type Landscape = ReturnType<typeof landscape>
