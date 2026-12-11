// The textured zone for Mimic's local 3D replay: where the client's zone model sits in the replay's world.
// ONE place for the axis rules, so a wrong guess is corrected here and nowhere else (every number below is read by
// glbToThreeMatrix, which is what the page applies; nothing else in the app hand-swaps these axes).
//
// ALIGNMENT IS UNVERIFIED. Nobody has laid this model over the collision mesh in a real zone yet. What is sourced:
//   1. LanternExtractor 0.1.7 writes a zone glTF from the WLD vertices as (x, z, y): WLD x -> glTF x, WLD z (up) -> glTF y,
//      WLD y -> glTF z. LanternExtractor/EQ/Wld/Exporters/GltfWriter.cs, `ToVector3(swapYandZ: true)` returns
//      new Vector3(v.x, v.z, v.y), and every zone vertex goes through it (AddTriangleToMesh). So glTF -> WLD is the same swap.
//   2. The client's WLD frame is the server's with x and y swapped: EQEmu/Server zone/water_map_v1.cpp walks the BSP tree
//      (the client's own region tree, built from the WLD) in the space (y, x, z) of a server position, i.e. WLD (x, y, z) =
//      server (y, x, z) (checked 2026-12-11, lib/waterMap.ts header). So WLD -> server is the swap again, with no sign flip.
//   Not sourced: that the WLD zone mesh and that region tree share a frame, and that no sign or offset differs. If the model
//   lands mirrored or turned a quarter, change CLIENT_TO_SERVER_SIGN or CLIENT_X_Y_SWAPPED below.
import { serverToThree } from './zoneMesh';

/** The client's x and y are the server's y and x (point 2 above). */
export const CLIENT_X_Y_SWAPPED = true;
/** A sign for each SERVER axis (x, y, z) after the swap: the knob if the model comes out mirrored. */
export const CLIENT_TO_SERVER_SIGN: readonly [number, number, number] = [1, 1, 1];

/** A point in the client's WLD frame -> the server frame (the collision mesh's, the raiders'). */
export function clientToServer(v: readonly [number, number, number]): [number, number, number] {
  const [cx, cy, cz] = v;
  const [sx, sy] = CLIENT_X_Y_SWAPPED ? [cy, cx] : [cx, cy];
  return [sx * CLIENT_TO_SERVER_SIGN[0], sy * CLIENT_TO_SERVER_SIGN[1], cz * CLIENT_TO_SERVER_SIGN[2]];
}

/** A vertex of LanternExtractor's glb (y up) -> the client's WLD frame (z up). The swap undoes itself (point 1). */
export function gltfToClient(v: readonly [number, number, number]): [number, number, number] {
  return [v[0], v[2], v[1]];
}

/** A glb vertex -> the three.js world the replay draws in (the same world the collision mesh is in). */
export function glbToThree(v: readonly [number, number, number]): [number, number, number] {
  const s = clientToServer(gltfToClient(v));
  return serverToThree(s[0], s[1], s[2]);
}

/**
 * The 3x3 that maps a glb vertex into the replay's world, row-major, found by sending the three axes through glbToThree.
 * Linear on purpose: the frames differ by axis swaps and signs only, so a group's matrix does the whole model at once.
 */
export function glbToThreeMatrix(): number[] {
  const o = glbToThree([0, 0, 0]);
  const cols = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const).map(e => {
    const p = glbToThree(e);
    return [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  });
  return [
    cols[0][0], cols[1][0], cols[2][0],
    cols[0][1], cols[1][1], cols[2][1],
    cols[0][2], cols[1][2], cols[2][2],
  ];
}

/** Where the agent serves the textured zone from (Mimic's local replay only). */
export const ZONE_MODEL_ROUTE = '/api/local/track/zone-model';
export const zoneModelUrl = (zone: string): string => `${ZONE_MODEL_ROUTE}?zone=${encodeURIComponent(zone)}`;
