import { NextRequest, NextResponse } from 'next/server';
import { getClientIp } from '@/lib/client-ip';
import { resolveAuthorizationHeader } from '@/lib/session-auth';

export const runtime = 'nodejs';

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const body = await req.json();
    const authHeader = await resolveAuthorizationHeader(req);
    const userAgent = req.headers.get('user-agent') || '';
    const resolvedIp = getClientIp(req.headers);
    const ip = resolvedIp === 'unknown' ? '' : resolvedIp;
    const res = await fetch(`https://mai.val.run/v1/devices/${id}`, {
      method: 'PUT',
      headers: { 
        'Content-Type': 'application/json', 
        Authorization: authHeader,
        'User-Agent': userAgent,
        'X-Forwarded-For': ip
      },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Erreur proxy de mise à jour' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const authHeader = await resolveAuthorizationHeader(req);
    const userAgent = req.headers.get('user-agent') || '';
    const resolvedIp = getClientIp(req.headers);
    const ip = resolvedIp === 'unknown' ? '' : resolvedIp;
    const res = await fetch(`https://mai.val.run/v1/devices/${id}`, {
      method: 'DELETE',
      headers: { 
        Authorization: authHeader,
        'User-Agent': userAgent,
        'X-Forwarded-For': ip
      },
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Erreur proxy de suppression' }, { status: 500 });
  }
}
