import { verifyAdminAuth } from '../../../services/mission_service';
import {
  deleteKnowledgeChunkAdmin,
  listKnowledgeChunksAdmin,
  retrieveKnowledgeChunks,
  upsertKnowledgeChunkAdmin,
} from '../../../services/ai_knowledge_service';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, x-admin-sync-key, X-Admin-Key, X-Api-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'AI_AUTOMATION_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (AI_AUTOMATION_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const previewQuery = String(url.searchParams.get('test_query') || '').trim();
    if (previewQuery) {
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'vi';
      const rag = await retrieveKnowledgeChunks(env.DB, previewQuery, { lang, topK: 4, minScore: 1.0 });
      return new Response(
        JSON.stringify({ success: true, test_query: previewQuery, ...rag }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const sourceDoc = url.searchParams.get('source_doc') || 'ALL';
    const q = url.searchParams.get('q') || '';
    const limit = Number(url.searchParams.get('limit') || 120);
    const result = await listKnowledgeChunksAdmin(env.DB, { sourceDoc, q, limit });

    return new Response(
      JSON.stringify({ success: true, ...result }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load AI RAG knowledge base.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'AI_AUTOMATION_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (AI_AUTOMATION_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const out = await upsertKnowledgeChunkAdmin(env.DB, {
      ...body,
      mode: 'create',
      is_custom: true,
      updated_by: auth.adminName || 'Admin',
    });

    if (!out.ok) {
      return new Response(
        JSON.stringify({ success: false, error: out.error || 'Unable to save knowledge chunk.' }),
        { status: out.statusCode || 400, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: true, chunk: out.chunk }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to create AI RAG knowledge chunk.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'AI_AUTOMATION_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (AI_AUTOMATION_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    if (!body?.id) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing knowledge chunk ID (id) for update.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const out = await upsertKnowledgeChunkAdmin(env.DB, {
      ...body,
      mode: 'update',
      updated_by: auth.adminName || 'Admin',
    });

    if (!out.ok) {
      return new Response(
        JSON.stringify({ success: false, error: out.error || 'Unable to update knowledge chunk.' }),
        { status: out.statusCode || 400, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: true, chunk: out.chunk }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to update AI RAG knowledge chunk.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'AI_AUTOMATION_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (AI_AUTOMATION_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const id = String(url.searchParams.get('id') || '').trim();
    const out = await deleteKnowledgeChunkAdmin(env.DB, id);
    if (!out.ok) {
      return new Response(
        JSON.stringify({ success: false, error: out.error || 'Unable to delete knowledge chunk.' }),
        { status: out.statusCode || 400, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: true, deleted: true, id }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to delete AI RAG knowledge chunk.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
