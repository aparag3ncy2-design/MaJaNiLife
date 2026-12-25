import { surface as makeSurface, type Painter } from './paint'

type Random = () => number

// A tileable wash at several scales. The extra row and column close the
// pattern across mip levels, including on roofs with a curved boundary.
export function mineralWash(c: Painter, strength: number) {
  const tile = makeSurface(5, 5)
  const ctx = tile.getContext('2d')!
  let seed = 17213
  c.save()
  for (const n of [4, 11, 32, 81]) {
    tile.width = tile.height = n + 1
    const pixels = ctx.createImageData(n + 1, n + 1)
    for (let y = 0; y <= n; y++)
      for (let x = 0; x <= n; x++) {
        const k = (y * (n + 1) + x) * 4
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
        const tone =
          x === n || y === n ? pixels.data[((y % n) * (n + 1) + (x % n)) * 4] : seed >>> 24
        pixels.data[k] = pixels.data[k + 1] = pixels.data[k + 2] = tone
        pixels.data[k + 3] = 255
      }
    ctx.putImageData(pixels, 0, 0)
    c.globalAlpha = strength * (n === 4 ? 1 : 0.63)
    c.drawImage(tile, 0.5, 0.5, n, n, 0, 0, c.canvas.width, c.canvas.height)
  }
  c.restore()
}

// Expansion joints in the exposed roof screed catch dust on the recessed
// side and daylight on the opposite lip. The texture covers 9.6 metres.
export function roofDeck(c: Painter) {
  c.fillStyle = '#fffefb'
  c.fillRect(0, 0, 288, 288)
  mineralWash(c, 0.078)
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 288; j += 96) {
      c.fillStyle = '#63594728'
      c.fillRect(j + 3, 0, 3.5, 288)
      c.fillStyle = '#51483979'
      c.fillRect(j + 4, 0, 0.88, 288)
      c.fillStyle = '#ffffff9a'
      c.fillRect(j + 5, 0, 1, 288)
    }
    c.translate(288, 0)
    c.rotate(Math.PI / 2)
  }
}

// Bonded rubble stone. Shared, jittered courses avoid straight brick seams.
// Short chamfers catch light on the upper edges and leave darker recessed joints.
export function fieldstone(c: Painter, random: Random) {
  const palette = [
    '#b2a393',
    '#aa8a6a',
    '#948a80',
    '#d2bb92',
    '#bcb6a8',
    '#b08d66',
    '#d5c7b1',
    '#887d71',
    '#a69f8d',
    '#cfa77d',
  ]
  c.fillStyle = '#776d60'
  c.fillRect(0, 0, 512, 256)
  const jitter = Array.from({ length: 16 }, () =>
    Array.from({ length: 32 }, () => random() * 5 - 2.5),
  )
  const shift = (i: number, j: number) => jitter[j % 16][i % 32]
  for (let y = 0; y < 16;) {
    const rows = y === 15 || random() < 0.33 ? 1 : 2
    const edge = (i: number, j: number) => j * 16 + shift(i, j)
    for (let i = 0; i < 32;) {
      const n = Math.min(32 - i, 1 + Math.floor(random() * (rows + 2)))
      const a = i * 16 + shift(i, y),
        b = (i + n) * 16 + shift(i + n, y)
      const left = edge(i, y),
        right = edge(i + n, y)
      const low = edge(i, y + rows),
        end = edge(i + n, y + rows)
      const cut = 2 + random() * 4
      const tone = palette[Math.floor(random() * palette.length)]
      const shape = new Path2D()
      shape.moveTo(a + cut, left)
      for (let j = i + 1; j < i + n; j++) shape.lineTo(j * 16, edge(j, y))
      shape.lineTo(b - cut, right)
      shape.lineTo(b - 0.5, right + cut)
      shape.lineTo(b - 0.8, end - 2)
      shape.lineTo(b - 3, end - 1)
      for (let j = i + n - 1; j > i; j--) shape.lineTo(j * 16, edge(j, y + rows) - 1)
      shape.lineTo(a + cut, low - 1)
      shape.lineTo(a + 0.3, low - cut)
      shape.lineTo(a + 0.3, left + 3)
      shape.closePath()
      const l = c.createLinearGradient(a, left, b - 5, end)
      l.addColorStop(0, '#fff1db')
      l.addColorStop(0.12, tone)
      l.addColorStop(0.86, tone)
      l.addColorStop(1, '#736454')
      c.fillStyle = l
      c.fill(shape)
      c.save()
      c.clip(shape)
      c.lineWidth = 1.5
      c.strokeStyle = '#fff4de69'
      c.stroke(shape)
      for (let j = 0; j < 7; j++) {
        const x = a + random() * (b - a),
          z = left + random() * (low - left)
        c.fillStyle = random() < 0.5 ? '#44312020' : '#fffce12e'
        c.beginPath()
        c.moveTo(x, z)
        c.lineTo(x + random() * 26, z - 8 + random() * 12)
        c.lineTo(x + random() * 13, z - 1 + random() * 10)
        c.fill()
      }
      c.restore()
      i += n
    }
    y += rows
  }
}

