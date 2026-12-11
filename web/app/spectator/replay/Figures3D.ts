// Raiders as their EverQuest race and gender, for the 3D replay — Mimic's local replay only (My replay, On this PC).
//
// The models are the game's own, converted on the player's PC from their own EverQuest folder by Mimic's Models
// window (apps/mimic/modelLibrary.js) and served by the agent on the same PC. The website never passes a figure
// source: client art is not hosted (DECISIONS §220), so wolfpack.quest keeps its spheres. Replay3D loads this file
// only when a source is given, so the website's bundle does not carry the glTF loader either.
//
// Rules (the guild lead, 2026-11-27, "go, option A"):
//   - a raider whose race is known gets a figure; whose gender is not known is drawn male and flagged in the hover tag;
//   - a raider with no known race, or whose model this PC has not built, stays a sphere (Replay3D draws those);
//   - the figure stands where the dot stood (the reported z is at the feet), turned by the raider's heading;
//   - size: true size when the camera is close, never smaller than a readable height on screen (a raid seen whole
//     would otherwise be specks), the same idea as the dots' screen-constant size;
//   - old models carry their animations: standing (p01), walking (l01) while the raider moves. The new models have
//     none in their archives, so their arms are posed down once, as the Models window does.
import {
  AnimationMixer, Box3, Color, Group, Vector3,
  type AnimationAction, type AnimationClip, type Material, type Mesh, type Object3D, type Scene,
} from 'three';
import { slotOfName, tintRgb } from './figureTint';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { headingVec } from '@/lib/spectator';
import { serverToThree } from '@/lib/zoneMesh';

/** What one raider looks like. `female` null: not known on this PC; drawn male and flagged. */
export type FigureLook = {
  race: number; female: boolean | null;
  /** Armour as Zeal reports it: material id and 0xRRGGBB dye of head, chest, arms, wrist, hands, legs, feet; weapon model numbers. */
  mat?: number[]; tint?: number[]; prim_it?: number; sec_it?: number;
};
export type FigureSource = {
  set: 'old' | 'new';
  look: (lowerName: string) => FigureLook | null;
  /** Where the model comes from, or null when this PC has not built it (that raider stays a sphere). */
  url: (race: number, female: boolean) => string | null;
};
type Raider = { name: string; x: number; y: number; z: number; h?: number | null };
type Template = { root: Object3D; clips: AnimationClip[]; height: number };
type Fig = {
  key: string; obj: Object3D; mats: Material[]; mixer: AnimationMixer | null; action: AnimationAction | null;
  clip: string; last: Vector3 | null; movedAt: number; dimmed: boolean; height: number; guess: boolean;
  /** Per material: its armour slot (0..6) or null, and its colour as cloned, so a dye can be applied and undone. */
  slots: (number | null)[]; base: Color[]; dye: string;
};

const MOVE_EPS = 0.25;        // server units between draws that count as moving
const MOVE_HOLD_MS = 450;     // keep walking this long after the last step (frames arrive every few hundred ms)
const DIM_OPACITY = 0.3;

export class FigureLayer {
  private templates = new Map<string, Template | null | 'loading'>();
  private figs = new Map<string, Fig>();
  private loader = new GLTFLoader();
  private group = new Group();

  constructor(scene: Scene, private onChange: () => void) {
    this.group.renderOrder = 2;
    scene.add(this.group);
  }

  /**
   * Places a figure for every raider that has one and returns their lower-case names (the caller draws the rest as
   * spheres). `dt` is ms since the last draw; `minHeight(p)` the smallest readable height at a three-frame point.
   * `animating` comes back true while someone is mid-step, so the caller asks for another frame.
   */
  update(src: FigureSource, raiders: Raider[], o: { dt: number; now: number; dim: (lower: string) => boolean; minHeight: (p: Vector3) => number }) {
    const drawn = new Set<string>();
    let animating = false;
    for (const p of raiders) {
      const lower = p.name.toLowerCase();
      const look = src.look(lower);
      if (!look) continue;
      const female = look.female === true;
      const key = `${src.set}/${look.race}${female ? 'f' : 'm'}`;
      const t = this.template(key, src, look.race, female);
      if (!t) continue;
      let f = this.figs.get(lower);
      if (!f || f.key !== key) {
        if (f) this.drop(f);
        f = this.make(key, t);
        this.figs.set(lower, f);
      }
      f.guess = look.female === null;
      this.dye(f, look.tint);
      const [X, Y, Z] = serverToThree(p.x, p.y, p.z);
      const pos = f.obj.position.set(X, Y, Z);
      if (p.h != null) {
        const { dx, dy } = headingVec(p.h);   // the 2D board's screen frame: three X = screen x, three Z = screen y
        f.obj.rotation.y = Math.atan2(dx, dy);
      }
      const s = Math.max(1, o.minHeight(pos) / t.height);
      f.obj.scale.setScalar(s);
      f.height = t.height * s;

      if (f.last && f.last.distanceToSquared(pos) > MOVE_EPS * MOVE_EPS) f.movedAt = o.now;
      (f.last ??= new Vector3()).copy(pos);
      if (f.mixer) {
        const moving = o.now - f.movedAt < MOVE_HOLD_MS;
        this.play(f, t, moving ? 'l01' : 'p01');
        f.mixer.update(o.dt / 1000);
        if (moving) animating = true;
      }
      const dim = o.dim(lower);
      if (dim !== f.dimmed) {
        f.dimmed = dim;
        for (const m of f.mats) { m.transparent = dim; m.opacity = dim ? DIM_OPACITY : 1; m.needsUpdate = true; }
      }
      f.obj.visible = true;
      drawn.add(lower);
    }
    for (const [k, f] of this.figs) if (!drawn.has(k)) f.obj.visible = false;
    return { drawn, animating };
  }

