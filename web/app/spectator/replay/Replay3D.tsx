'use client';
// The 3D view of the /spectator/replay board: the zone's walls raised from the EQEmu collision mesh, its floors
// under them, the raiders as spheres and the mobs the raid had targeted as red diamonds. Loaded with next/dynamic
// (ssr: false) so nobody on the 2D view downloads three.js. A split screen mounts one of these per pane.
//
// What this file does NOT own: the playhead, the night, the zone pick, the picks and the 15-minute data windows.
// Those stay in ReplayBoard's one playback loop, which hands this view each painted frame through
// `bridgeRef.feed` (the zone, the raiders already interpolated and in the SERVER frame, who is highlighted and
// followed, and the targets and spawn points to mark). So 2D and 3D can never disagree about who is where, or when.
//
// Frame: lib/zoneMesh.ts serverToThree. Top-down it is the 2D board's picture (X = screen x, Z = screen y, Y up
// is EQ's z). The camera starts south of the raid looking north, so the first picture is "north up" like the 2D.
//
// The camera (lib/replayCamera.ts) stays INSIDE the zone: it orbits the centre of the nearest 80% of the raiders,
// a modest height above them, clamped to the mesh's extent and pulled in along the line to the target to just
// short of any wall (a third-person game camera). It holds still until the picture is clearly wrong (the same
// hysteresis as the 2D board), then glides to a new spot; a scrub, a zone change or Fit raid snaps. The wall test
// is a grid lookup over the mesh's triangles, not a three.js raycast over all of them. Any orbit, pan or zoom by
// the viewer takes the camera over until they press Fit raid; Fit zone is the one deliberate view from outside.
//
// Drawing rules: render on demand (a feed, a camera move, a resize, a follow still gliding), never a free-running
// loop, so a paused replay costs nothing. Walls are one BufferGeometry, flat-shaded and tinted by height,
// see-through and not written to the depth buffer. The floors are a second, OPAQUE one: no textures, just vertex
// colours baked once per mesh load by lib/zoneFloor.ts (height ramp x slope x a north-west light, unlit material,
// roofs left out), fetched as 'floors=only', which the Floors toggle hides without a refetch. Raiders and marks
// draw last with the depth test OFF, so one standing under a roof, on a lower storey or behind a wall is still seen.
// Sphere size follows camera distance so a dot stays about as big on screen as the 2D board's, wherever the camera is.
// The raid's path arrives in the feed as `route` and is drawn by RouteLayer3D.ts, which this file
// only asks to update before each render and to place its kill badges after; absent, nothing of it exists on screen.
//
// Figures: given a `figures` source (Mimic's local replay only; the website never passes one, DECISIONS §220), each
// raider whose race is known and whose model this PC has built is drawn as that EverQuest model by Figures3D.ts, turned
// by their heading, and their dot is squashed into a class-coloured disc at the feet. Everyone else stays a sphere.
//
// Following a raider moves the orbit TARGET and the camera by the same step, so the angle and the zoom the viewer
// chose are kept. Only the offset between the camera's target and the raider decays (the glide to a newly picked
// raider); the raider's own movement carries the camera with it, so playback has no lag. See lib/replayFollow.ts.
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import {
  AmbientLight, BufferAttribute, BufferGeometry, CircleGeometry, Color, DirectionalLight, DoubleSide, Group, InstancedMesh, Matrix4, Mesh,
  Line, LineBasicMaterial, MeshBasicMaterial, MeshLambertMaterial, OctahedronGeometry, PerspectiveCamera, Quaternion,
  RingGeometry, Scene, SphereGeometry, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { glbToThreeMatrix } from '@/lib/zoneModel';
import { GUIDE_ALPHA, healLabel, labelledArcs, landPulse, type Arc } from '@/lib/replayHeals';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { classAbbr, classColor } from '@/lib/spectator';
import { heightHue, positionsToThree, serverToThree, unpackMesh, type UnpackedMesh } from '@/lib/zoneMesh';
import { floorVertexColors, shadeFloors } from '@/lib/zoneFloor';
import { decodeWater, REGION_LAVA, REGION_SLIME, type WaterBounds, type WaterGeometry } from '@/lib/waterMap';
import { FOLLOW_SETTLED, FOLLOW_TAU_MS } from '@/lib/replayFollow';
import { exceedsHysteresis } from '@/lib/replayFraming';
import {
  boundsFromServer, buildTriGrid, constrainCamera, desiredRig, easeRig, raidFocus,
  type Bounds3, type TriGrid, type V3,
} from '@/lib/replayCamera';
import type { RouteFeed } from '@/lib/replayPath';
import { RouteLayer3D } from './RouteLayer3D';
import type { FigureLayer, FigureSource } from './Figures3D';

export type Placed3D = { name: string; cls: string | null; hp: number | null; x: number; y: number; z: number; h?: number | null };   // server frame; h: heading 0-512
export type PlacedTarget3D = { name: string; n: number; x: number; y: number; z: number; boss?: boolean };
export type PlacedSpawn3D = { name: string; x: number; y: number; z: number };
export type Feed3D = {
  hl: ReadonlySet<string>;              // lower-case names of the highlighted raiders
  follow: string | null;
  targets: PlacedTarget3D[];
  spawns: PlacedSpawn3D[];
  snap: boolean;                        // the playhead jumped (a scrub or a new session): frame the raid at once
  route?: RouteFeed | null;             // the raid's path; null or absent (the Path toggle off): nothing drawn
  me?: ReadonlySet<string>;             // lower-case names of the member's own characters: an always-on ring
  ma?: string | null;                   // lower-case name of the declared main assist: an "MA" tag
  arcs?: Arc[];                         // heal casts under way in this zone: a green arch, healer to target
};
export type Bridge3D = {
  feed: (zone: string | null, raiders: Placed3D[], extra: Feed3D) => void;
  zoom: (factor: number) => void;
  fitRaid: () => void;
  fitZone: () => void;
  /** A deliberate view of a server-frame box (the path's "Fit path"): the viewer has the camera until Fit raid. */
  fitBox: (box: { minX: number; maxX: number; minY: number; maxY: number; z: number }) => void;
};
type Props = {
  zone: string | null;
  floors: boolean;
  /** Where the packed walls come from; the members' route when omitted (the public share page passes its own). */
  meshUrl?: (zone: string, floors: '' | '1' | 'only') => string;
  /** Where the textured zone comes from (Mimic's local replay only; absent on the website, which never has client art). */
  texturedUrl?: (zone: string, probe: boolean) => string;
  bridgeRef: MutableRefObject<Bridge3D | null>;
  onReady: () => void;                      // the bridge is live: ask for a frame
  onFail: () => void;                       // no WebGL: the board goes back to 2D
  onPick: (name: string) => void;           // a tap on a raider
  onPanAway: () => void;                    // the viewer panned: they have taken the camera back from a follow
  onKeyDown: (e: React.KeyboardEvent) => void;
  label: string;
  /** Raiders as their race and gender model (Mimic's local replay only, see Figures3D.ts). Absent: spheres, as on the website. */
  figures?: FigureSource | null;
};

const BG = 0x0d1117;
const FOV = 50;
const TILT = 0.75;                // radians off straight-down for a fresh fit
const MAX_RAIDERS = 160;
const MAX_MARKS = 48;
const MAX_TAGS = 40;
const LIFT = 4;                   // a raider's z is at the feet; the dot is centred a little above the floor
const DOT_PX = 0.011;             // sphere radius as a fraction of camera distance (~6 px on a 500 px canvas)
const MIN_DOT = 2.5;
const REACH = { mouse: 12, touch: 22 };
const PALETTE = 64;
const FOLLOW_SPAN = 700;          // how much ground a fresh fit on a followed raider shows
const TARGET_RED = 0xef4444;
const HEAL_GREEN = 0x56d364;      // a heal being cast (--wp-green, the 2D board's green)
const ME_RING = 0xd29922;         // the member's own character
const MAX_ARCS3 = 32;             // arches drawn at once
const ARC_PTS = 18;               // points along one arch
const ARC_LIFT = 0.3;             // how high an arch peaks, as a share of its length
const BOSS_SCALE = 3.2;           // a killed boss (or its spawn point) is a big red sphere, × a raider dot
const EDGE_NDC = 0.94;            // a raider past this (of the -1..1 screen) counts as outside the picture
const FIG_MIN_H = 0.075;          // a figure is never shorter than this share of the camera distance (~35 px on 500)
const DISC_R = 0.75;              // a figure's class disc: radius as a share of half its drawn height
const MIN_ORBIT = 25;
const MAX_ORBIT = 8000;           // until a mesh says how big the zone is
const WATER_BLUE = 0x58a6ff;      // --wp-blue: water, v-water and ice
const LAVA_ORANGE = 0xffa657;     // --wp-orange: lava
const SLIME_GREEN = 0x56d364;     // --wp-green: slime
const WATER_OPACITY = 0.3;

type Status = 'idle' | 'loading' | 'ready' | 'none' | 'error';
type Kind = 'pick' | 'hover' | 'target' | 'spawn' | 'ma' | 'heal';
type Ctx = {
  renderer: WebGLRenderer; scene: Scene; camera: PerspectiveCamera; controls: OrbitControls;
  inst: InstancedMesh; halo: InstancedMesh; tgt: InstancedMesh; bossDot: InstancedMesh; spawn: InstancedMesh;
  wall: Mesh | null; floor: Mesh | null; tags: HTMLDivElement[];
  water: Mesh | null; srv: WaterBounds | null;     // the liquid surfaces, and the wall mesh's SERVER-frame box they are cut to
  raiders: Placed3D[]; targets: PlacedTarget3D[]; spawns: PlacedSpawn3D[]; hl: ReadonlySet<string>;
  me: ReadonlySet<string>; ma: string | null; arcs: Arc[]; ring: InstancedMesh; arcLines: Line[];
  healDots: InstancedMesh; pulses: InstancedMesh;     // the dot riding each arch, and the ring where one lands
  route: RouteFeed | null; routes: RouteLayer3D;
  followName: string | null; kick: boolean; off: Vector3; lastDraw: number;
  feedZone: string | null; fitted: 'none' | 'mesh' | 'raid'; moved: boolean; hover: string | null;
  box: { cx: number; cy: number; cz: number; span: number } | null;     // the wall mesh, three frame
  bounds: Bounds3 | null; wallGrid: TriGrid | null; floorGrid: TriGrid | null;   // what keeps the camera inside
  snap: boolean;                                                       // frame the raid at once on the next draw
  goal: { target: V3; pos: V3 } | null;                                // the glide under way, if any
  w: number; h: number; raf: number; dead: boolean;
  figs: FigureLayer | null;                                            // loaded only when a figure source is given
  request: () => void; fitTo: (cx: number, cz: number, y: number, span: number) => void;
};

const tmpV = new Vector3();
const tmpM = new Matrix4();
const tmpQ = new Quaternion();
const tmpS = new Vector3();
const tmpC = new Color();
const bgColor = new Color(BG);
const WHITE = new Color(1, 1, 1);
const colorCache = new Map<string, Color>();
const colorOf = (cls: string | null) => {
  const k = classColor(cls);
  let c = colorCache.get(k);
  if (!c) colorCache.set(k, c = new Color(k));
  return c;
};

const TAG_BASE = 'position:absolute;display:none;pointer-events:none;white-space:nowrap;padding:2px 6px;border-radius:3px;'
  + 'font:12px "Cascadia Code",Consolas,ui-monospace,monospace;';
const TAG_LOOK: Record<Kind, string> = {
  pick: 'color:#f0f6fc;background:#161b22;border:1px solid #f0f6fc',
  hover: 'color:#c9d1d9;background:#161b22;border:1px solid #30363d',
  target: 'color:#fecaca;background:#2a1215;border:1px solid #ef4444',
  spawn: 'color:#fecaca;background:#161b22;border:1px dashed #ef4444;opacity:0.9',
  ma: 'color:rgb(var(--wp-bg));background:rgb(var(--wp-gold));border:1px solid rgb(var(--wp-gold));font-weight:700',
  heal: 'color:rgb(var(--wp-green));background:rgb(var(--wp-bg));border:1px solid rgb(var(--wp-green));padding:0 4px',
};

/** A point on an arch in the server frame at fraction `u`, peaking above the chord (the lines use the same shape). */
function archAt(a: Arc, u: number) {
  const lift = Math.hypot(a.to.x - a.from.x, a.to.y - a.from.y, a.to.z - a.from.z) * ARC_LIFT;
  return {
    x: a.from.x + (a.to.x - a.from.x) * u,
    y: a.from.y + (a.to.y - a.from.y) * u,
    z: a.from.z + (a.to.z - a.from.z) * u + 4 * lift * u * (1 - u),
  };
}

/** The walls of an unpacked mesh as a flat-shaded, height-tinted, see-through mesh. */
export function buildMesh(u: UnpackedMesh): Mesh {
  const pos = positionsToThree(u.pos);
  const lo = u.min[2], span = Math.max(1, u.max[2] - u.min[2]);
  const ramp = Array.from({ length: PALETTE }, (_, i) =>
    new Color().setHSL(heightHue(i / (PALETTE - 1)) / 360, 0.42, 0.6));
  const col = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const k = ramp[Math.min(PALETTE - 1, Math.max(0, Math.round(((pos[i + 1] - lo) / span) * (PALETTE - 1))))];
    col[i] = k.r; col[i + 1] = k.g; col[i + 2] = k.b;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('color', new BufferAttribute(col, 3));
  geo.computeVertexNormals();   // not indexed, so every triangle has its own: flat shading
  const mat = new MeshLambertMaterial({
    vertexColors: true, flatShading: true, transparent: true, opacity: 0.5, side: DoubleSide, depthWrite: false,
  });
  const m = new Mesh(geo, mat);
  m.renderOrder = 1;
  m.frustumCulled = false;
  return m;
}

/**
 * The floors of an unpacked `floors=only` mesh as an opaque, unlit surface whose vertex colours were baked once
 * (lib/zoneFloor.ts): height ramp x slope x a north-west light. Roofs are left out (a cave roof would hide the
 * cave from above); the camera still treats them as solid through `grid`, which is built from every triangle.
 */
export function buildFloorMesh(u: UnpackedMesh): { mesh: Mesh | null; grid: TriGrid | null } {
  const all = positionsToThree(u.pos);
  const grid = buildTriGrid(all);
  const fs = shadeFloors(u.pos);
  if (!fs.n) return { mesh: null, grid };
  const pos = new Float32Array(fs.n * 9);
  for (let i = 0; i < fs.n; i++) pos.set(all.subarray(9 * fs.tri[i], 9 * fs.tri[i] + 9), 9 * i);
  const srgb = floorVertexColors(fs);
  const col = new Float32Array(srgb.length);
  for (let i = 0; i < srgb.length; i += 3) {
    tmpC.setRGB(srgb[i], srgb[i + 1], srgb[i + 2], SRGBColorSpace);   // the renderer expects the working (linear) space
    col[i] = tmpC.r; col[i + 1] = tmpC.g; col[i + 2] = tmpC.b;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('color', new BufferAttribute(col, 3));
  const mat = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide });   // opaque, writes depth, no lights
  const m = new Mesh(geo, mat);
  m.renderOrder = 0;
  m.frustumCulled = false;
  return { mesh: m, grid };
}