// This small atlas is shared by every cottage. The panes have sheer curtains
// behind the cobalt casements. The second half is the timber entry leaf.
export function joinery(c: Painter, random: Random, night: boolean) {
  const gradient = c.createLinearGradient(0, 0, 0, 256)
  const stops = night
    ? ['#927451', '#f6d799', '#d5aa76', '#79604c']
    : ['#3c5167', '#9caab3', '#728088', '#425055']
  stops.forEach((color, i) => gradient.addColorStop(i / 3, color))
  c.fillStyle = gradient
  c.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 256; i++) {
    const fold = Math.sin(i * 0.52 + Math.sin(i * 0.12)) + 0.35 * Math.sin(i * 1.25)
    c.fillStyle = fold > 0 ? '#fff5e3' : '#172337'
    c.globalAlpha = Math.abs(fold) * 0.21
    c.fillRect(i, 0, 1, 256)
  }
  c.globalAlpha = 1
  c.fillStyle = night ? '#70442544' : '#233b435c'
  c.beginPath()
  c.moveTo(0, 135)
  for (let i = 0; i <= 256; i += 4) c.lineTo(i, 143 + 9 * Math.sin(i * 0.04) + random() * 5)
  c.lineTo(256, 256)
  c.lineTo(0, 256)
  c.fill()
  c.fillStyle = '#111d3296'
  for (const x of [0, 127, 243]) c.fillRect(x, 0, 13, 256)
  c.fillRect(0, 0, 256, 18)
  c.fillStyle = night ? '#1a3885' : '#153878'
  for (const x of [0, 124, 247]) c.fillRect(x, 0, 9, 256)
  for (const y of [0, 247]) c.fillRect(0, y, 256, 9)
  c.fillStyle = '#d9d8c682'
  for (const x of [8, 132, 246]) c.fillRect(x, 8, 1, 239)
  for (let j = 0; j < 8; j++) {
    const x = 256 + j * 32
    c.fillStyle = ['#90502c', '#9d603c', '#874c30', '#995734'][j % 4]
    c.fillRect(x, 0, 32, 256)
    c.fillStyle = '#44261b'
    c.fillRect(x, 0, 1.3, 256)
    for (let n = 0; n < 20; n++) {
      const a = x + random() * 31
      c.strokeStyle = random() > 0.45 ? '#ffd1a822' : '#38140829'
      c.beginPath()
      c.moveTo(a, 0)
      c.bezierCurveTo(a - 4, 80, a + 4, 130, a, 256)
      c.stroke()
    }
  }
  c.lineWidth = 6
  c.strokeStyle = '#4c291c99'
  c.strokeRect(266, 5, 236, 244)

  // Recess under the head and behind each jamb. A sliver of reflected
  // sky sits on the room side of the casement, over the sheer curtain.
  for (const x of [0, 256]) {
    for (const vertical of [false, true]) {
      const g = c.createLinearGradient(x, 0, x + (vertical ? 0 : 256), vertical ? 256 : 0)
      g.addColorStop(0, '#091126be')
      g.addColorStop(vertical ? 0.22 : 0.13, '#09112600')
      g.addColorStop(0.85, '#09112600')
      g.addColorStop(1, '#0911268e')
      c.fillStyle = g
      c.fillRect(x, 0, 256, 256)
    }
  }
  if (!night) {
    const sky = c.createLinearGradient(0, 35, 0, 146)
    sky.addColorStop(0, '#b5d0eb00')
    sky.addColorStop(0.65, '#b5d0eb4a')
    sky.addColorStop(1, '#b5d0eb00')
    c.fillStyle = sky
    for (const x of [10, 134]) c.fillRect(x, 12, 113, 134)
  }
}

export function plungeWater(c: Painter, random: Random) {
  // Glazed blue mosaic and refracted light, baked just once for the seven pools.
  const image = c.createImageData(128, 256)
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 128; x++) {
      const i = 4 * (y * 128 + x)
      const a = (x * Math.PI) / 64,
        b = (y * Math.PI) / 128
      const ripple = Math.cos(8 * a - 13 * b) + 0.45 * Math.sin(14 * a + 19 * b)
      const wave =
        Math.sin(5 * a + 1.4 * Math.cos(11 * b) + ripple) +
        Math.sin(9 * b - Math.sin(7 * a) + ripple) +
        0.42 * Math.cos(6 * a + 14 * b)
      const glint = Math.pow(Math.max(0, 1 - Math.abs(wave) * 1.45), 3)
      const joints = x % 4 === 0 || y % 4 === 0 ? 11 : 0
      const v = glint * 65 + joints + random() * 16 + 6 * wave
      image.data.set([9 + v * 0.5, 110 + v, 174 + 0.83 * v, 255], i)
    }
  c.putImageData(image, 0, 0)
}
