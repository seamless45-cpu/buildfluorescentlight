import { useEffect, useRef, useState } from 'react'
import {
  Check,
  CircleHelp,
  Download,
  FolderOpen,
  Keyboard,
  MapPin,
  Plus,
  Save,
  Maximize2,
  Smartphone,
  Settings2,
  Trash2,
  Undo2,
  Upload,
  Warehouse,
} from 'lucide-react'
import { Session, defaults } from '../game/session'
import { isRoute, specs, uid, type Part } from '../game/catalog'
import { createWorld, templates, type World } from '../game/world'
import { Check as Toggle, Panel, Range } from './Panel'
import {
  canFullscreen,
  enterFullscreen,
  exitFullscreen,
  inFullscreen,
  standalone,
  type BeforeInstallPromptEvent,
} from '../engine/app'

type InstallPrompt = BeforeInstallPromptEvent
export function Settings({ game: g }: { game: Session }) {
  const cfg = g.settings,
    update = (next: Partial<typeof cfg>) => {
      Object.assign(cfg, next)
      g.queueSave()
      g.notify()
    }
  return (
    <Panel game={g} title="Settings" icon={Settings2} className="small-panel">
      <div className="settings-content scroll">
        <h4>First person</h4>
        <Range
          name="Look sensitivity"
          min={0.25}
          max={2.5}
          step={0.05}
          value={cfg.sensitivity}
          onInput={(sensitivity) => update({ sensitivity })}
        />
        <Range
          name="Field of view"
          min={48}
          max={90}
          step={1}
          value={cfg.fov}
          label={cfg.fov + ' deg'}
          onInput={(fov) => update({ fov })}
        />
        <Toggle name="Show joystick" value={cfg.joystick} onChange={(joystick) => update({ joystick })} />
        <Toggle name="Walking motion" value={cfg.motion} onChange={(motion) => update({ motion })} />
        <Toggle
          name="Interaction sounds"
          value={cfg.sound}
          onChange={(sound) => {
            update({ sound })
            if (!sound) g.bank.silence()
            else g.listen()
          }}
        />
        <h4>Rendering</h4>
        <Toggle name="Dynamic sun shadows" value={cfg.shadows} onChange={(shadows) => update({ shadows })} />
        <Toggle name="Reduce flashing" value={cfg.flash} onChange={(flash) => update({ flash })} />
        <Toggle name="Bloom around lights" value={cfg.bloom} onChange={(bloom) => update({ bloom })} />
        <Range
          name="Render scale"
          min={0.45}
          max={1.15}
          step={0.05}
          value={cfg.quality}
          onInput={(quality) => update({ quality })}
        />
        <div className="flex items-center justify-between">
          <span>Component aging</span>
          <select aria-label="Aging speed" value={cfg.speed} onChange={(e) => update({ speed: +e.target.value })}>
            <option value={0}>Paused</option>
            <option value={1}>Real time</option>
            <option value={3600}>1 hour / second</option>
            <option value={360000}>100 hours / second</option>
          </select>
        </div>
        <h4>App</h4>
        <AppSection game={g} update={update} />
        <h4>World actions</h4>
        <div className="button-wrap">
          <button className="btn" onClick={() => g.resetPlayer()}>
            <MapPin />
            Return to entrance
          </button>
          <button className="btn" disabled={!g.history.length} onClick={() => g.undo()}>
            <Undo2 />
            Undo last action
          </button>
          <button className="btn" onClick={() => g.show('worlds')}>
            <Warehouse />
            Worlds
          </button>
          <button className="btn" onClick={() => g.show('help')}>
            <Keyboard />
            Controls
          </button>
        </div>
      </div>
      <footer className="panel-foot">
        <button className="btn quiet" onClick={() => update(defaults)}>
          Restore defaults
        </button>
        <div className="grow" />
        <button className="btn affirm" onClick={() => g.show(null)}>
          Resume
        </button>
      </footer>
    </Panel>
  )
}

/**
 * Install and fullscreen.
 *
 * Both are offered only when the browser can actually honour them: a button that does nothing is
 * worse than no button. The install button is driven by `beforeinstallprompt`, which the browser
 * fires once it has decided the app is installable (manifest, icons, service worker); iOS never
 * fires it, so there the same row explains how to add to the home screen instead.
 */
