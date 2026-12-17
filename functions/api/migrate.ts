/**
 * Legacy Migrate Endpoint — PERMANENTLY LOCKED & DISABLED (Rule 10 Security Hardening)
 * Schema migrations run strictly via controlled Wrangler D1 migration scripts (`verify-and-apply-d1-migrations.mjs`).
 */
const LOCKED_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
};

function lockedResponse(): Response {
  return new Response(
    JSON.stringify({
      success: false,
      code: 'ENDPOINT_PERMANENTLY_LOCKED',
      error: 'Route /api/migrate is permanently disabled for security reasons.',
    }),
    { status: 403, headers: LOCKED_HEADERS }
  );
}

export const onRequestGet: PagesFunction = async () => lockedResponse();
export const onRequestPost: PagesFunction = async () => lockedResponse();
export const onRequestOptions: PagesFunction = async () => new Response(null, { status: 204, headers: LOCKED_HEADERS });