  /** The drawn figure's half height in world units (for picking and labels), or null for a raider drawn as a sphere. */
  halfHeight(lower: string): number | null {
    const f = this.figs.get(lower);
    return f && f.obj.visible ? f.height / 2 : null;
  }

  /** "gender unknown" for a raider drawn male because this PC has never learned their gender. */
  note(lower: string): string | null {
    const f = this.figs.get(lower);
    return f && f.obj.visible && f.guess ? 'gender unknown' : null;
  }

  dispose() {
    for (const f of this.figs.values()) this.drop(f);
    this.figs.clear();
    for (const t of this.templates.values()) if (t && t !== 'loading') disposeTree(t.root, true);
    this.templates.clear();
    this.group.removeFromParent();
  }

  private template(key: string, src: FigureSource, race: number, female: boolean): Template | null {
    const t = this.templates.get(key);
    if (t !== undefined) return t === 'loading' ? null : t;
    const url = src.url(race, female);
    if (!url) return null;   // not built on this PC: asked again on a later draw (a "Build all" may have run since)
    this.templates.set(key, 'loading');
    this.loader.load(url, gltf => {
      try { this.templates.set(key, prepare(gltf.scene, gltf.animations || [], src.set)); } catch { this.templates.set(key, null); }
      this.onChange();
    }, undefined, () => { this.templates.set(key, null); });
    return null;
  }

  private make(key: string, t: Template): Fig {
    const obj = cloneSkinned(t.root);
    const mats: Material[] = [];
    obj.traverse(n => {
      const m = n as Mesh;
      if (!m.isMesh) return;
      m.frustumCulled = false;
      m.material = Array.isArray(m.material) ? m.material.map(x => x.clone()) : m.material.clone();
      mats.push(...(Array.isArray(m.material) ? m.material : [m.material]));
    });
    this.group.add(obj);
    return {
      key, obj, mats, mixer: t.clips.length ? new AnimationMixer(obj) : null, action: null, clip: '',
      last: null, movedAt: 0, dimmed: false, height: t.height, guess: false,
      slots: mats.map(materialSlot), base: mats.map(m => ((m as Material & { color?: Color }).color ?? new Color(0xffffff)).clone()), dye: '',
    };
  }

  /** Multiplies each dyed slot's materials by its tint (on this figure's own clones); undyed slots keep their colour. */
  private dye(f: Fig, tint: number[] | undefined) {
    const key = tint ? tint.join(',') : '';
    if (key === f.dye) return;
    f.dye = key;
    f.mats.forEach((m, i) => {
      const c = (m as Material & { color?: Color }).color;
      if (!c) return;
      c.copy(f.base[i]);
      const slot = f.slots[i];
      const rgb = tint && slot != null ? tintRgb(tint[slot]) : null;
      if (rgb != null) c.multiply(new Color(rgb));
    });
  }

  private play(f: Fig, t: Template, name: string) {
    if (!f.mixer || f.clip === name) return;
    const clip = t.clips.find(c => c.name === name) ?? t.clips.find(c => c.name === 'p01');
    if (!clip) return;
    const next = f.mixer.clipAction(clip);
    next.reset().play();
    if (f.action && f.action !== next) next.crossFadeFrom(f.action, 0.2, false);
    f.action = next;
    f.clip = name;
  }

  private drop(f: Fig) {
    f.mixer?.stopAllAction();
    this.group.remove(f.obj);
    for (const m of f.mats) m.dispose();
  }
}

/** The armour slot a material covers, read from its own name or its texture's (e.g. humch0001 is a chest), or null. */
function materialSlot(m: Material): number | null {
  const map = (m as Material & { map?: { name?: string } | null }).map;
  return slotOfName(m.name) ?? slotOfName(map && map.name);
}

