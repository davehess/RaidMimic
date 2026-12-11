// GET /api/spectator/water?zone=<short_name> — a zone's water map for the 3D replay.
//
//   -> application/octet-stream, the RAW EQEmu water map (water/<zone>.wtr), ~0.1 to 1.2 MB. The page decodes it
//      with lib/waterMap.ts against the wall mesh's bounds, so the website and Mimic's local page (which serves the
//      same bytes from /api/local/track/water) share one decoder and the agent carries no copy of it.
//   404: EQEmu has no water map for the zone (most zones without liquid have none).
//
// Source: EQEmu/maps (GPLv2-or-later). Plain geometry only: no textures, no client art.
// Members-only, the same gate as /api/spectator/mesh; the zone name is validated before it reaches the upstream URL.
import { NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabase-server';
import { fetchEqemuWater } from '@/lib/zoneMap/load';
import { isZoneShort } from '@/lib/zoneMap/source';
import { isGuildMember } from '@/lib/member';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 10;

const DAY = { 'Cache-Control': 'private, max-age=86400' };
const fail = (error: string, status: number, headers?: Record<string, string>) =>
  NextResponse.json({ error }, { status, headers });

export async function GET(req: Request) {
  const { data: { user } } = await supabaseServer().auth.getUser();
  if (!user) return fail('sign in first', 401);
  if (!(await isGuildMember(user.id))) return fail('members only', 403);

  const zone = new URL(req.url).searchParams.get('zone');
  if (!isZoneShort(zone)) return fail('bad zone', 400);

  let raw: Buffer | null;
  try {
    raw = await fetchEqemuWater(zone);
  } catch (e) {
    console.error(`[spectator-water] ${zone}: ${e instanceof Error ? e.message : e}`);
    return fail('map source unreachable', 502, { 'Cache-Control': 'private, max-age=60' });
  }
  if (!raw) return fail('no water map for this zone', 404, DAY);
  return new NextResponse(new Uint8Array(raw), { headers: { ...DAY, 'Content-Type': 'application/octet-stream' } });
}
