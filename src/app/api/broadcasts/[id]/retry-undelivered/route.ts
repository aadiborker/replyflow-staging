export function POST() {
  return Response.json(
    { error: 'Messages already sent to WhatsApp are excluded from retries.' },
    { status: 410 },
  );
}