/** One loaded model made ready to clone: turned to face +Z, feet on y = 0, centred, posed, measured. */
function prepare(scene: Object3D, clips: AnimationClip[], set: 'old' | 'new'): Template {
  const holder = new Group();
  holder.add(scene);
  if (set === 'new') scene.rotation.y = -Math.PI / 2;   // the new models face +X in the export, the old ones +Z
  scene.traverse(n => {
    const m = n as Mesh;
    if (!m.isMesh) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const s = mat as Material & { metalness?: number; roughness?: number };
      if (s.metalness !== undefined) s.metalness = 0;
      if (s.roughness !== undefined) s.roughness = 1;
      if (mat.transparent) { mat.alphaTest = 0.5; mat.transparent = false; }
    }
  });
  if (clips.length) {
    const mixer = new AnimationMixer(scene);   // stand it up for measuring; each figure runs its own mixer after
    const stand = clips.find(c => c.name === 'p01');
    if (stand) { mixer.clipAction(stand).play(); mixer.update(0); }
  } else {
    poseArmsDown(scene);
    dropStretched(scene);
  }
  holder.updateMatrixWorld(true);
  const box = new Box3().setFromObject(holder, true);
  const c = box.getCenter(new Vector3());
  scene.position.x -= c.x;
  scene.position.z -= c.z;
  scene.position.y -= box.min.y;
  holder.updateMatrixWorld(true);
  return { root: holder, clips, height: Math.max(0.5, box.max.y - box.min.y) };
}

// The new (Luclin) models arrive in a T-pose: swing each upper arm down to 20° off the body (apps/mimic/models.html).
function poseArmsDown(root: Object3D) {
  root.updateMatrixWorld(true);
  for (const side of ['l', 'r']) {
    const up = root.getObjectByName('bibicep' + side), lo = root.getObjectByName('foforearm' + side);
    if (!up || !lo || !up.parent) continue;
    const dir = lo.getWorldPosition(new Vector3()).sub(up.getWorldPosition(new Vector3())).normalize();
    const horiz = new Vector3(dir.x, 0, dir.z).normalize();
    const a = (20 * Math.PI) / 180;
    const target = new Vector3(0, -1, 0).multiplyScalar(Math.cos(a)).add(horiz.multiplyScalar(Math.sin(a))).normalize();
    const rot = up.quaternion.clone().setFromUnitVectors(dir, target);
    const worldQ = up.getWorldQuaternion(up.quaternion.clone());
    const parentQ = up.parent.getWorldQuaternion(up.quaternion.clone());
    up.quaternion.copy(parentQ.invert().multiply(rot.multiply(worldQ)));
    root.updateMatrixWorld(true);
  }
}

// A few new models carry hand triangles weighted to the wrong bones, which stretch into strips once posed: drop any
// triangle with an edge longer than a fifth of the model's height (apps/mimic/models.html).
function dropStretched(root: Object3D) {
  root.updateMatrixWorld(true);
  const height = new Box3().setFromObject(root, true).getSize(new Vector3()).y || 1;
  const limit = height * 0.2;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  root.traverse(n => {
    const o = n as Mesh & { isSkinnedMesh?: boolean };
    if (!o.isSkinnedMesh || !o.geometry) return;
    const g = o.geometry;
    const count = g.index ? g.index.count : g.attributes.position.count;
    const at = (i: number) => (g.index ? g.index.getX(i) : i);
    const groups = g.groups.length ? g.groups.slice() : [{ start: 0, count, materialIndex: 0 }];
    const out: number[] = [];
    const ranges: { start: number; count: number; materialIndex: number }[] = [];
    for (const grp of groups) {
      const start = out.length;
      for (let i = grp.start; i + 2 < grp.start + grp.count; i += 3) {
        const ia = at(i), ib = at(i + 1), ic = at(i + 2);
        o.getVertexPosition(ia, a).applyMatrix4(o.matrixWorld);
        o.getVertexPosition(ib, b).applyMatrix4(o.matrixWorld);
        o.getVertexPosition(ic, c).applyMatrix4(o.matrixWorld);
        if (a.distanceTo(b) > limit || b.distanceTo(c) > limit || a.distanceTo(c) > limit) continue;
        out.push(ia, ib, ic);
      }
      ranges.push({ start, count: out.length - start, materialIndex: grp.materialIndex ?? 0 });
    }
    if (out.length === count) return;
    g.setIndex(out);
    g.clearGroups();
    if (Array.isArray(o.material)) for (const r of ranges) g.addGroup(r.start, r.count, r.materialIndex);
  });
}

function disposeTree(root: Object3D, geometry: boolean) {
  root.traverse(n => {
    const m = n as Mesh;
    if (!m.isMesh) return;
    if (geometry) m.geometry?.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      for (const v of Object.values(mat)) if (v && typeof v === 'object' && 'isTexture' in v) (v as { dispose: () => void }).dispose();
      mat.dispose();
    }
  });
}
