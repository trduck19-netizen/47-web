import { getTranslationsD1, saveTranslationD1 } from '../../services/d1_service';
import { CORS_HEADERS, Env, verifyAdminAuth } from '../../services/mission_service';

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url);
  const lang = url.searchParams.get('lang') || undefined;
  const objectType = url.searchParams.get('object_type') || undefined;

  if (!env.DB) {
    return new Response(JSON.stringify({ success: false, error: 'Database binding missing' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }

  try {
    const translations = await getTranslationsD1(env.DB, lang, objectType);
    return new Response(JSON.stringify({ success: true, translations }), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Cache-Control': 'public, max-age=60, s-maxage=300',
      },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Server error' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.DB) {
    return new Response(JSON.stringify({ success: false, error: 'Database binding missing' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }

  const auth = await verifyAdminAuth(request, env, 'TRANSLATIONS_MANAGE');
  if (!auth.authorized) {
    return new Response(
      JSON.stringify({
        success: false,
        code: auth.statusCode === 403 ? 'FORBIDDEN' : 'UNAUTHORIZED',
        error: auth.error || 'TRANSLATIONS_MANAGE permission is required to save translations.',
      }),
      { status: auth.statusCode || 401, headers: CORS_HEADERS }
    );
  }

  try {
    const body: any = await request.json().catch(() => ({}));
    const { object_type, object_id, field, language, content, reviewer, status } = body;

    if (!object_type || !object_id || !field || !language || content === undefined) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing required translation fields' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const res = await saveTranslationD1(env.DB, {
      object_type: String(object_type).trim(),
      object_id: String(object_id).trim(),
      field: String(field).trim(),
      language: String(language).trim(),
      content: String(content),
      reviewer: reviewer ? String(reviewer).trim() : String(auth.adminName || 'Admin'),
      status: status ? String(status).trim() : 'approved',
    });

    return new Response(JSON.stringify(res), {
      status: res.success ? 200 : 400,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Server error' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};

export const onRequestPut = onRequestPost;

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.DB) {
    return new Response(JSON.stringify({ success: false, error: 'Database binding missing' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }

  const auth = await verifyAdminAuth(request, env, 'TRANSLATIONS_MANAGE');
  if (!auth.authorized) {
    return new Response(
      JSON.stringify({
        success: false,
        code: auth.statusCode === 403 ? 'FORBIDDEN' : 'UNAUTHORIZED',
        error: auth.error || 'TRANSLATIONS_MANAGE permission is required to delete translations.',
      }),
      { status: auth.statusCode || 401, headers: CORS_HEADERS }
    );
  }

  try {
    const url = new URL(request.url);
    const body: any = await request.json().catch(() => ({}));
    const objectType = String(body?.object_type || url.searchParams.get('object_type') || '').trim();
    const objectId = String(body?.object_id || url.searchParams.get('object_id') || '').trim();
    const field = String(body?.field || url.searchParams.get('field') || '').trim();
    const language = String(body?.language || url.searchParams.get('language') || '').trim();

    if (!objectType || !objectId || !field || !language) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing object_type, object_id, field, or language.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    await env.DB
      .prepare('DELETE FROM translations WHERE object_type = ? AND object_id = ? AND field = ? AND language = ?')
      .bind(objectType, objectId, field, language)
      .run();

    return new Response(JSON.stringify({ success: true }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Server error' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};
