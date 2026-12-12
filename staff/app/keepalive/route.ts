// The open portal page calls this while someone is using it (components/StaffLock.tsx), so reading
// a long report without clicking doesn't count as time with nothing done. proxy.ts notes the time
// on the way in; this answers nothing.
export function GET() {
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
