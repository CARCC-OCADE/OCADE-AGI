// 3D: real shapes in soft daylight, a slow camera, the words on a flat layer in front.
import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons'
import { during, ease, chance, write, note } from 'kit'
// The 3D picture is drawn beside the stage and copied onto it, so that words can be written over it.
const ctx = document.getElementById('stage').getContext('2d'), U = Math.min(W, H) / 100, tall = H > W * 0.9
const r = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: true, preserveDrawingBuffer: true })
r.setSize(W, H, false); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(tall ? 46 : 32, W / H, 0.1, 60)
scene.background = new THREE.Color('#dfe7ea')
scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture
scene.environmentIntensity = 0.35
scene.fog = new THREE.Fog('#dfe7ea', tall ? 17 : 13, 28) // the ground fades into the sky
const sun = new THREE.DirectionalLight('#fff1dd', 2.3)
sun.position.set(4, 7, 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 6
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6 })
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: '#dfe7ea', roughness: 1 }))
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true
scene.add(sun, floor)
// A small town: houses drop into place one after the other.
const houses = Array.from({ length: 25 }, (_, i) => {
  const high = 0.5 + chance(i) * 1.7, g = new THREE.Group(), wall = new THREE.Mesh(new THREE.BoxGeometry(0.74, high, 0.74), new THREE.MeshStandardMaterial({ color: ['#f4f1ea', '#e8c9a8', '#c8d5b9', '#f0b8a0'][i % 4], roughness: 0.8 }))
  wall.position.y = high / 2
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.42, 4), new THREE.MeshStandardMaterial({ color: '#c8553d', roughness: 0.7 }))
  roof.position.y = high + 0.21; roof.rotation.y = Math.PI / 4
  for (const m of [wall, roof]) m.castShadow = m.receiveShadow = true
  g.add(wall, roof); g.position.set((i % 5) - 2, 0, Math.floor(i / 5) - 2); scene.add(g)
  return g
})
window.DUR = 6
window.render = t => {
  houses.forEach((g, i) => { const p = during(t, 0.2 + chance(i + 50) * 1.6, 0.7, ease.bounce); g.position.y = (1 - p) * 6; g.visible = p > 0 })
  const a = 0.6 + t * 0.09
  const far = tall ? 13 : 10
  camera.position.set(Math.sin(a) * far, far * 0.62, Math.cos(a) * far)
  camera.lookAt(0, tall ? 1.8 : 1.3, 0)
  r.render(scene, camera)
  ctx.globalAlpha = 1
  ctx.drawImage(r.domElement, 0, 0, W, H)
  ctx.globalAlpha = during(t, 2.3, 0.8)
  write(ctx, 'Room for everyone', { x: 8 * U, y: 7 * U, w: W - 16 * U, h: 16 * U, size: 9 * U, weight: 700, color: '#22313a', align: 'center', middle: true })
}
window.SOUND = ac => { for (let i = 0; i < 25; i++) note(ac, ac.destination, { hz: 180 + chance(i) * 260, at: 0.45 + chance(i + 50) * 1.6, long: 0.18, loud: 0.12, wave: 'triangle' }); note(ac, ac.destination, { hz: 392, at: 2.4, long: 3, loud: 0.15 }) }