/** The liquid surfaces of a decoded water map: translucent, unlit, double-sided, not written to depth (so raiders and floors show through). */
export function buildWaterMesh(g: WaterGeometry): Mesh {
  const pos = positionsToThree(g.pos.subarray(0, g.tris * 9));
  const col = new Float32Array(pos.length);
  const tint = new Color();
  for (let t = 0; t < g.tris; t++) {
    const k = g.kind[t];
    tint.set(k === REGION_LAVA ? LAVA_ORANGE : k === REGION_SLIME ? SLIME_GREEN : WATER_BLUE);
    for (let v = 0; v < 3; v++) { const o = 9 * t + 3 * v; col[o] = tint.r; col[o + 1] = tint.g; col[o + 2] = tint.b; }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('color', new BufferAttribute(col, 3));
  const mat = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: WATER_OPACITY, side: DoubleSide, depthWrite: false });
  const m = new Mesh(geo, mat);
  m.renderOrder = 2;   // after the floors (0) and the walls (1)
  m.frustumCulled = false;
  return m;
}

function disposeMesh(c: Ctx, m: Mesh | null) {
  if (!m) return;
  c.scene.remove(m);
  m.geometry.dispose();
  (m.material as MeshLambertMaterial | MeshBasicMaterial).dispose();
}

