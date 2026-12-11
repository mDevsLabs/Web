import { NextRequest, NextResponse } from 'next/server';
import { getClientIp } from '@/lib/client-ip';
import { resolveAuthorizationHeader } from '@/lib/session-auth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  try {
    // Le jeton vit dans le cookie httpOnly : le relais le lit côté serveur.
    const authHeader = await resolveAuthorizationHeader(req);
    const userAgent = req.headers.get('user-agent') || '';
    const resolvedIp = getClientIp(req.headers);
    const ip = resolvedIp === 'unknown' ? '' : resolvedIp;
    const res = await fetch('https://mai.val.run/v1/devices', {
      headers: { 
        Authorization: authHeader,
        'User-Agent': userAgent,
        'X-Forwarded-For': ip
      },
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Erreur proxy de récupération des appareils' }, { status: 500 });
  }
}