function AppSection({ game: g, update }: { game: Session; update: (next: Partial<Session['settings']>) => void }) {
  const [installable, setInstallable] = useState<InstallPrompt | null>(null)
  const [installed, setInstalled] = useState(standalone())
  const [full, setFull] = useState(inFullscreen())
  useEffect(() => {
    const onPrompt = (e: Event) => {
      // Chrome shows its own mini-infobar unless the event is held back, which puts an install
      // banner over the workshop while the player is wiring a circuit.
      e.preventDefault()
      setInstallable(e as InstallPrompt)
    }
    const onChange = () => {
      const now = inFullscreen()
      setFull(now)
      setInstalled(standalone())
      // Esc and the browser's own exit button bypass our button, so the saved preference is
      // corrected here. Without this the next launch would try to go fullscreen again.
      if (!now && g.settings.fullscreen) {
        g.settings.fullscreen = false
        g.queueSave()
      }
    }
    addEventListener('beforeinstallprompt', onPrompt)
    addEventListener('appinstalled', onChange)
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('webkitfullscreenchange', onChange)
    return () => {
      removeEventListener('beforeinstallprompt', onPrompt)
      removeEventListener('appinstalled', onChange)
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('webkitfullscreenchange', onChange)
    }
  }, [g])
  const toggle = async () => {
    const next = !full
    if (next) await enterFullscreen()
    else await exitFullscreen()
    // A refusal (no gesture, no permission) leaves the switch where the browser actually is.
    setFull(inFullscreen())
    update({ fullscreen: next && inFullscreen() })
  }
  return (
    <>
      <button className="btn" onClick={() => void toggle()} aria-pressed={full}>
        <Maximize2 />
        {full ? 'Leave fullscreen' : 'Go fullscreen'}
      </button>
      {!canFullscreen() && !installed && (
        <p className="settings-note">
          This browser cannot go fullscreen in a tab. Add Lumen to your home screen and it opens with no browser
          chrome at all.
        </p>
      )}
      {!installed ? (
        <button
          className="btn"
          disabled={!installable}
          onClick={async () => {
            if (!installable) return
            await installable.prompt()
            const choice = await installable.userChoice.catch(() => null)
            if (choice?.outcome === 'accepted') setInstalled(true)
            setInstallable(null)
          }}
        >
          <Smartphone />
          {installable ? 'Install Lumen' : 'Not installable in this browser'}
        </button>
      ) : (
        <p className="settings-note">
          Running as an installed app. {g.settings.fullscreen ? 'Fullscreen is on.' : 'Fullscreen is available above.'}
        </p>
      )}
      <p className="settings-note">
        Installed, Lumen keeps its files on this device, so it opens and plays with no network.
      </p>
    </>
  )
}

