import * as THREE from 'three'
import { createFacadeTexture, createMuralAtlas, createRoadSignAtlas, createSignAtlas } from './textures'

export interface GameMaterials {
  vertex: THREE.MeshLambertMaterial
  facade: THREE.MeshLambertMaterial
  signs: THREE.MeshLambertMaterial
  /** Folk-art murals painted on the flyover pillars and ramp walls. */
  murals: THREE.MeshLambertMaterial
  /** Green overhead direction boards and the flyover entry signs. */
  roadSigns: THREE.MeshLambertMaterial
  wire: THREE.LineBasicMaterial
  ground: THREE.MeshLambertMaterial
  /** Street lamp heads: unlit, so they glow once night falls. */
  lamp: THREE.MeshBasicMaterial
  dispose: () => void
}

export function createMaterials(font: string): GameMaterials {
  const facadeTexture = createFacadeTexture()
  const windows = createFacadeTexture(true)
  const signTexture = createSignAtlas(font)
  const muralTexture = createMuralAtlas(font)
  const roadSignTexture = createRoadSignAtlas(font)

  const vertex = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
  const facade = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
    map: facadeTexture,
    emissive: '#ffffff',
    emissiveMap: windows,
    emissiveIntensity: 0,
  })
  const signs = new THREE.MeshLambertMaterial({
    map: signTexture,
    emissive: '#ffffff',
    emissiveMap: signTexture,
    emissiveIntensity: 0,
  })
  const murals = new THREE.MeshLambertMaterial({ map: muralTexture })
  const roadSigns = new THREE.MeshLambertMaterial({
    map: roadSignTexture,
    emissive: '#ffffff',
    emissiveMap: roadSignTexture,
    emissiveIntensity: 0.15,
  })
  const wire = new THREE.LineBasicMaterial({ color: '#141414' })
  const ground = new THREE.MeshLambertMaterial({ color: '#9c8f7a' })
  const lamp = new THREE.MeshBasicMaterial({ color: '#e9e4cf' })

  return {
    vertex,
    facade,
    signs,
    murals,
    roadSigns,
    wire,
    ground,
    lamp,
    dispose() {
      facadeTexture.dispose()
      windows.dispose()
      signTexture.dispose()
      muralTexture.dispose()
      roadSignTexture.dispose()
      vertex.dispose()
      facade.dispose()
      signs.dispose()
      murals.dispose()
      roadSigns.dispose()
      wire.dispose()
      ground.dispose()
      lamp.dispose()
    },
  }
}
