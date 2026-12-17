/**
 * Admin Migration Endpoint - PERMANENTLY LOCKED & DISABLED
 * KV-to-D1 migration is 100% complete.
 * This route is permanently locked to protect system integrity and prevent unauthorized re-execution.
 */

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestPost: PagesFunction = async () => {
  return new Response(
    JSON.stringify({
      success: false,
      error: 'ENDPOINT_PERMANENTLY_LOCKED',
      message: 'Route /api/admin/migrate is permanently locked after completing D1 migration. Additional migrations cannot be executed.',
    }),
    {
      status: 403,
      headers: CORS_HEADERS,
    }
  );
};

export const onRequestGet: PagesFunction = async () => {
  return new Response(
    JSON.stringify({
      success: false,
      error: 'ENDPOINT_PERMANENTLY_LOCKED',
      message: 'Route /api/admin/migrate is permanently locked.',
    }),
    {
      status: 403,
      headers: CORS_HEADERS,
    }
  );
};