function exportWorld(g: Session) {
  g.save()
  const url = URL.createObjectURL(new Blob([JSON.stringify(g.w)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = g.w.name + '.lumen.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 500)
}
const numeric = (a: number[], n: number) =>
  Array.isArray(a) && a.length === n && a.every((v) => Number.isFinite(v) && Math.abs(v) < 1000)
function validPart(e: Part) {
  return (
    e &&
    Object.prototype.hasOwnProperty.call(specs, e.sku) &&
    typeof e.id === 'string' &&
    numeric(e.p, 3) &&
    numeric(e.q, 4) &&
    Array.isArray(e.channels) &&
    e.channels.length <= 5 &&
    Array.isArray(e.parts) &&
    (!e.size || numeric(e.size, 3)) &&
    (!e.name || typeof e.name === 'string') &&
    (!e.finish || typeof e.finish === 'string')
  )
}
async function importWorld(g: Session, file: File) {
  try {
    if (file.size > 4e6) throw Error()
    const w: World = JSON.parse(await file.text())
    if (
      !Object.prototype.hasOwnProperty.call(templates, w.template) ||
      !w.name ||
      typeof w.name !== 'string' ||
      !numeric([w.player.x, w.player.y, w.player.z, w.player.yaw, w.player.pitch], 5)
    )
      throw Error()
    if (
      ![...w.objects, ...w.stash, ...(w.held ? [w.held] : [])].every((e) => validPart(e) && e.parts.every(validPart)) ||
      !w.links.every((l) => isRoute(specs[l.sku]) && l.points.every((p) => numeric(p, 3)))
    )
      throw Error()
    w.id = uid()
    g.loadWorld(w)
  } catch {
    g.say('Select a valid Lumen world file up to 4 MB.')
  }
}
export function Worlds({ game: g }: { game: Session }) {
  const [name, rename] = useState(g.w.name),
    [newName, changeName] = useState(''),
    [template, select] = useState('shop'),
    [removing, remove] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const fallback =
    templates[template][0] + ' ' + String(g.saves.filter((w) => w.template === template).length + 1).padStart(2, '0')
  return (
    <Panel title="Worlds" game={g} icon={Warehouse} className="small-panel">
      <div className="settings-content scroll">
        <h4>Current world</h4>
        <div className="field-row">
          <input aria-label="World name" maxLength={34} value={name} onChange={(e) => rename(e.target.value)} />
          <button
            className="btn"
            onClick={() => {
              g.w.name = name.trim() || g.w.name
              g.save(true)
            }}
          >
            <Save />
            Save
          </button>
        </div>
        <p className="caption">Autosaved in this browser. Export a copy to keep it outside this device.</p>
        <div className="button-wrap">
          <button className="btn compact" onClick={() => exportWorld(g)}>
            <Download /> Export
          </button>
          <button className="btn compact" onClick={() => file.current?.click()}>
            <Upload /> Import
          </button>
          <input
            hidden
            type="file"
            ref={file}
            accept=".json"
            onChange={(ev) => {
              const f = ev.target.files?.[0]
              if (f) void importWorld(g, f)
              ev.target.value = ''
            }}
          />
        </div>
        <h4>New world</h4>
        <select value={template} aria-label="Environment" onChange={(e) => select(e.target.value)}>
          {Object.entries(templates).map(([id, [name, w, d]]) => (
            <option key={id} value={id}>
              {name} ({w} x {d} m)
            </option>
          ))}
        </select>
        <div className="field-row">
          <input
            aria-label="Name of new world"
            maxLength={34}
            value={newName}
            placeholder={fallback}
            onChange={(e) => changeName(e.target.value)}
          />
          <button className="btn affirm" onClick={() => g.loadWorld(createWorld(template, newName.trim() || fallback))}>
            <Plus />
            Create
          </button>
        </div>
        <h4>Saved worlds</h4>
        <div className="world-list">
          {[{ ...g.w }, ...g.saves.filter((s) => s.id !== g.w.id)].map((save) => (
            <div key={save.id} className="saved-row">
              <Warehouse />
              <span>
                {save.name}
                <small>
                  {templates[save.template][0]} / {new Date(save.updated).toLocaleDateString()}
                </small>
              </span>
              {save.id === g.w.id ? (
                <Check className="ok" />
              ) : (
                <>
                  <button className="btn compact" onClick={() => g.openSave(save.id)}>
                    <FolderOpen />
                    Load
                  </button>
                  <button
                    className="btn compact quiet destructive"
                    aria-label="Delete world"
                    onClick={() => (removing === save.id ? g.removeSave(save.id) : remove(save.id))}
                  >
                    <Trash2 />
                    {removing === save.id && 'Confirm'}
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </Panel>
  )
}

const controls = [
  ['Move', 'W A S D', 'or drag the joystick'],
  ['Look around', 'Drag', 'left or right mouse, or swipe'],
  ['Toggle mouse look', 'L', 'Esc releases the cursor'],
  ['Run / crouch', 'Shift / C', 'hold while moving'],
  ['Jump / zoom', 'Space / Z', 'scroll also zooms'],
  ['Inventory / quick slots', 'Tab / 1-8', 'choose a part to carry'],
  ['Position / install / use', 'Click / E', 'E aims at the crosshair'],
  ['Rotate', 'R', '15 degree increments'],
  ['Three-axis rotation', 'X Y Z', 'hold Shift to reverse'],
  ['Move / depth', 'Arrows', 'scroll for depth'],
  ['Free placement / snap', 'V / T', 'in positioning mode'],
  ['Fine adjustments', 'B', '1 mm and 2.5 degrees'],
  ['Inspect / open housing', 'F / O', 'right-click a visible part'],
  ['Pick up / stow', 'G / Q', 'G targets installed objects'],
  ['Operate switch or dimmer', 'Click', 'scroll at dimmer to adjust'],
  ['Finish cable', 'Enter', 'or click the second device'],
  ['Cancel', 'Esc', 'close panels or cancel placement'],
  ['Undo', 'Ctrl + Z', 'includes the last cable anchor'],
  ['Circuits / day or night', 'P / N', 'test, diagnose or change the light'],
  ['Save', 'Ctrl + S', 'autosave also runs in this browser'],
]
export function Help({ game: g }: { game: Session }) {
  const [page, change] = useState('Build guide')
  return (
    <Panel
      title="Field guide"
      game={g}
      icon={CircleHelp}
      className="small-panel help-panel"
      actions={
        <div className="tabs">
          {['Build guide', 'Controls', 'This device'].map((name) => (
            <button key={name} className={page === name ? 'chosen' : ''} onClick={() => change(name)}>
              {name}
            </button>
          ))}
        </div>
      }
    >
      <div className="scroll help-content">
        {page === 'Controls' ? (
          controls.map(([label, key, tip]) => (
            <div key={label} className="saved-row">
              <span>
                {label}
                <small>{tip}</small>
              </span>
              <kbd>{key}</kbd>
            </div>
          ))
        ) : page === 'This device' ? (
          <>
            <h3>Install and go fullscreen</h3>
            <p>
              Lumen is a web app, and it can be installed like one. Installed, it gets its own icon, opens without
              browser chrome, and keeps its files on the device, so it starts with no network at all.
            </p>
            <h4>Install</h4>
            <p>
              On a computer, use the install button in the address bar, or Settings &gt; App. On Android the same
              button appears in the menu. On an iPhone or iPad, Share &gt; Add to Home Screen: Safari does not offer an
              install button, so that is the only way, and the installed app is also the only way to fill the screen
              there.
            </p>
            <h4>Fullscreen</h4>
            <p>
              Settings &gt; App has a fullscreen button. Press it once and it stays that way for later visits — the
              browser asks for one click before it will fill the display. Escape leaves fullscreen, and Lumen
              remembers that too.
            </p>
            <h4>Offline</h4>
            <p>
              The page, the sounds and the surface maps are cached the first time they load. After that the app opens
              on a plane or a dead hotspot. Your saved worlds live in this browser's storage, not on a server, so
              export anything you would hate to lose: Settings &gt; World actions.
            </p>
            <h4>Updates</h4>
            <p>
              A new build is downloaded in the background but never swaps itself in mid-circuit. When one is ready,
              a Reload offer appears in the corner. Take it when you are at a good stopping point.
            </p>
            <p className="notice">
              {standalone() ? 'You are running the installed app now.' : 'You are in a browser tab.'}
            </p>
          </>
        ) : (
          <>
            <h3>Build your first light</h3>
            <p>
              Walk with WASD or the joystick. Drag to look around. Select a part from the belt or open the backpack with
              Tab. Click a surface directly, or aim with the crosshair and press E.
            </p>
            <h4>01 / Mount an empty fixture</h4>
            <p>
              Pick up the twin batten in slot 2. Click a surface to preview, use R to rotate and click again to mount.
              Use V to work in free space. Stow held items with Q.
            </p>
            <h4>02 / Fit the internal parts</h4>
            <p>
              For each lamp, pick up a magnetic choke (3), inspect it with F, return and click the installed batten. Do
              the same with a glow starter (4) and a matching T8 tube (1). Repeat for the other lamp.
            </p>
            <p>
              For dimming, instead fit one twin dimmable electronic ballast and two matching tubes. No starters are
              used. Find other ratings with the profile and length menus.
            </p>
            <h4>03 / Route virtual connections</h4>
            <p>
              Place a power source from Inventory and a switch (5). With cable (7), select a source, click surfaces to
              add anchors, then select the switch. Use another cable between the switch and the fixture, adding a dimmer
              (6) for compatible gear. Branch using a junction (8) or a switch group.
            </p>
            <p>
              Click a mounted clip to secure the cable. Click a conduit while routing a cable to follow its path. Use
              Circuits &gt; Routes to move anchors or reroute a connection.
            </p>
            <h4>04 / Test and expand</h4>
            <p>
              Every gear type starts differently. A glow starter flickers its bottle, heats the tube ends orange and may
              need several strikes. Electronic starters and programmed-start ballasts preheat once and strike cleanly.
              Instant-start gear lights at once. All tubes start dim and slightly pink, then brighten as they warm. Worn
              tubes blink until a safety starter or electronic ballast shuts them down.
            </p>
            <p>
              Click switches to operate them. Inspect a fixture with empty hands to open it or remove any individual
              part. Circuits shows faults and lets you test or edit connections. Use Settings to reduce flashing or
              change the aging speed.
            </p>
            <p className="notice">
              All links and ratings are game simulations, not instructions for real electrical work.
            </p>
          </>
        )}
      </div>
    </Panel>
  )
}