/** The textured zone's geometry, materials and their images, all of it. */
function disposeGroup(c: Ctx, g: Group | null) {
  if (!g) return;
  c.scene.remove(g);
  g.traverse(o => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      for (const v of Object.values(mat)) if (v && (v as { isTexture?: boolean }).isTexture) (v as { dispose(): void }).dispose();
      mat.dispose();
    }
  });
}

/** Mimic's own bridge, present in its windows only: asks for the zone to be converted from the player's EverQuest folder. */
type ZoneExportBridge = { zoneExport?: (zone: string) => Promise<{ ok: boolean; error?: string }> };
const mimicBridge = (): ZoneExportBridge | null => (typeof window === 'undefined' ? null : (window as unknown as { mimic?: ZoneExportBridge }).mimic || null);

export default function Replay3D({ zone, floors, meshUrl, texturedUrl, bridgeRef, onReady, onFail, onPick, onPanAway, onKeyDown, label, figures }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const ctxRef = useRef<Ctx | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [floorStatus, setFloorStatus] = useState<Status>('idle');
  const [waterStatus, setWaterStatus] = useState<Status>('idle');
  // The textured zone (Mimic's local replay only). 'none' = this PC has not converted the zone; 'ready' = it answers.
  const [texStatus, setTexStatus] = useState<Status | 'building'>('idle');
  const [texOn, setTexOn] = useState(false);          // off by default: the walls stay the baseline
  const [texNote, setTexNote] = useState('');
  const texOnRef = useRef(texOn);
  texOnRef.current = texOn;
  const texGroupRef = useRef<Group | null>(null);
  const [texTries, setTexTries] = useState(0);
  const [waterOn, setWaterOn] = useState(true);   // on by default; the button only exists in a zone that has liquid
  const waterRef = useRef(waterOn);
  waterRef.current = waterOn;
  const [tries, setTries] = useState(0);
  const readyRef = useRef(onReady);
  const failRef = useRef(onFail);
  const pickRef = useRef(onPick);
  const panRef = useRef(onPanAway);
  const floorsRef = useRef(floors);
  const figuresRef = useRef(figures ?? null);
  figuresRef.current = figures ?? null;
  readyRef.current = onReady;
  failRef.current = onFail;
  pickRef.current = onPick;
  panRef.current = onPanAway;
  floorsRef.current = floors;

  // ── the renderer, once ─────────────────────────────────────────────────────
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    } catch {
      failRef.current();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(BG, 1);
    const dom = renderer.domElement;
    dom.style.display = 'block';
    dom.style.width = '100%';
    dom.style.height = '100%';
    host.appendChild(dom);

    const scene = new Scene();
    scene.add(new AmbientLight(0xffffff, 2.0));
    const sun = new DirectionalLight(0xffffff, 2.4);
    sun.position.set(-0.5, 1, 0.6);
    scene.add(sun);

    const camera = new PerspectiveCamera(FOV, 1, 5, 60000);
    camera.position.set(0, 1500, 1500);

    const controls = new OrbitControls(camera, dom);
    controls.screenSpacePanning = false;
    controls.minDistance = MIN_ORBIT;
    controls.maxDistance = MAX_ORBIT;
    controls.maxPolarAngle = Math.PI * 0.495;

    const dotGeo = new SphereGeometry(1, 12, 8);
    // Dots and marks skip the depth test: the floors now write depth, and a raider on a lower storey, under a roof or
    // a few units into a slope (the mesh and the reported z never agree exactly) must still be seen.
    const dotMat = new MeshBasicMaterial({ transparent: true, depthTest: false });   // transparent only to draw after the walls
    const inst = new InstancedMesh(dotGeo, dotMat, MAX_RAIDERS);
    inst.count = 0;
    inst.frustumCulled = false;
    inst.renderOrder = 3;
    inst.setColorAt(0, tmpC.set('#ffffff'));
    scene.add(inst);

    // A halo behind each highlighted raider: a bigger, faint white sphere.
    const haloMat = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false, depthTest: false });
    const halo = new InstancedMesh(dotGeo, haloMat, MAX_RAIDERS);
    halo.count = 0;
    halo.frustumCulled = false;
    halo.renderOrder = 2;
    scene.add(halo);

    // Under each figure (Mimic's local replay only): a flat class-coloured disc on the ground. Depth-tested, so the body
    // in front of it hides it; nothing on the website draws one.
    const discGeo = new CircleGeometry(1, 24).rotateX(-Math.PI / 2);
    const discMat = new MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false });
    const discs = new InstancedMesh(discGeo, discMat, MAX_RAIDERS);
    discs.count = 0;
    discs.frustumCulled = false;
    discs.renderOrder = 2;
    discs.setColorAt(0, WHITE);
    scene.add(discs);

    // Targets: solid red diamonds; a killed boss is a big solid red sphere. Spawn points: big red WIREFRAME spheres,
    // dimmer, so they read as "here is where it spawns", not where the raid fought it.
    const diaGeo = new OctahedronGeometry(1);
    const tgtMat = new MeshBasicMaterial({ color: TARGET_RED, transparent: true, depthTest: false });
    const tgt = new InstancedMesh(diaGeo, tgtMat, MAX_MARKS);
    tgt.count = 0;
    tgt.frustumCulled = false;
    tgt.renderOrder = 4;
    scene.add(tgt);
    const bossDot = new InstancedMesh(dotGeo, tgtMat, MAX_MARKS);
    bossDot.count = 0;
    bossDot.frustumCulled = false;
    bossDot.renderOrder = 4;
    scene.add(bossDot);
    const spawnMat = new MeshBasicMaterial({ color: TARGET_RED, wireframe: true, transparent: true, opacity: 0.6, depthTest: false });
    const spawn = new InstancedMesh(dotGeo, spawnMat, MAX_MARKS);
    spawn.count = 0;
    spawn.frustumCulled = false;
    spawn.renderOrder = 3;
    scene.add(spawn);

    // The member's own characters: a gold ring that always faces the camera, on top of everything.
    const ringGeo = new RingGeometry(0.82, 1, 28);
    const ringMat = new MeshBasicMaterial({ color: ME_RING, side: DoubleSide, transparent: true, depthTest: false });
    const ring = new InstancedMesh(ringGeo, ringMat, MAX_RAIDERS);
    ring.count = 0;
    ring.frustumCulled = false;
    ring.renderOrder = 4;
    scene.add(ring);

    // Heal arches: a pool of lines, one per cast under way. Each draws only as far as the cast has filled.
    const arcLines: Line[] = [];
    for (let i = 0; i < MAX_ARCS3; i++) {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(ARC_PTS * 3), 3));
      const l = new Line(g, new LineBasicMaterial({ color: HEAL_GREEN, transparent: true, depthTest: false }));
      l.visible = false;
      l.frustumCulled = false;
      l.renderOrder = 4;
      scene.add(l);
      arcLines.push(l);
    }

    // The heal itself: a small green sphere riding each arch, and a green ring (the member ring's shape) where one lands.
    const healMat = new MeshBasicMaterial({ color: HEAL_GREEN, transparent: true, depthTest: false });
    const healDots = new InstancedMesh(dotGeo, healMat, MAX_ARCS3);
    healDots.count = 0;
    healDots.frustumCulled = false;
    healDots.renderOrder = 5;
    scene.add(healDots);
    const pulseMat = new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide, transparent: true, depthTest: false });
    const pulses = new InstancedMesh(ringGeo, pulseMat, MAX_ARCS3);
    pulses.count = 0;
    pulses.frustumCulled = false;
    pulses.renderOrder = 5;
    pulses.setColorAt(0, tmpC.set(HEAL_GREEN));
    scene.add(pulses);

    const c: Ctx = {
      renderer, scene, camera, controls, inst, halo, tgt, bossDot, spawn, wall: null, floor: null, tags: [], water: null, srv: null,
      ring, arcLines, healDots, pulses, me: new Set(), ma: null, arcs: [],
      raiders: [], targets: [], spawns: [], hl: new Set(), route: null, routes: new RouteLayer3D(scene, camera, host), followName: null, kick: false, off: new Vector3(), lastDraw: 0,
      feedZone: null, fitted: 'none', moved: false, hover: null, box: null,
      bounds: null, wallGrid: null, floorGrid: null, snap: false, goal: null,
      w: 0, h: 0, raf: 0, dead: false, figs: null,
      request: () => {
        if (c.raf || c.dead) return;
        c.raf = requestAnimationFrame(() => { c.raf = 0; draw(); });
      },
      fitTo: (cx, cz, y, span) => {
        const half = Math.tan((FOV * Math.PI) / 360);
        const aspect = c.w && c.h ? c.w / c.h : 1;
        const d = (Math.max(span, 300) * 1.15) / (2 * half * Math.min(1, aspect));
        controls.target.set(cx, y, cz);
        camera.position.set(cx, y + d * Math.cos(TILT), cz + d * Math.sin(TILT));
        controls.update();
        c.request();
      },
    };
    ctxRef.current = c;

    const radiusAt = (p: Vector3) => Math.max(MIN_DOT, camera.position.distanceTo(p) * DOT_PX);
    const lower = (s: string) => s.toLowerCase();
    const picked = (name: string) => c.hl.has(lower(name));
    // How far above the feet a raider's middle is: the dot's lift, or half a figure's drawn height.
    const midLift = (name: string) => c.figs?.halfHeight(lower(name)) ?? LIFT;
    const followed = () => {
      const f = c.followName ? lower(c.followName) : null;
      return f ? c.raiders.find(r => lower(r.name) === f) ?? null : null;
    };

    // Screen position of a point in the server frame, or null when it is behind the camera.
    const project = (x: number, y: number, z: number) => {
      const [X, Y, Z] = serverToThree(x, y, z);
      tmpV.set(X, Y, Z).project(camera);
      if (tmpV.z > 1) return null;
      return { px: (tmpV.x * 0.5 + 0.5) * c.w, py: (-tmpV.y * 0.5 + 0.5) * c.h };
    };

    const tagAt = (i: number) => {
      while (c.tags.length <= i) {
        const t = document.createElement('div');
        host.appendChild(t);
        c.tags.push(t);
      }
      return c.tags[i];
    };
    const placeLabels = () => {
      let used = 0;
      const put = (text: string, kind: Kind, x: number, y: number, z: number) => {
        if (used >= MAX_TAGS) return;
        const s = project(x, y, z);
        if (!s) return;
        const tag = tagAt(used++);
        tag.style.cssText = TAG_BASE + TAG_LOOK[kind] + ';display:block';
        tag.textContent = text;
        const tw = tag.offsetWidth;
        tag.style.left = `${Math.max(4, Math.min(c.w - tw - 4, s.px + 10))}px`;
        tag.style.top = `${Math.max(4, Math.min(c.h - 26, s.py - 24))}px`;
      };
      for (const p of c.raiders) {
        const pick = picked(p.name);
        if (!pick && p.name !== c.hover) continue;
        const note = c.figs?.note(lower(p.name));
        const half = c.figs?.halfHeight(lower(p.name));   // a figure's tag sits at its head, a dot's just above it
        put(`${p.name} · ${classAbbr(p.cls)}${p.hp != null ? ` · ${p.hp}%` : ''}${note ? ` · ${note}` : ''}`, pick ? 'pick' : 'hover',
          p.x, p.y, p.z + (half != null ? half * 2 : LIFT));
      }
      if (c.ma) {
        const m = c.raiders.find(r => lower(r.name) === c.ma);
        if (m) put('MA', 'ma', m.x, m.y, m.z + LIFT + 6);
      }
      // The seconds left on the heal nearest to landing, per target, riding with its dot.
      const lab = labelledArcs(c.arcs);
      c.arcs.forEach((a, i) => {
        const text = lab.has(i) && landPulse(a.since) === null ? healLabel(a.left) : null;
        if (!text) return;
        const d = archAt(a, a.p);
        put(text, 'heal', d.x, d.y, d.z + LIFT + 2);
      });
      for (const t of c.targets.slice(0, MAX_MARKS)) put(`${t.name}${t.n > 1 ? ` ×${t.n}` : ''}`, 'target', t.x, t.y, t.z + LIFT);
      for (const s of c.spawns.slice(0, MAX_MARKS)) put(`${s.name} (spawn point)`, 'spawn', s.x, s.y, s.z + LIFT);
      for (let i = used; i < c.tags.length; i++) c.tags[i].style.display = 'none';
    };

    // Share of the raiders outside the picture the camera shows now (behind it, or past the screen's edge).
    const outsideShare = () => {
      if (!c.raiders.length) return 0;
      camera.updateMatrixWorld();
      let out = 0;
      for (const r of c.raiders) {
        const [X, Y, Z] = serverToThree(r.x, r.y, r.z + LIFT);
        tmpV.set(X, Y, Z).project(camera);
        if (tmpV.z > 1 || Math.abs(tmpV.x) > EDGE_NDC || Math.abs(tmpV.y) > EDGE_NDC) out++;
      }
      return out / c.raiders.length;
    };
    const place = (target: V3, pos: V3) => {
      controls.target.set(target[0], target[1], target[2]);
      camera.position.set(pos[0], pos[1], pos[2]);
      controls.update();
    };
    // Frames the nearest 80% of the raid from inside the zone. Returns true while a glide is still under way.
    const autoFrame = (dt: number): boolean => {
      if (c.moved || followed() || !c.raiders.length || !c.w || !c.h) return false;
      const foc = raidFocus(c.raiders);
      if (!foc) return false;
      const rig = desiredRig(foc, c.w / c.h, FOV);
      const goal = {
        target: rig.target,
        pos: constrainCamera(rig.target, rig.pos, { bounds: c.bounds, grids: [c.wallGrid, c.floorGrid] }).pos,
      };
      if (c.snap || c.fitted !== 'raid') {
        c.snap = false;
        c.goal = null;
        c.fitted = 'raid';
        place(goal.target, goal.pos);
        return false;
      }
      if (!c.goal) {
        const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        const have = camera.position.distanceTo(controls.target);
        const want = dist(goal.pos, goal.target);
        if (want > 0 && exceedsHysteresis(have / want, outsideShare())) c.goal = goal;
      }
      if (!c.goal) return false;
      const e = easeRig(
        { target: [controls.target.x, controls.target.y, controls.target.z], pos: [camera.position.x, camera.position.y, camera.position.z] },
        c.goal, dt);
      place(e.target, e.pos);
      if (e.done) c.goal = null;
      return !e.done;
    };

    function draw() {
      if (c.dead || !c.w || !c.h) return;
      const now = performance.now();
      const dt = c.lastDraw ? Math.min(100, now - c.lastDraw) : 0;
      c.lastDraw = now;
      if (autoFrame(dt)) c.request();

      // Follow: the camera's target rides (followed raider + a decaying offset), the camera moves by the same step.
      const fp = followed();
      if (fp) {
        const [X, Y, Z] = serverToThree(fp.x, fp.y, fp.z + LIFT);
        if (c.kick) { c.off.set(controls.target.x - X, controls.target.y - Y, controls.target.z - Z); c.kick = false; }
        c.off.multiplyScalar(Math.exp(-dt / FOLLOW_TAU_MS));
        const gliding = c.off.length() >= FOLLOW_SETTLED;
        if (!gliding) c.off.set(0, 0, 0);
        tmpV.set(X, Y, Z).add(c.off).sub(controls.target);
        if (tmpV.lengthSq() > 1e-6) {
          controls.target.add(tmpV);
          camera.position.add(tmpV);
          controls.update();
        }
        if (gliding) c.request();
      }

      const any = c.hl.size > 0;
      const n = Math.min(c.raiders.length, MAX_RAIDERS);
      // Figures (Mimic's local replay): every raider with a known race and a built model is drawn as that model; its
      // dot becomes a flat class-coloured disc at the feet, so class colour, picking and dimming still read.
      const src = figuresRef.current;
      const figured = c.figs && src
        ? c.figs.update(src, n < c.raiders.length ? c.raiders.slice(0, n) : c.raiders, {
          dt, now, dim: nm => any && !c.hl.has(nm), minHeight: v => camera.position.distanceTo(v) * FIG_MIN_H,
        })
        : null;
      if (figured?.animating) c.request();
      let halos = 0, nd = 0;
      for (let i = 0; i < n; i++) {
        const p = c.raiders[i];
        const pick = any && picked(p.name);
        const color = any && !pick ? tmpC.copy(colorOf(p.cls)).lerp(bgColor, 0.7) : colorOf(p.cls);
        const half = figured?.drawn.has(lower(p.name)) ? c.figs?.halfHeight(lower(p.name)) : null;
        if (half != null) {
          // A figure: no sphere; a class-coloured disc on the ground under it, sized to it, hidden where the body is in front.
          const [X, Y, Z] = serverToThree(p.x, p.y, p.z + 0.2);
          tmpV.set(X, Y, Z);
          const r = half * DISC_R * (pick ? 1.45 : p.name === c.hover ? 1.2 : 1);
          discs.setMatrixAt(nd, tmpM.compose(tmpV, tmpQ, tmpS.set(r, r, r)));
          discs.setColorAt(nd++, pick ? tmpC.copy(colorOf(p.cls)).lerp(WHITE, 0.35) : color);
          inst.setMatrixAt(i, tmpM.compose(tmpV, tmpQ, tmpS.set(0, 0, 0)));
          inst.setColorAt(i, color);
          continue;
        }
        const [X, Y, Z] = serverToThree(p.x, p.y, p.z + LIFT);
        tmpV.set(X, Y, Z);
        const base = radiusAt(tmpV);
        const s = base * (pick ? 1.5 : p.name === c.hover ? 1.3 : 1);
        inst.setMatrixAt(i, tmpM.compose(tmpV, tmpQ, tmpS.set(s, s, s)));
        // Everyone else dims toward the background while anyone is picked.
        inst.setColorAt(i, color);
        if (pick) halo.setMatrixAt(halos++, tmpM.compose(tmpV, tmpQ, tmpS.set(s * 1.9, s * 1.9, s * 1.9)));
      }
      discs.count = nd;
      discs.instanceMatrix.needsUpdate = true;
      if (discs.instanceColor) discs.instanceColor.needsUpdate = true;
      inst.count = n;
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      halo.count = halos;
      halo.instanceMatrix.needsUpdate = true;

      // The member's own characters: a gold ring facing the camera, always on.
      let rings = 0;
      if (c.me.size) {
        tmpQ.copy(camera.quaternion);
        for (let i = 0; i < n; i++) {
          const p = c.raiders[i];
          if (!c.me.has(lower(p.name))) continue;
          const [X, Y, Z] = serverToThree(p.x, p.y, p.z + LIFT);
          tmpV.set(X, Y, Z);
          const s = radiusAt(tmpV) * 2.6;
          ring.setMatrixAt(rings++, tmpM.compose(tmpV, tmpQ, tmpS.set(s, s, s)));
        }
        tmpQ.identity();
      }
      ring.count = rings;
      ring.instanceMatrix.needsUpdate = true;

      // Heal arches, from the healer to the target, peaking above the chord: a faint full-length guide, with a dot
      // riding it (position = cast progress) and a ring on the target when it lands.
      const na = Math.min(c.arcs.length, MAX_ARCS3);
      let dots = 0, pulsing = 0;
      tmpQ.copy(camera.quaternion);
      for (let i = 0; i < MAX_ARCS3; i++) {
        const line = c.arcLines[i];
        if (i >= na) { line.visible = false; continue; }
        const a = c.arcs[i];
        const [AX, AY, AZ] = serverToThree(a.from.x, a.from.y, a.from.z + LIFT);
        const [BX, BY, BZ] = serverToThree(a.to.x, a.to.y, a.to.z + LIFT);
        const lift = Math.hypot(BX - AX, BY - AY, BZ - AZ) * ARC_LIFT;
        const pos = line.geometry.getAttribute('position') as BufferAttribute;
        for (let k = 0; k < ARC_PTS; k++) {
          const uu = k / (ARC_PTS - 1);
          pos.setXYZ(k, AX + (BX - AX) * uu, AY + (BY - AY) * uu + 4 * lift * uu * (1 - uu), AZ + (BZ - AZ) * uu);
        }
        pos.needsUpdate = true;
        line.visible = true;
        (line.material as LineBasicMaterial).opacity = GUIDE_ALPHA * a.alpha;
        const pulse = landPulse(a.since);
        if (pulse !== null) {
          tmpV.set(BX, BY, BZ);
          const s = radiusAt(tmpV) * (2 + pulse * 3);
          pulses.setMatrixAt(pulsing, tmpM.compose(tmpV, tmpQ, tmpS.set(s, s, s)));
          pulses.setColorAt(pulsing++, tmpC.set(HEAL_GREEN).multiplyScalar(1 - pulse));   // fades into the dark scene
        } else {
          const u = a.p;
          tmpV.set(AX + (BX - AX) * u, AY + (BY - AY) * u + 4 * lift * u * (1 - u), AZ + (BZ - AZ) * u);
          const s = radiusAt(tmpV) * 0.8;
          healDots.setMatrixAt(dots++, tmpM.compose(tmpV, tmpQ, tmpS.set(s, s, s)));
        }
      }
      tmpQ.identity();
      healDots.count = dots;
      healDots.instanceMatrix.needsUpdate = true;
      pulses.count = pulsing;
      pulses.instanceMatrix.needsUpdate = true;
      if (pulses.instanceColor) pulses.instanceColor.needsUpdate = true;

      let nt = 0, nb = 0;
      for (const t of c.targets.slice(0, MAX_MARKS)) {
        const [X, Y, Z] = serverToThree(t.x, t.y, t.z + LIFT);
        tmpV.set(X, Y, Z);
        if (t.boss) {
          const r = radiusAt(tmpV) * BOSS_SCALE;
          bossDot.setMatrixAt(nb++, tmpM.compose(tmpV, tmpQ, tmpS.set(r, r, r)));
          continue;
        }
        // About a raider dot, a little bigger per raider on it (the guild lead, 2026-11-19: "the diamonds for the
        // targets are huge and can't really be seen"); the name label carries the rest.
        const r = radiusAt(tmpV) * 1.05 * (1 + Math.min(t.n, 8) * 0.05);
        tgt.setMatrixAt(nt++, tmpM.compose(tmpV, tmpQ, tmpS.set(r, r * 1.5, r)));
      }
      tgt.count = nt;
      tgt.instanceMatrix.needsUpdate = true;
      bossDot.count = nb;
      bossDot.instanceMatrix.needsUpdate = true;
      const ns = Math.min(c.spawns.length, MAX_MARKS);
      for (let i = 0; i < ns; i++) {
        const s = c.spawns[i];
        const [X, Y, Z] = serverToThree(s.x, s.y, s.z + LIFT);
        tmpV.set(X, Y, Z);
        const r = radiusAt(tmpV) * BOSS_SCALE;
        spawn.setMatrixAt(i, tmpM.compose(tmpV, tmpQ, tmpS.set(r, r, r)));
      }
      spawn.count = ns;
      spawn.instanceMatrix.needsUpdate = true;

      c.routes.update(c.route);
      renderer.render(scene, camera);
      placeLabels();
      c.routes.place(project, c.w, c.h);
    }

    const size = () => {
      const r = host.getBoundingClientRect();
      c.w = Math.max(1, Math.floor(r.width));
      c.h = Math.max(1, Math.floor(r.height));
      renderer.setSize(c.w, c.h, false);
      c.routes.setSize(c.w, c.h);
      camera.aspect = c.w / c.h;
      camera.updateProjectionMatrix();
      c.request();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(host);

    controls.addEventListener('change', c.request);
    controls.addEventListener('start', () => { c.moved = true; });

    // Hover (mouse) and tap, by nearest projected dot, the way the 2D board picks.
    const hit = (x: number, y: number, reach: number): string | null => {
      let best: string | null = null;
      let bd = reach * reach;
      for (const p of c.raiders) {
        const s = project(p.x, p.y, p.z + midLift(p.name));
        if (!s) continue;
        const q = (s.px - x) ** 2 + (s.py - y) ** 2;
        if (q <= bd) { bd = q; best = p.name; }
      }
      return best;
    };
    const local = (e: PointerEvent) => {
      const r = dom.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    let down: { x: number; y: number } | null = null;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      const p = local(e);
      const name = hit(p.x, p.y, REACH.mouse);
      if (name !== c.hover) { c.hover = name; c.request(); }
    };
    const onDown = (e: PointerEvent) => {
      down = local(e);
      // OrbitControls pans on a right drag or with a modifier held: that takes the camera back from a follow.
      if (e.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey) panRef.current();
    };
    const onUp = (e: PointerEvent) => {
      const p = local(e);
      if (down && Math.abs(p.x - down.x) + Math.abs(p.y - down.y) <= 4) {
        const name = hit(p.x, p.y, e.pointerType === 'mouse' ? REACH.mouse : REACH.touch);
        if (name) pickRef.current(name);
      }
      down = null;
    };
    const onLeave = () => { if (c.hover) { c.hover = null; c.request(); } };
    dom.addEventListener('pointermove', onMove);
    dom.addEventListener('pointerdown', onDown);
    dom.addEventListener('pointerup', onUp);
    dom.addEventListener('pointerleave', onLeave);

    // The bridge ReplayBoard drives.
    const fitRaid = () => {
      const f = followed();
      if (f) {   // following: a close fit on the raider, not the whole raid
        const [cx, cy, cz] = serverToThree(f.x, f.y, f.z);
        c.fitted = 'raid';
        c.fitTo(cx, cz, cy, FOLLOW_SPAN);
        return;
      }
      if (c.raiders.length) { c.snap = true; c.request(); }   // autoFrame frames it, inside the zone
      else if (c.box) { c.fitTo(c.box.cx, c.box.cz, c.box.cy, c.box.span); }
    };
    bridgeRef.current = {
      feed: (zoneNow, raiders, extra) => {
        if (zoneNow !== c.feedZone) {
          c.feedZone = zoneNow;
          c.fitted = 'none';
          c.moved = false;
          c.hover = null;
          c.goal = null;
        }
        c.raiders = raiders;
        c.targets = extra.targets;
        c.spawns = extra.spawns;
        c.hl = extra.hl;
        c.me = extra.me ?? new Set();
        c.ma = extra.ma ?? null;
        c.arcs = extra.arcs ?? [];
        c.route = extra.route ?? null;
        if (extra.snap) { c.snap = true; c.goal = null; }
        if (extra.follow !== c.followName) { c.followName = extra.follow; c.kick = !!extra.follow; }
        c.request();
      },
      zoom: (factor) => {
        c.moved = true;
        tmpV.copy(camera.position).sub(controls.target);
        const d = Math.min(controls.maxDistance, Math.max(controls.minDistance, tmpV.length() / factor));
        camera.position.copy(controls.target).add(tmpV.setLength(d));
        controls.update();
        c.request();
      },
      fitRaid: () => { c.moved = false; c.goal = null; fitRaid(); },
      fitZone: () => { if (c.box) { c.moved = true; c.goal = null; c.fitTo(c.box.cx, c.box.cz, c.box.cy, c.box.span); } },
      fitBox: b => {
        const [cx, cy, cz] = serverToThree((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, b.z);
        c.moved = true;
        c.goal = null;
        c.fitTo(cx, cz, cy, Math.max(b.maxX - b.minX, b.maxY - b.minY));
      },
    };
    readyRef.current();

    return () => {
      c.dead = true;
      if (c.raf) cancelAnimationFrame(c.raf);
      bridgeRef.current = null;
      ctxRef.current = null;
      ro.disconnect();
      dom.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerdown', onDown);
      dom.removeEventListener('pointerup', onUp);
      dom.removeEventListener('pointerleave', onLeave);
      controls.dispose();
      disposeMesh(c, c.wall);
      disposeMesh(c, c.floor);
      disposeMesh(c, c.water);
      c.routes.dispose();
      c.figs?.dispose();
      c.figs = null;
      discs.dispose();
      discGeo.dispose();
      discMat.dispose();
      inst.dispose();
      halo.dispose();
      tgt.dispose();
      bossDot.dispose();
      spawn.dispose();
      ring.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      healDots.dispose();
      pulses.dispose();
      healMat.dispose();
      pulseMat.dispose();
      for (const l of arcLines) { scene.remove(l); l.geometry.dispose(); (l.material as LineBasicMaterial).dispose(); }
      dotGeo.dispose();
      diaGeo.dispose();
      dotMat.dispose();
      haloMat.dispose();
      tgtMat.dispose();
      spawnMat.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      dom.remove();
      for (const t of c.tags) t.remove();
    };
  }, [bridgeRef]);

  // ── the figures, only when a source is given (Mimic's local replay): the glTF loader is fetched then, never on the website
  const wantFigures = !!figures;
  useEffect(() => {
    const c = ctxRef.current;
    if (!c || !wantFigures || c.figs) return;
    let off = false;
    import('./Figures3D')
      .then(m => { if (off || c.dead || c.figs) return; c.figs = new m.FigureLayer(c.scene, c.request); c.request(); })
      .catch(() => { /* no figures: the spheres stay */ });
    return () => { off = true; };
  }, [wantFigures]);
  // New looks (a /who or a Build all since the page opened): draw again with them.
  useEffect(() => { ctxRef.current?.request(); }, [figures]);

  // ── the walls, per zone ────────────────────────────────────────────────────
  useEffect(() => {
    const c = ctxRef.current;
    if (!c) return;
    if (!zone) { setStatus('idle'); return; }
    const ac = new AbortController();
    setStatus('loading');
    setFloorStatus('idle');
    fetch(meshUrl ? meshUrl(zone, '') : '/api/spectator/mesh?zone=' + encodeURIComponent(zone), { signal: ac.signal })
      .then(async res => {
        if (ac.signal.aborted) return;
        if (res.status === 404) { setStatus('none'); return; }
        if (!res.ok) { setStatus('error'); return; }
        const u = unpackMesh(await res.arrayBuffer());
        if (ac.signal.aborted || c.dead) return;
        if (!u.tris) { setStatus('none'); return; }

        const wall = buildMesh(u);
        wall.visible = !texOnRef.current;
        c.scene.add(wall);
        c.wall = wall;
        c.wallGrid = buildTriGrid(wall.geometry.getAttribute('position').array as Float32Array);
        c.bounds = boundsFromServer(u.min, u.max);
        c.srv = { min: u.min, max: u.max };

        const sx = u.max[0] - u.min[0], sy = u.max[1] - u.min[1];
        const [cx, cy, cz] = serverToThree((u.min[0] + u.max[0]) / 2, (u.min[1] + u.max[1]) / 2, (u.min[2] + u.max[2]) / 2);
        c.box = { cx, cy, cz, span: Math.max(sx, sy) };
        c.controls.maxDistance = Math.max(4000, c.box.span * 3);
        if (c.fitted === 'none' && !c.moved) { c.fitted = 'mesh'; c.fitTo(cx, cz, cy, c.box.span); }
        else if (!c.moved) c.snap = true;   // the raid was framed before the walls were here: do it again inside them
        setStatus('ready');
        c.request();
      })
      .catch(() => { if (!ac.signal.aborted) setStatus('error'); });

    return () => {
      ac.abort();
      if (c.wall || c.floor || c.water) {
        disposeMesh(c, c.wall);
        disposeMesh(c, c.floor);
        disposeMesh(c, c.water);
        c.wall = null;
        c.floor = null;
        c.water = null;
        c.srv = null;
        c.box = null;
        c.bounds = null;
        c.wallGrid = null;
        c.floorGrid = null;
        c.goal = null;
        c.controls.maxDistance = MAX_ORBIT;
        c.request();
      }
    };
  }, [zone, tries]);

  // ── the floors, under the walls: fetched once the toggle is on, then only shown and hidden ──
  useEffect(() => {
    const c = ctxRef.current;
    if (!c || !zone || !floors) return;
    if (c.floor) { c.floor.visible = true; c.request(); return; }
    const ac = new AbortController();
    setFloorStatus('loading');
    fetch(meshUrl ? meshUrl(zone, 'only') : '/api/spectator/mesh?floors=only&zone=' + encodeURIComponent(zone), { signal: ac.signal })
      .then(async res => {
        if (ac.signal.aborted) return;
        if (res.status === 404) { setFloorStatus('none'); return; }
        if (!res.ok) { setFloorStatus('error'); return; }
        const u = unpackMesh(await res.arrayBuffer());
        if (ac.signal.aborted || c.dead) return;
        if (!u.tris) { setFloorStatus('none'); return; }
        const built = buildFloorMesh(u);
        // Floors and ceilings stop the camera too (a cave roof between it and the raid), shown or not.
        c.floorGrid = built.grid;
        if (!built.mesh) { setFloorStatus('none'); c.request(); return; }
        const floor = built.mesh;
        floor.visible = floorsRef.current && !texOnRef.current;
        c.scene.add(floor);
        c.floor = floor;
        setFloorStatus('ready');
        c.request();
      })
      .catch(() => { if (!ac.signal.aborted) setFloorStatus('error'); });
    return () => ac.abort();
  }, [zone, tries, floors]);

  // The toggle off: hide, keep the geometry.
  useEffect(() => {
    const c = ctxRef.current;
    if (c?.floor && !floors) { c.floor.visible = false; c.request(); }
  }, [floors]);

  // ── water and lava, once the walls are in (they give the box the water cells are cut to) ──
  // The raw EQEmu water map comes from the same place as the walls: the water route next to the mesh route.
  useEffect(() => {
    const c = ctxRef.current;
    setWaterStatus('idle');
    if (!c || !zone || status !== 'ready' || !c.srv) return;
    const meshHref = meshUrl ? meshUrl(zone, '') : '';
    const url = meshUrl
      ? (/\/mesh\?/.test(meshHref) ? meshHref.replace(/\/mesh\?/, '/water?') : '')
      : '/api/spectator/water?zone=' + encodeURIComponent(zone);
    if (!url) return;
    const ac = new AbortController();
    const srv = c.srv;
    setWaterStatus('loading');
    fetch(url, { signal: ac.signal })
      .then(async res => {
        if (ac.signal.aborted) return;
        if (res.status === 404) { setWaterStatus('none'); return; }
        if (!res.ok) { setWaterStatus('error'); return; }
        const g = decodeWater(await res.arrayBuffer(), srv);
        if (ac.signal.aborted || c.dead) return;
        if (!g || !g.tris) { setWaterStatus('none'); return; }
        const water = buildWaterMesh(g);
        water.visible = waterRef.current;
        c.scene.add(water);
        c.water = water;
        setWaterStatus('ready');
        c.request();
      })
      .catch(() => { if (!ac.signal.aborted) setWaterStatus('error'); });
    return () => {
      ac.abort();
      if (c.water) { disposeMesh(c, c.water); c.water = null; c.request(); }
    };
  }, [zone, tries, status]);

  // The Water button: show or hide, keep the geometry.
  useEffect(() => {
    const c = ctxRef.current;
    if (c?.water) { c.water.visible = waterOn; c.request(); }
  }, [waterOn]);

  // ── the textured zone: only where a source is given (Mimic's local replay). One small probe per zone says whether this PC
  // has converted it; the glb itself is fetched, with its loader, only when the Textured button is turned on.
  useEffect(() => {
    setTexOn(false);
    setTexNote('');
    if (!zone || !texturedUrl) { setTexStatus('idle'); return; }
    const ac = new AbortController();
    setTexStatus('loading');
    fetch(texturedUrl(zone, true), { signal: ac.signal })
      .then(res => { if (!ac.signal.aborted) setTexStatus(res.ok ? 'ready' : 'none'); })
      .catch(() => { if (!ac.signal.aborted) setTexStatus('none'); });
    return () => ac.abort();
  }, [zone, texturedUrl, texTries]);

  useEffect(() => {
    const c = ctxRef.current;
    if (!c || !zone || !texturedUrl || texStatus !== 'ready' || !texOn) return;
    const ac = new AbortController();
    const show = (on: boolean) => {
      if (c.wall) c.wall.visible = !on;
      if (c.floor) c.floor.visible = !on && floorsRef.current;
      if (texGroupRef.current) texGroupRef.current.visible = on;
      c.request();
    };
    if (texGroupRef.current) { show(true); return () => show(false); }
    setTexNote('Loading textures…');
    (async () => {
      try {
        const [{ GLTFLoader }, res] = await Promise.all([
          import('three/examples/jsm/loaders/GLTFLoader.js'),
          fetch(texturedUrl(zone, false), { signal: ac.signal }),
        ]);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const gltf = await new GLTFLoader().parseAsync(await res.arrayBuffer(), '');
        if (ac.signal.aborted || c.dead) { disposeGroup(c, gltf.scene as Group); return; }
        // The model is in the client's frame; one matrix (lib/zoneModel.ts) puts it in the walls' world. That swap is a
        // reflection, so every face is drawn from both sides.
        const group = new Group();
        group.add(gltf.scene);
        const m = glbToThreeMatrix();
        group.matrixAutoUpdate = false;
        group.matrix.set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1);
        group.traverse(o => {
          const mesh = o as Mesh;
          if (!mesh.isMesh) return;
          for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) mat.side = DoubleSide;
        });
        c.scene.add(group);
        texGroupRef.current = group;
        setTexNote('');
        show(true);
      } catch (e) {
        if (!ac.signal.aborted) { setTexNote('The textures did not load.'); setTexOn(false); }
      }
    })();
    return () => { ac.abort(); if (texGroupRef.current) show(false); };
  }, [zone, texturedUrl, texStatus, texOn]);

  // A new zone or this view going away: the textured model goes with it.
  useEffect(() => {
    const c = ctxRef.current;
    return () => {
      if (c && texGroupRef.current) { disposeGroup(c, texGroupRef.current); texGroupRef.current = null; c.request(); }
    };
  }, [zone]);

  // Ask Mimic to convert this zone from the player's own EverQuest folder (its bridge exists in Mimic's windows only).
  const buildTextures = () => {
    const b = mimicBridge();
    if (!zone || !b?.zoneExport) return;
    setTexStatus('building');
    setTexNote('Building textures from your EverQuest folder…');
    b.zoneExport(zone).then(r => {
      if (r && r.ok) { setTexNote(''); setTexTries(t => t + 1); }
      else { setTexStatus('none'); setTexNote(r && r.error === 'cancelled' ? '' : r && r.error ? r.error : 'The zone did not convert.'); }
    }, () => { setTexStatus('none'); setTexNote('The zone did not convert.'); });
  };

  return (
    <div ref={hostRef} tabIndex={0} role="img" aria-label={label} onKeyDown={onKeyDown}
      className="absolute inset-0 overflow-hidden bg-bg focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue"
      style={{ touchAction: 'none' }}>
      <div className="pointer-events-none absolute bottom-2 left-2 max-w-[80%] text-xs text-dim">
        Drag to turn · scroll to zoom · right-drag to pan · tap a raider to highlight · north is up at the start
      </div>
      {status === 'loading' && <Note>Loading 3D walls…</Note>}
      {status === 'none' && <Note>No wall mesh for {zone} yet. Showing raiders only.</Note>}
      {status === 'error' && (
        <Note>
          The walls did not load.{' '}
          <button type="button" className="pointer-events-auto underline" onClick={() => setTries(t => t + 1)}>Retry</button>
        </Note>
      )}
      {waterStatus === 'ready' && (
        <button type="button" aria-pressed={waterOn} onClick={() => setWaterOn(v => !v)}
          className={'absolute bottom-2 right-2 rounded border px-2 py-1 text-xs ' +
            (waterOn ? 'border-accent bg-accent/20 text-text' : 'border-border bg-panel/90 text-dim')}>
          Water
        </button>
      )}
      {texturedUrl && texStatus === 'ready' && (
        <button type="button" aria-pressed={texOn} onClick={() => setTexOn(v => !v)}
          className={'absolute bottom-2 right-[4.5rem] rounded border px-2 py-1 text-xs ' +
            (texOn ? 'border-accent bg-accent/20 text-text' : 'border-border bg-panel/90 text-dim')}>
          Textured
        </button>
      )}
      {texturedUrl && texStatus === 'none' && mimicBridge()?.zoneExport && (
        <button type="button" onClick={buildTextures}
          className="absolute bottom-2 right-[4.5rem] rounded border border-border bg-panel/90 px-2 py-1 text-xs text-dim">
          Build textures
        </button>
      )}
      {texNote && <Note>{texNote}</Note>}
      {status === 'ready' && floors && floorStatus === 'loading' && <Note>Loading floors…</Note>}
      {status === 'ready' && floors && floorStatus === 'error' && (
        <Note>
          The floors did not load.{' '}
          <button type="button" className="pointer-events-auto underline" onClick={() => setTries(t => t + 1)}>Retry</button>
        </Note>
      )}
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div className="pointer-events-none absolute left-2 top-2 max-w-[80%] rounded border border-border bg-panel/90 px-2 py-1 text-xs text-dim">
      {children}
    </div>
  );
}
