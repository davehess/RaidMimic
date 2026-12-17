// /office: what the SVG art draws with. No literal colours here: status and verdict colours are the --wp-* slots
// (the same meaning colours the rest of the site uses) and the scene's wood, stone, cloth and steel are the
// --art-* custom properties in web/app/tokens.css, the one home for colour values (docs/DESIGN-theming.md).
// SVG presentation attributes accept var(), so these strings go straight into fill/stroke.
// All of it is original drawing; none of it copies game art.

const wp = (n: string) => `rgb(var(--wp-${n}))`;
const art = (n: string) => `rgb(var(--art-${n}))`;
const shade = 'rgba(0,0,0,.22)';
const lift = 'rgba(255,255,255,.05)';

export const ART = {
  // status / meaning
  ok: wp('green'), wait: wp('gold'), block: wp('red'), ship: wp('blue'), stable: wp('dim'),
  // room
  wall: art('wall'), floor: art('floor'), floor2: 'rgba(0,0,0,.2)', desk: art('wood'), deskTop: 'rgba(255,255,255,.18)',
  frame: art('wood'), chalk: art('wall'), chalkText: art('paper'), chalkSub: art('paper'),
  sky: art('sky'), hill: art('hill'), trim: art('paper'),
  door: art('wood2'), knob: art('gold'), parcel: art('parcel'),
  monitor: art('stone'), screen: art('sky'), label: art('paper'), ink: art('ink'), bubble: art('paper'),
  skin: art('skin'), hair: art('hair'),
  gmRobe: art('robe'), gmSash: art('gold'), gmStaff: art('wood2'), gmOrb: art('sky'),
  shadow: shade,
  // court and arena
  stone: art('stone'), stoneA: lift, stoneB: 'rgba(255,255,255,.02)', courtA: art('court'), courtB: lift, seam: art('stone'),
  torch: art('torch'), bench: art('wood'), benchTop: art('wood2'), judgeSkin: art('skin'), judgeRobe: art('robe'), wig: art('steel'),
  parchment: art('paper'), paper: art('paper'),
  helm: art('steel'), plume: wp('red'), shield: art('gold'), shieldRim: art('paper'), blade: art('steel'), bladeSmall: art('steel'),
  boss: art('boss'), bossLight: art('steel'), bossHead: art('steel'), bossEye: art('torch'), bossHorn: art('stone'),
  bossSide: art('boss'), bossSideHead: art('boss'),
  hpBack: art('stone'), hp: wp('red'), bossName: art('paper'), dmg: wp('gold'),
  // fantasy themes (officeThemes.tsx, tribunalThemes.tsx)
  brick: art('brick'), brick2: art('brick2'), flag: art('flag'), iron: art('iron'), banner: art('banner'), crystal: art('crystal'),
  cave: art('cave'), caveFloor: art('cavefloor'), dusk1: art('dusk1'), dusk2: art('dusk2'), dusk3: art('dusk3'),
  grass: art('grass'), grass2: art('grass2'), dirt: art('dirt'), leaf: art('leaf'), menhir: art('menhir'), canvas: art('canvas'),
  pill: 'rgba(0,0,0,.5)', glow: 'rgba(255,177,59,.10)',
  // verdict signs
  vp: wp('green'), vg: wp('red'), vn: wp('dim'), vq: wp('gold'), signText: wp('bone'),
} as const;

export const DESKS = [
  { id: 'beta', label: 'beta', x: 170, y: 300 },
  { id: 'main', label: 'main · live', x: 410, y: 300 },
  { id: 'tower', label: 'Tower', x: 650, y: 300 },
  { id: 'fork', label: 'fork', x: 170, y: 470 },
  { id: 'desk', label: 'Decision Desk', x: 410, y: 470 },
  { id: 'ship', label: 'shipped', x: 650, y: 470 },
] as const;

export const SHIRTS = ['orange', 'blue', 'purple', 'gold', 'green', 'red', 'accent', 'orange', 'gold', 'blue'].map(wp);

export const STATUS_LABEL = { ok: 'working', wait: 'waiting on the guild lead', block: 'held by a trial', ship: 'shipped' } as const;
