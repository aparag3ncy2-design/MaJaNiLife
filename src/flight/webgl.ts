import { WebGLRenderer } from 'three'

// Imported only when the device needs the compatibility renderer.
export function createGL(options: ConstructorParameters<typeof WebGLRenderer>[0]) {
  return {
    renderer: new WebGLRenderer(options),
    backend: 'webgl' as const,
    gpuWater: undefined,
    gpuSky: undefined,
  }
}
