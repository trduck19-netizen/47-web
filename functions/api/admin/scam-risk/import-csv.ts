import { verifyAdminAuth } from '../../../services/mission_service';
import {
  enqueueScamRiskJob,
  importScamCsvBatch,
  isPepperSaltConfigured,
  ScamRiskConfigError,
  ScamSyncQueueMessage,
} from '../../../services/scam_risk_service';

interface Env {
  DB: D1Database;
  PEPPER_SALT?: string;
  SCAM_SYNC_QUEUE?: Queue<ScamSyncQueueMessage>;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'SCAM_RISK_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (SCAM_RISK_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const reqUrl = new URL(request.url);
    let autoQueue = reqUrl.searchParams.get('auto_queue') !== '0';
    let fullSnapshotSync = reqUrl.searchParams.get('full_snapshot_sync') === '1';
    let csvText = '';
    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('file');
      const textField = form.get('csv_text');
      if (file && typeof (file as any).text === 'function') {
        csvText = await (file as any).text();
      } else if (typeof textField === 'string') {
        csvText = textField;
      }
      if (String(form.get('auto_queue') || '') === '0' || String(form.get('auto_queue') || '') === 'false') {
        autoQueue = false;
      }
      if (String(form.get('full_snapshot_sync') || '') === '1' || String(form.get('full_snapshot_sync') || '') === 'true') {
        fullSnapshotSync = true;
      }
    } else if (contentType.includes('text/csv') || contentType.includes('text/plain')) {
      csvText = await request.text();
    } else {
      const body = (await request.json().catch(() => ({}))) as any;
      csvText = String(body?.csv_text || body?.csv || '');
      if (body?.auto_queue === false) autoQueue = false;
      if (body?.full_snapshot_sync === true) fullSnapshotSync = true;
    }

    const summary = await importScamCsvBatch({
      db: env.DB,
      env,
      csvText,
      actorId: auth.adminId || null,
      actorName: auth.adminName || 'Admin',
      fullSnapshotSync,
    });

    let queueDispatch: { queued: boolean; mode: string } = { queued: false, mode: 'skipped' };
    let queueBatchesDispatched = 0;
    if (autoQueue && summary.affected_hashes.length > 0) {
      for (let i = 0; i < summary.affected_hashes.length; i += 200) {
        const hashChunk = summary.affected_hashes.slice(i, i + 200);
        const dispatchRes = await enqueueScamRiskJob(env, {
          type: 'RECOMPUTE_AFTER_CSV',
          sourceKey: 'CSV_IMPORT_SYNC',
          affectedHashes: hashChunk,
          syncRunId: summary.sync_run_id,
          actorId: auth.adminId || null,
          actorName: auth.adminName || 'Admin',
        });
        if (dispatchRes.queued) {
          queueBatchesDispatched += 1;
          queueDispatch = dispatchRes;
        }
      }
    }

    const { affected_hashes: _omitHashes, ...publicSummary } = summary;
    return new Response(
      JSON.stringify({
        success: true,
        pepper_salt_configured: isPepperSaltConfigured(env),
        queue_dispatched: queueDispatch.queued,
        queue_mode: queueDispatch.mode,
        queue_batches_dispatched: queueBatchesDispatched,
        affected_hashes_count: summary.affected_hashes.length,
        ...publicSummary,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof ScamRiskConfigError) {
      return new Response(
        JSON.stringify({ success: false, error: err.message, code: err.code }),
        { status: err.httpStatus, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to import scam risk CSV data.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
