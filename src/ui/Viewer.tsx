import * as T from 'three'
import { useEffect, useRef, useState } from 'react'
import { isStarter, isBallast, specs, type Part } from '../game/catalog'
import { model } from '../engine/models'
import { disposeModel, envMap, group } from '../engine/solids'
import type { View } from '../engine/electrics'

// One shared studio context draws inventory, carry poses, and close-up inspection.
let studio: T.WebGLRenderer
const scene = new T.Scene(),
  camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 160)
function setup() {
  if (studio) return
  studio = new T.WebGLRenderer({ alpha: true, antialias: true })
  const key = new T.DirectionalLight('#fff6eb', 2.26),
    rim = new T.DirectionalLight('#dceeff', 2.02)
  key.position.set(2, 5, 5)
  rim.position.set(-3, 3, -1)
  scene.add(key, rim, new T.HemisphereLight('#f8ffff', '#cdd5e1', 1.26))
  scene.environment = envMap(studio).texture
  scene.environmentIntensity = 1.4
  camera.position.z = 80
}
type Props = {
  object: Part
  mode?: View
  zoom?: number
  className?: string
  small?: boolean
  carry?: boolean
  onZoom?: (n: number) => void
  onPick?: (part: Part) => void
}

// Encoding a WebP thumbnail synchronously stalls the whole interface for seconds on the first open.
// The generated still frame is kept as a picture element instead, ready for the next mount.
const stills = new Map<string, HTMLCanvasElement>()
function freeze(cv: HTMLCanvasElement) {
  const copy = document.createElement('canvas')
  copy.width = cv.width
  copy.height = cv.height
  copy.getContext('2d')!.drawImage(cv, 0, 0)
  return copy
}
function StillImage({ canvas, className, label }: { canvas: HTMLCanvasElement; className: string; label: string }) {
  const host = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const node = canvas.cloneNode() as HTMLCanvasElement
    node.width = canvas.width
    node.height = canvas.height
    node.getContext('2d')!.drawImage(canvas, 0, 0)
    node.className = className
    node.setAttribute('role', 'img')
    node.setAttribute('aria-label', label)
    host.current?.replaceChildren(node)
    return () => node.remove()
  }, [canvas, className, label])
  return <span ref={host} className="contents" />
}
export function Viewer({ object, mode = 'assembled', zoom = 1, className = '', small, carry, onZoom, onPick }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [inView, visible] = useState(!small)
  const state = useRef({ zoom, onPick, onZoom })
  state.current = { zoom, onPick, onZoom }
  const paint = useRef<() => void>(() => {})
  const cacheId = object.sku + object.parts.map((p) => p.sku).join('-') + Math.round(object.age * 20)

  const [still] = useState(() => (small ? stills.get(cacheId) : undefined))
  useEffect(() => {
    if (!small || !canvas.current) return
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        visible(true)
        io.disconnect()
      }
    })
    io.observe(canvas.current)
    return () => io.disconnect()
  }, [small])
  useEffect(() => {
    const cv = canvas.current
    if (!cv || !inView) return
    const s = specs[object.sku],
      ctx = cv.getContext('2d')!,
      rig = group()
    let size = 1,
      active = true,
      width = 1,
      height = 1,
      initialWidth = 1,
      initialHeight = 1
    let shape: T.Group | undefined
    let drag: { x: number; y: number; button: number; moved: boolean } | undefined
    const draw = () => {
      if (!active || !shape) return
      const rect = cv.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      width = Math.round(rect.width * Math.min(2, devicePixelRatio * (small ? 1.4 : 1.12)))
      height = Math.round(rect.height * Math.min(2, devicePixelRatio * (small ? 1.4 : 1.12)))
      const ratio = width / height
      if (cv.width !== width || cv.height !== height) {
        cv.width = width
        cv.height = height
      }
      size = (Math.max(initialWidth / ratio, initialHeight) * 0.59) / state.current.zoom
      camera.left = -size * ratio
      camera.right = size * ratio
      camera.bottom = -size
      camera.top = size
      camera.updateProjectionMatrix()
      if (studio.domElement.width !== width || studio.domElement.height !== height) studio.setSize(width, height, false)
      scene.add(rig)
      studio.render(scene, camera)
      rig.removeFromParent()
      ctx.clearRect(0, 0, width, height)
      ctx.drawImage(studio.domElement, 0, 0)
      if (small && !stills.has(cacheId)) stills.set(cacheId, freeze(cv))
    }
    const start = () => {
      if (!active) return
      setup()
      shape = model(object, mode, true)
      rig.add(shape)
      shape.position.sub(new T.Box3().setFromObject(shape).getCenter(new T.Vector3()))
      const long = isBallast(s) || s.kind === 'tube' || s.kind === 'fixture' || s.sku === 'reflect' || s.sku === 'cover'
      if (long)
        rig.rotation.set(
          mode === 'exploded' ? 0.99 : 0.45,
          carry ? -0.52 : 0.35,
          carry ? -0.5 : small ? 0.42 : 0.16,
          'ZXY',
        )
      else if (isStarter(s)) rig.rotation.set(-1.09, -0.24, small ? -0.2 : 0.12, 'ZXY')
      else rig.rotation.set(0.32, -0.44, small ? -0.096 : 0.01)
      const bounds = new T.Box3().setFromObject(rig, true),
        dims = bounds.getSize(new T.Vector3())
      if (small && long && dims.x > dims.y * 1.5) rig.scale.y = 1.21
      initialWidth = dims.x
      initialHeight = dims.y
      if (carry && long) initialHeight *= 0.84
      draw()
      paint.current = draw
    }
    const id = requestAnimationFrame(start)
    const resize = new ResizeObserver(() => draw())
    resize.observe(cv)
    const onDown = (e: PointerEvent) => {
      cv.setPointerCapture(e.pointerId)
      drag = { x: e.clientX, y: e.clientY, button: e.button, moved: false }
    }
    const move = (e: PointerEvent) => {
      if (!drag) return
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y
      if (!drag.moved && Math.hypot(dx, dy) < 3) return
      if (e.shiftKey || drag.button === 2) {
        rig.position.x += (dx * size * 2) / cv.clientHeight
        rig.position.y -= (dy * size * 2) / cv.clientHeight
      } else {
        rig.rotateOnWorldAxis(new T.Vector3(0, 1, 0), dx * 0.01)
        rig.rotateOnWorldAxis(new T.Vector3(1, 0, 0), dy * 0.01)
      }
      drag.x = e.clientX
      drag.y = e.clientY
      drag.moved = true
      draw()
    }
    const release = (e: PointerEvent) => {
      if (!drag?.moved && state.current.onPick) {
        const rc = new T.Raycaster(),
          rect = cv.getBoundingClientRect()
        camera.left = (-size * width) / height
        camera.right = -camera.left
        camera.top = size
        camera.bottom = -size
        camera.updateProjectionMatrix()
        rc.setFromCamera(
          new T.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((e.clientY - rect.top) / rect.height) * 2),
          camera,
        )
        let node: T.Object3D | null = rc.intersectObject(rig, true)[0]?.object
        while (node) {
          const p = object.parts.find((p) => p.id === node!.userData.piece)
          if (p) {
            state.current.onPick(p)
            break
          }
          node = node.parent
        }
      }
      drag = undefined
    }
    if (!small && !carry) {
      cv.onpointerdown = onDown
      cv.onpointermove = move
      cv.onpointerup = release
      cv.onpointercancel = () => {
        drag = undefined
      }
    }
    return () => {
      active = false
      resize.disconnect()
      cancelAnimationFrame(id)
      disposeModel(rig)
      cv.onpointerdown = cv.onpointermove = cv.onpointerup = null
    }
  }, [inView, object, mode, small, carry, cacheId])
  useEffect(() => {
    paint.current()
  }, [zoom])
  return still ? (
    <StillImage canvas={still} className={className} label={specs[object.sku].name} />
  ) : (
    <canvas
      ref={canvas}
      className={className}
      aria-label={`3D ${specs[object.sku].name}`}
      onWheel={(e) => onZoom?.(zoom * Math.exp(-e.deltaY * 0.002))}
      onContextMenu={(e) => e.preventDefault()}
    />
  )
}
