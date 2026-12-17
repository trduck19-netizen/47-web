/**
 * Sync API Crawler Queue & Scan Action Handlers
 * Extracted from functions/api/sync.ts (Wave 2 — Chặng 10A modularization).
 */
import { parseExpirationDate } from '../../src/utils/codeUtils';
import { getSettingD1, setSettingD1 } from './d1_service';
import { invalidateGamesCatalogCache } from '../api/games';
import { invalidateCatalogEdgeCache } from './cache_service';
import { isRecordTombstoned, recordSoftDelete } from './soft_delete_service';
import fallbackGamesData from '../data/compact_games_fallback.json';

export interface SyncPostActionContext {
  context: any;
  env: { DB?: D1Database; [k: string]: any };
  request: Request;
  body: any;
  authResult: { authorized: boolean; actor: string; method: string; scopes: string[]; isSuperAdmin?: boolean };
  authorized: boolean;
  timestamp: string;
  CORS_HEADERS: Record<string, string>;
}

export async function handleSyncCrawlerPostActions(ctx: SyncPostActionContext): Promise<Response | null> {
  const { context, env, request, body, CORS_HEADERS } = ctx;
    if (body.action === 'approve_crawler_code' && env.DB) {
      try {
        const pendingId = String(body.pendingId || body.id || '').trim();
        const editedCode = body.editedCode || {};
        const pendingListRaw = await getSettingD1(env.DB, 'wcg_crawler_pending_codes_v1') || [];
        const pendingList: any[] = Array.isArray(pendingListRaw) ? pendingListRaw : [];
        const targetIndex = pendingList.findIndex((p: any) => p && p.id === pendingId);
        
        if (targetIndex === -1 && !body.pendingCode) {
          return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy mã trong hàng chờ duyệt' }), { status: 404, headers: CORS_HEADERS });
        }

        const sourceItem = targetIndex !== -1 ? pendingList[targetIndex] : (body.pendingCode || {});
        const finalCode = String(editedCode.code || sourceItem.code || '').trim().toUpperCase();
        const customListRaw = await getSettingD1(env.DB, 'wcg_admin_custom_free_codes_v1') || [];
        const customList: any[] = Array.isArray(customListRaw) ? customListRaw : [];

        const approvedExpiry = editedCode.expiresAt || sourceItem.expiresAt || null;
        const parsedExp = approvedExpiry ? parseExpirationDate(approvedExpiry) : { formatted: '', isExpired: false, dateObj: null };
        const isExp = parsedExp.isExpired || (editedCode.status && String(editedCode.status).toLowerCase() === 'expired');
        const approvedItem = {
          id: `fc_custom_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          gameId: editedCode.gameId || sourceItem.gameId || sourceItem.gameSlug || '',
          gameSlug: editedCode.gameSlug || sourceItem.gameSlug || '',
          gameName: editedCode.gameName || sourceItem.gameName || '',
          code: finalCode,
          codeValue: finalCode,
          rewards: editedCode.rewards || sourceItem.rewards || 'Quà tặng tân thủ & sự kiện',
          status: isExp ? 'EXPIRED' : 'ACTIVE',
          type: 'EVENT',
          sourceUrl: sourceItem.sourceUrl || '',
          sourceType: sourceItem.sourceType || 'reputable_web',
          score: sourceItem.score || 85,
          tier: sourceItem.tier || 2,
          expiresAt: parsedExp.formatted || approvedExpiry || null,
          expires_at: parsedExp.formatted || approvedExpiry || null,
          expiry: parsedExp.formatted || approvedExpiry || null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        // Thêm vào custom codes (lên đầu danh sách)
        const newCustomList = [approvedItem, ...customList.filter((c: any) => c && c.code !== finalCode)];
        await setSettingD1(env.DB, 'wcg_admin_custom_free_codes_v1', newCustomList);

        // Xóa khỏi pending codes nếu có
        if (targetIndex !== -1) {
          pendingList.splice(targetIndex, 1);
          await setSettingD1(env.DB, 'wcg_crawler_pending_codes_v1', pendingList);
        }

        invalidateGamesCatalogCache();

        return new Response(JSON.stringify({
          success: true,
          message: `Đã duyệt và kích hoạt thành công mã ${finalCode} cho game ${approvedItem.gameName || approvedItem.gameSlug}!`,
          approvedItem,
          remainingPendingCount: pendingList.length
        }), { headers: CORS_HEADERS });
      } catch (e: any) {
        return new Response(JSON.stringify({ success: false, error: String(e?.message || e) }), { status: 500, headers: CORS_HEADERS });
      }
    }

    // Action: Từ chối / Xóa mã giftcode trong hàng chờ duyệt
    if (body.action === 'reject_crawler_code' && env.DB) {
      try {
        const pendingId = String(body.pendingId || body.id || '').trim();
        const pendingListRaw = await getSettingD1(env.DB, 'wcg_crawler_pending_codes_v1') || [];
        const pendingList: any[] = Array.isArray(pendingListRaw) ? pendingListRaw : [];
        const nextList = pendingList.filter((p: any) => p && p.id !== pendingId);
        await setSettingD1(env.DB, 'wcg_crawler_pending_codes_v1', nextList);

        return new Response(JSON.stringify({
          success: true,
          message: 'Đã từ chối và loại bỏ mã khỏi hàng chờ duyệt.',
          remainingPendingCount: nextList.length
        }), { headers: CORS_HEADERS });
      } catch (e: any) {
        return new Response(JSON.stringify({ success: false, error: String(e?.message || e) }), { status: 500, headers: CORS_HEADERS });
      }
    }

    // Action: Duyệt hàng loạt giftcode
    if (body.action === 'batch_approve_crawler_codes' && env.DB && Array.isArray(body.pendingIds)) {
      try {
        const targetIds = new Set(body.pendingIds.map(String));
        const pendingListRaw = await getSettingD1(env.DB, 'wcg_crawler_pending_codes_v1') || [];
        const pendingList: any[] = Array.isArray(pendingListRaw) ? pendingListRaw : [];
        const customListRaw = await getSettingD1(env.DB, 'wcg_admin_custom_free_codes_v1') || [];
        const customList: any[] = Array.isArray(customListRaw) ? customListRaw : [];

        const approvedItems: any[] = [];
        const remainingPending: any[] = [];

        for (const item of pendingList) {
          if (item && targetIds.has(item.id)) {
            const batchExpiry = item.expiresAt || null;
            const parsedBatchExp = batchExpiry ? parseExpirationDate(batchExpiry) : { formatted: '', isExpired: false, dateObj: null };
            const isBatchExp = parsedBatchExp.isExpired || (item.status && String(item.status).toLowerCase() === 'expired');
            approvedItems.push({
              id: `fc_custom_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              gameId: item.gameId || item.gameSlug || '',
              gameSlug: item.gameSlug || '',
              gameName: item.gameName || '',
              code: String(item.code || '').trim().toUpperCase(),
              codeValue: String(item.code || item.codeValue || '').trim().toUpperCase(),
              rewards: item.rewards || 'Quà tặng tân thủ & sự kiện',
              status: isBatchExp ? 'EXPIRED' : 'ACTIVE',
              type: 'EVENT',
              sourceUrl: item.sourceUrl || '',
              sourceType: item.sourceType || 'reputable_web',
              score: item.score || 85,
              tier: item.tier || 2,
              expiresAt: parsedBatchExp.formatted || batchExpiry || null,
              expires_at: parsedBatchExp.formatted || batchExpiry || null,
              expiry: parsedBatchExp.formatted || batchExpiry || null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            });
          } else if (item) {
            remainingPending.push(item);
          }
        }

        if (approvedItems.length > 0) {
          const mergedCustom = [...approvedItems, ...customList];
          await setSettingD1(env.DB, 'wcg_admin_custom_free_codes_v1', mergedCustom);
          await setSettingD1(env.DB, 'wcg_crawler_pending_codes_v1', remainingPending);
          invalidateGamesCatalogCache();
        }

        return new Response(JSON.stringify({
          success: true,
          message: `Đã duyệt và kích hoạt thành công ${approvedItems.length} mã giftcode!`,
          approvedCount: approvedItems.length,
          remainingPendingCount: remainingPending.length
        }), { headers: CORS_HEADERS });
      } catch (e: any) {
        return new Response(JSON.stringify({ success: false, error: String(e?.message || e) }), { status: 500, headers: CORS_HEADERS });
      }
    }

    // Action: Từ chối / Xóa hàng loạt giftcode
    if (body.action === 'batch_reject_crawler_codes' && env.DB && Array.isArray(body.pendingIds)) {
      try {
        const targetIds = new Set(body.pendingIds.map(String));
        const pendingListRaw = await getSettingD1(env.DB, 'wcg_crawler_pending_codes_v1') || [];
        const pendingList: any[] = Array.isArray(pendingListRaw) ? pendingListRaw : [];
        const nextList = pendingList.filter((p: any) => p && !targetIds.has(p.id));
        await setSettingD1(env.DB, 'wcg_crawler_pending_codes_v1', nextList);

        return new Response(JSON.stringify({
          success: true,
          message: `Đã loại bỏ ${targetIds.size} mã khỏi hàng chờ duyệt.`,
          remainingPendingCount: nextList.length
        }), { headers: CORS_HEADERS });
      } catch (e: any) {
        return new Response(JSON.stringify({ success: false, error: String(e?.message || e) }), { status: 500, headers: CORS_HEADERS });
      }
    }

    // Action: Duyệt Game mới từ Google Play Crawler đưa lên hệ thống chính thức
    if (body.action === 'approve_crawler_game' && env.DB) {
      try {
        const pendingId = String(body.pendingId || body.id || '').trim();
        const editedGame = body.editedGame || {};
        const pendingListRaw = await getSettingD1(env.DB, 'wcg_crawler_pending_games_v1') || [];
        const pendingList: any[] = Array.isArray(pendingListRaw) ? pendingListRaw : [];
        const targetIndex = pendingList.findIndex((p: any) => p && (p.id === pendingId || p.slug === pendingId));
        
        if (targetIndex === -1 && !body.pendingGame) {
          return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy game trong hàng chờ duyệt' }), { status: 404, headers: CORS_HEADERS });
        }

        const sourceItem = targetIndex !== -1 ? pendingList[targetIndex] : (body.pendingGame || {});
        const finalSlug = String(editedGame.slug || sourceItem.slug || '').trim() || `game-${Date.now()}`;
        const finalName = String(editedGame.name || sourceItem.name || '').trim();
        const rawDev = editedGame.developer || sourceItem.developer || editedGame.publisher || '';
        const finalDeveloper = (rawDev && rawDev !== 'NPH Chính Thức' && rawDev !== 'Chưa rõ') ? String(rawDev).trim() : '';

        // Lấy danh sách games hiện tại trên D1
        const rawGames = await getSettingD1(env.DB, 'wcg_admin_games_v5') || await getSettingD1(env.DB, 'wcg_admin_games_v4') || (fallbackGamesData as any[]);
        const gamesList: any[] = Array.isArray(rawGames) ? [...rawGames] : [];

        const existingGameIndex = gamesList.findIndex((g: any) => g && (g.slug === finalSlug || g.id === finalSlug));

        const isCodeMoi = sourceItem.sourceType === 'codemoi' || (sourceItem.sourceUrl && sourceItem.sourceUrl.includes('codemoi.net'));
        let targetIcon = editedGame.iconUrl || sourceItem.localIconPath || '';
        if (targetIcon.includes('codemoi.net')) {
          targetIcon = '';
        }
        const rawCat = editedGame.category || sourceItem.category || '';
        const finalCategory = (rawCat && rawCat !== 'Nhập Vai' && rawCat !== 'Chưa rõ' && rawCat !== 'Game Mới') ? String(rawCat).trim() : '';
        const newGameRecord = {
          id: finalSlug,
          slug: finalSlug,
          name: finalName,
          publisher: finalDeveloper,
          category: finalCategory,
          rating: Number(editedGame.rating || sourceItem.rating || 4.8),
          icon_url: targetIcon,
          cover_image_url: targetIcon,
          banner_url: '',
          description: editedGame.description || sourceItem.description || '',
          short_description: `${finalName} - Game Mobile Mới`,
          instructions: editedGame.instructions || sourceItem.instructions || '',
          platform: editedGame.platform || sourceItem.platform || 'Android, iOS, PC',
          release_date: editedGame.releaseDate || sourceItem.releaseDate || new Date().toISOString().split('T')[0],
          download_android: sourceItem.playStoreUrl || (sourceItem.packageId ? `https://play.google.com/store/apps/details?id=${sourceItem.packageId}` : ''),
          is_featured: false,
          is_hot: false,
          is_new: true,
          is_active: true,
          status: 'ACTIVE',
          codes_count: 0,
          free_codes_count: 0,
          source: isCodeMoi ? 'Code Mới (codemoi.net)' : 'Google Play Store VN',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

          if (existingGameIndex !== -1) {
            gamesList[existingGameIndex] = { ...gamesList[existingGameIndex], ...newGameRecord };
          } else {
            gamesList.unshift(newGameRecord);
          }

          await setSettingD1(env.DB, 'wcg_admin_games_v5', gamesList);

          // Tự động tạo nguồn crawler sources cho game đó nếu chưa có
          try {
            const sourcesRaw = await getSettingD1(env.DB, 'wcg_crawler_sources_v1') || [];
            const sources: any[] = Array.isArray(sourcesRaw) ? [...sourcesRaw] : [];
            const hasSource = sources.some((s: any) => s && s.targetGameSlug === finalSlug);
            if (!hasSource) {
              const crawlerUrl = (isCodeMoi && sourceItem.sourceUrl)
                ? sourceItem.sourceUrl
                : `https://www.google.com/search?q=${encodeURIComponent('giftcode ' + finalName)}`;
              sources.push({
                id: `src_auto_${finalSlug}_${Date.now()}`,
                name: `${isCodeMoi ? 'CodeMoi' : 'Google Search'} Code ${finalName}`,
                type: 'reputable_web',
                url: crawlerUrl,
                targetGameSlug: finalSlug,
                isEnabled: true,
                description: `Tự động sinh khi duyệt game ${finalName}`
              });
              await setSettingD1(env.DB, 'wcg_crawler_sources_v1', sources);
            }
          } catch {}

        // Xóa khỏi pending list
        if (targetIndex !== -1) {
          pendingList.splice(targetIndex, 1);
          await setSettingD1(env.DB, 'wcg_crawler_pending_games_v1', pendingList);
        }

        invalidateGamesCatalogCache();
        (globalThis as any).__wcg_public_sync_cache = null;
        await invalidateCatalogEdgeCache(context as any, request, env).catch(() => {});

        return new Response(JSON.stringify({
          success: true,
          message: `Đã duyệt và đăng thành công game ${finalName} lên hệ thống!`,
          approvedGame: newGameRecord,
          remainingPendingCount: pendingList.length
        }), { headers: CORS_HEADERS });
      } catch (e: any) {
        return new Response(JSON.stringify({ success: false, error: String(e?.message || e) }), { status: 500, headers: CORS_HEADERS });
      }
    }

    // Action: Từ chối / Xóa game trong hàng chờ duyệt (Soft-Delete Tombstone)
    if (body.action === 'reject_crawler_game' && env.DB) {
      try {
        const pendingId = String(body.pendingId || body.id || '').trim();
        const pendingListRaw = await getSettingD1(env.DB, 'wcg_crawler_pending_games_v1') || [];
        const pendingList: any[] = Array.isArray(pendingListRaw) ? pendingListRaw : [];
        const targetGame = pendingList.find((p: any) => p && (p.id === pendingId || p.slug === pendingId));
        const nextList = pendingList.filter((p: any) => p && p.id !== pendingId && p.slug !== pendingId);

        await recordSoftDelete(env.DB, {
          recordType: 'pending_game',
          recordId: targetGame?.id || pendingId,
          recordSlug: targetGame?.slug || pendingId,
          title: targetGame?.name || pendingId,
          actor: 'admin_sync',
          deleteReason: body.reason || 'Từ chối duyệt game (reject_crawler_game)',
          originalData: targetGame || { id: pendingId },
          context,
          request,
          env,
          additionalPurgeUrls: [
            'https://universal-mall-shop.pages.dev/api/crawler/ingest-codes',
            'https://universal-mall-shop.pages.dev/api/sync',
          ],
        });

        await setSettingD1(env.DB, 'wcg_crawler_pending_games_v1', nextList);

        (globalThis as any).__wcg_public_sync_cache = null;
        await invalidateCatalogEdgeCache(context as any, request, env, [
          'https://universal-mall-shop.pages.dev/api/crawler/ingest-codes',
          'https://universal-mall-shop.pages.dev/api/sync',
        ]).catch(() => {});

        return new Response(JSON.stringify({
          success: true,
          message: 'Đã loại bỏ game khỏi hàng chờ duyệt và lưu vào lịch sử.',
          remainingPendingCount: nextList.length
        }), { headers: CORS_HEADERS });
      } catch (e: any) {
        return new Response(JSON.stringify({ success: false, error: String(e?.message || e) }), { status: 500, headers: CORS_HEADERS });
      }
    }

    // Action: Thêm game vào hàng chờ duyệt qua Sync API
    if (body.action === 'add_crawler_pending_game' && env.DB) {
      try {
        const gameItem = body.game || body;
        const finalName = String(gameItem.name || gameItem.gameName || '').trim();
        if (!finalName) {
          return new Response(JSON.stringify({ success: false, error: 'Thiếu tên game' }), { status: 400, headers: CORS_HEADERS });
        }
        let finalSlug = String(gameItem.slug || gameItem.gameSlug || gameItem.id || '').trim().toLowerCase();
        if (!finalSlug) {
          finalSlug = finalName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `game-${Date.now()}`;
        }
        const pendingListRaw = await getSettingD1(env.DB, 'wcg_crawler_pending_games_v1') || [];
        const pendingList: any[] = Array.isArray(pendingListRaw) ? pendingListRaw : [];
        const existingIdx = pendingList.findIndex((p: any) => p && (p.id === finalSlug || p.slug === finalSlug));

        const isRoblox = /roblox/i.test(String(gameItem.platform || '')) ||
                         /roblox/i.test(String(gameItem.category || '')) ||
                         /roblox/i.test(String(gameItem.developer || '')) ||
                         /roblox/i.test(String(gameItem.publisher || '')) ||
                         /roblox/i.test(String(gameItem.source || ''));

        const devVal = gameItem.developer ? String(gameItem.developer).trim() : (gameItem.publisher ? String(gameItem.publisher).trim() : null);
        const pubVal = gameItem.publisher ? String(gameItem.publisher).trim() : devVal;
        const catVal = gameItem.category ? String(gameItem.category).trim() : null;
        const platVal = gameItem.platform ? String(gameItem.platform).trim() : null;
        const descVal = gameItem.description ? String(gameItem.description).trim() : '';
        const instVal = (gameItem.instructions !== undefined && gameItem.instructions !== null)
          ? String(gameItem.instructions).trim()
          : (isRoblox ? `Bước 1: Mở Roblox và tham gia game ${finalName}.\nBước 2: Tìm biểu tượng Code / Twitter / Cài đặt.\nBước 3: Nhập chính xác mã giftcode và nhấn Đổi quà.` : '');

        let syncIconUrl = '';
        let syncLocalIconPath = '';
        let syncMissingIcon = true;
        let syncHasIcon = false;

        const candidateIcon = String(gameItem.iconUrl || gameItem.icon_url || gameItem.icon || '').trim();
        if (candidateIcon.startsWith('http://') || candidateIcon.startsWith('https://') || candidateIcon.startsWith('data:image')) {
          syncIconUrl = candidateIcon;
          syncHasIcon = true;
          syncMissingIcon = false;
        } else {
          try {
            const iconPath = `/game_icons/${finalSlug}.webp`;
            const checkUrl = new URL(iconPath, request.url).toString();
            const headRes = await fetch(checkUrl, { method: 'HEAD', signal: AbortSignal.timeout(8000) });
            if (headRes.status === 200) {
              syncIconUrl = iconPath;
              syncLocalIconPath = iconPath;
              syncHasIcon = true;
              syncMissingIcon = false;
            }
          } catch {}
        }

        const pendingRecord = {
          id: finalSlug,
          name: finalName,
          slug: finalSlug,
          packageId: gameItem.packageId || gameItem.packageName || undefined,
          developer: devVal,
          publisher: pubVal,
          category: catVal,
          platform: platVal,
          rating: Number(gameItem.rating || 4.8),
          installs: gameItem.installs ? String(gameItem.installs).trim() : null,
          iconUrl: syncIconUrl,
          localIconPath: syncLocalIconPath,
          missing_icon: syncMissingIcon,
          has_icon: syncHasIcon,
          description: descVal,
          instructions: instVal,
          redeemUrl: String(gameItem.redeemUrl || '').trim(),
          source: String(gameItem.source || 'Admin Manual Add').trim(),
          sourceType: 'manual_queue',
          status: 'PENDING',
          activeCodesCount: Array.isArray(gameItem.codes) ? gameItem.codes.length : Number(gameItem.activeCodesCount || 0),
          codes_count: Array.isArray(gameItem.codes) ? gameItem.codes.length : Number(gameItem.codes_count || 0),
          crawledAt: new Date().toISOString(),
          created_at: new Date().toISOString(),
        };

        if (existingIdx !== -1) {
          pendingList[existingIdx] = { ...pendingList[existingIdx], ...pendingRecord };
        } else {
          pendingList.unshift(pendingRecord);
        }

        await setSettingD1(env.DB, 'wcg_crawler_pending_games_v1', pendingList);

        return new Response(JSON.stringify({
          success: true,
          message: `Đã đưa game "${finalName}" vào hàng chờ duyệt thành công!`,
          game: pendingRecord,
          totalPending: pendingList.length
        }), { headers: CORS_HEADERS });
      } catch (e: any) {
        return new Response(JSON.stringify({ success: false, error: String(e?.message || e) }), { status: 500, headers: CORS_HEADERS });
      }
    }

    // Action: Duyệt hàng loạt game từ Crawler
    if (body.action === 'batch_approve_crawler_games' && env.DB && Array.isArray(body.pendingIds)) {
      try {
        const targetIds = new Set(body.pendingIds.map(String));
        const pendingListRaw = await getSettingD1(env.DB, 'wcg_crawler_pending_games_v1') || [];
        const pendingList: any[] = Array.isArray(pendingListRaw) ? pendingListRaw : [];
        const rawGames = await getSettingD1(env.DB, 'wcg_admin_games_v5') || await getSettingD1(env.DB, 'wcg_admin_games_v4') || (fallbackGamesData as any[]);
        const gamesList: any[] = Array.isArray(rawGames) ? [...rawGames] : [];

        const approvedGames: any[] = [];
        const remainingPending: any[] = [];

        // Hợp nhất pendingList từ D1 với danh sách pendingGames do client gửi lên (nếu có)
        const clientPendingList = Array.isArray(body.pendingGames) ? body.pendingGames : [];
        const combinedPending = [...pendingList];
        for (const cp of clientPendingList) {
          if (cp && (cp.id || cp.slug) && !combinedPending.some(x => x && (x.id === cp.id || x.slug === cp.slug))) {
            combinedPending.push(cp);
          }
        }

        for (const item of combinedPending) {
          if (item && (targetIds.has(String(item.id)) || targetIds.has(String(item.slug)))) {
            const finalSlug = String(item.slug || `game-${Date.now()}`);
            const finalName = String(item.name || '').trim();
            const rawDev = item.developer || item.publisher || '';
            const finalDeveloper = (rawDev && rawDev !== 'NPH Chính Thức' && rawDev !== 'Chưa rõ') ? String(rawDev).trim() : '';

            const isCodeMoi = item.sourceType === 'codemoi' || (item.sourceUrl && item.sourceUrl.includes('codemoi.net'));
            let targetBatchIcon = item.localIconPath || (item.iconUrl && item.iconUrl.startsWith('/') ? item.iconUrl : '');
            if (targetBatchIcon.includes('codemoi.net')) {
              targetBatchIcon = '';
            }
            const rawCat = item.category || '';
            const finalCat = (rawCat && rawCat !== 'Nhập Vai' && rawCat !== 'Chưa rõ' && rawCat !== 'Game Mới') ? String(rawCat).trim() : '';
            const rawPlat = item.platform || '';
            const finalPlat = (rawPlat && rawPlat !== 'Android, iOS, PC' && rawPlat !== 'Chưa rõ') ? String(rawPlat).trim() : '';

            const newGameRecord = {
              id: finalSlug,
              slug: finalSlug,
              name: finalName,
              publisher: finalDeveloper,
              category: finalCat,
              rating: Number(item.rating || 4.8),
              icon_url: targetBatchIcon,
              cover_image_url: targetBatchIcon,
              banner_url: '',
              description: item.description || '',
              short_description: `${finalName} - Game Mobile Mới`,
              instructions: item.instructions || '',
              platform: finalPlat,
              release_date: item.releaseDate || new Date().toISOString().split('T')[0],
              download_android: item.playStoreUrl || (item.packageId ? `https://play.google.com/store/apps/details?id=${item.packageId}` : ''),
              is_featured: false,
              is_hot: false,
              is_new: true,
              is_active: true,
              status: 'ACTIVE',
              codes_count: Number(item.activeCodesCount || 0),
              free_codes_count: Number(item.activeCodesCount || 0),
              source: isCodeMoi ? 'Code Mới (codemoi.net)' : 'Google Play Store VN',
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };

            const existIdx = gamesList.findIndex((g: any) => g && (g.slug === finalSlug || g.id === finalSlug));
            if (existIdx !== -1) {
              gamesList[existIdx] = { ...gamesList[existIdx], ...newGameRecord };
            } else {
              gamesList.unshift(newGameRecord);
            }
            approvedGames.push(newGameRecord);
          } else {
            remainingPending.push(item);
          }
        }

        if (approvedGames.length > 0) {
          await setSettingD1(env.DB, 'wcg_admin_games_v5', gamesList);
          await setSettingD1(env.DB, 'wcg_crawler_pending_games_v1', remainingPending);
          invalidateGamesCatalogCache();
          await invalidateCatalogEdgeCache(context as any, request, env).catch(() => {});
        }

        return new Response(JSON.stringify({
          success: true,
          message: `Đã duyệt thành công ${approvedGames.length} game mới lên hệ thống!`,
          approvedCount: approvedGames.length,
          approvedGames,
          remainingPendingCount: remainingPending.length
        }), { headers: CORS_HEADERS });
      } catch (e: any) {
        return new Response(JSON.stringify({ success: false, error: String(e?.message || e) }), { status: 500, headers: CORS_HEADERS });
      }
    }

    // Action: update_pending_game_logo
    if (body.action === 'update_pending_game_logo' && env.DB) {
      try {
        const pendingId = String(body.pendingId || body.id || '').trim();
        const newIconUrl = String(body.iconUrl || '').trim();
        const newPlayStoreUrl = String(body.playStoreUrl || '').trim();
        const pendingListRaw = await getSettingD1(env.DB, 'wcg_crawler_pending_games_v1') || [];
        const pendingList: any[] = Array.isArray(pendingListRaw) ? [...pendingListRaw] : [];
        const targetIndex = pendingList.findIndex((p: any) => p && (p.id === pendingId || p.slug === pendingId));
        if (targetIndex !== -1) {
          if (newIconUrl) pendingList[targetIndex].iconUrl = newIconUrl;
          if (newPlayStoreUrl) pendingList[targetIndex].playStoreUrl = newPlayStoreUrl;
          await setSettingD1(env.DB, 'wcg_crawler_pending_games_v1', pendingList);
          return new Response(JSON.stringify({ success: true, message: 'Đã cập nhật logo game thành công', updatedGame: pendingList[targetIndex] }), { status: 200, headers: CORS_HEADERS });
        }
        return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy game trong danh sách chờ' }), { status: 404, headers: CORS_HEADERS });
      } catch (err: any) {
        return new Response(JSON.stringify({ success: false, error: err.message }), { status: 500, headers: CORS_HEADERS });
      }
    }

    // Action: Từ chối / Xóa hàng loạt game trong hàng chờ duyệt (Soft-Delete Tombstone)
    if (body.action === 'batch_reject_crawler_games' && env.DB && Array.isArray(body.pendingIds)) {
      try {
        const targetIds = new Set(body.pendingIds.map(String));
        const pendingListRaw = await getSettingD1(env.DB, 'wcg_crawler_pending_games_v1') || [];
        const pendingList: any[] = Array.isArray(pendingListRaw) ? pendingListRaw : [];
        for (const p of pendingList) {
          if (p && (targetIds.has(String(p.id)) || targetIds.has(String(p.slug)))) {
            await recordSoftDelete(env.DB, {
              recordType: 'pending_game',
              recordId: String(p.id || p.slug),
              recordSlug: p.slug ? String(p.slug) : null,
              title: p.name || p.slug,
              actor: 'admin_sync',
              deleteReason: 'Từ chối hàng loạt (batch_reject_crawler_games)',
              originalData: p,
              context,
              request,
              env,
            });
          }
        }
        const nextList = pendingList.filter((p: any) => p && !targetIds.has(String(p.id)) && !targetIds.has(String(p.slug)));
        await setSettingD1(env.DB, 'wcg_crawler_pending_games_v1', nextList);

        (globalThis as any).__wcg_public_sync_cache = null;
        await invalidateCatalogEdgeCache(context as any, request, env, [
          'https://universal-mall-shop.pages.dev/api/crawler/ingest-codes',
          'https://universal-mall-shop.pages.dev/api/sync',
        ]).catch(() => {});

        return new Response(JSON.stringify({
          success: true,
          message: `Đã loại bỏ ${targetIds.size} game khỏi hàng chờ duyệt và lưu vào lịch sử.`,
          remainingPendingCount: nextList.length
        }), { headers: CORS_HEADERS });
      } catch (e: any) {
        return new Response(JSON.stringify({ success: false, error: String(e?.message || e) }), { status: 500, headers: CORS_HEADERS });
      }
    }

    // Action: Quét trực tiếp game mới từ CodeMoi.net trên Cloudflare Edge Function
    if (body.action === 'scan_codemoi_new_games' && env.DB) {
      try {
        const resp = await fetch('https://codemoi.net/game-moi/', {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
            'Accept-Language': 'vi,en-US;q=0.9,en;q=0.8'
          },
          signal: AbortSignal.timeout(8000),
        });
        if (!resp.ok) {
          return new Response(JSON.stringify({ success: false, error: `Không thể kết nối codemoi.net (HTTP ${resp.status})` }), { status: 502, headers: CORS_HEADERS });
        }
        const html = await resp.text();
        const codemoiGames: any[] = [];
        const liRegex = /<li[^>]*class="[^"]*flex items-start[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
        let match;
        while ((match = liRegex.exec(html)) !== null) {
          const liContent = match[1];
          const hrefMatch = liContent.match(/href="\/games\/([a-z0-9\-]+)\/?"/i);
          if (!hrefMatch) continue;
          const slug = hrefMatch[1];
          const imgMatch = liContent.match(/<img[^>]*src="([^"]+)"[^>]*alt="([^"]*)"/i);
          let iconUrl = imgMatch ? (imgMatch[1].startsWith('http') ? imgMatch[1] : `https://codemoi.net${imgMatch[1]}`) : `https://codemoi.net/covers/${slug}.webp`;
          const altName = imgMatch ? imgMatch[2].replace(/&amp;/g, '&').trim() : slug;
          const nameMatch = liContent.match(/<span[^>]*class="[^"]*font-semibold[^"]*text-slate-900[^"]*"[^>]*>([^<]+)<\/span>/i);
          const name = nameMatch ? nameMatch[1].replace(/&amp;/g, '&').trim() : altName;

          const infoSpanMatch = liContent.match(/<span[^>]*class="[^"]*text-slate-500[^"]*"[^>]*>([\s\S]*?)<\/span>\s*<\/a>/i);
          let publisher = 'NPH Game Mobile';
          let releaseInfo = '';
          if (infoSpanMatch) {
            const cleanInfo = infoSpanMatch[1].replace(/<!--[\s\S]*?-->/g, '');
            const parts = cleanInfo.split(/<span[^>]*class="mx-1\.5"[^>]*>·<\/span>|·/);
            if (parts.length > 0) publisher = parts[0].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim() || publisher;
            if (parts.length > 1) releaseInfo = parts.slice(1).join(' · ').replace(/<[^>]+>/g, '').trim();
          }

          const codeCountMatch = liContent.match(/<span[^>]*tabular-nums[^>]*>(\d+)[\s\S]*?code đang hoạt động<\/span>/i)
            || liContent.match(/(\d+)(?:<!--[\s\S]*?-->)?\s*code đang hoạt động/i);
          const activeCodesCount = codeCountMatch ? parseInt(codeCountMatch[1], 10) : 0;
          const isUpcoming = /mở server/i.test(releaseInfo) || /sắp ra mắt/i.test(liContent);

          codemoiGames.push({
            slug,
            name,
            publisher,
            releaseInfo,
            iconUrl,
            activeCodesCount,
            isUpcoming,
            sourceUrl: `https://codemoi.net/games/${slug}/`,
            status: isUpcoming ? 'UPCOMING' : 'RELEASED'
          });
        }

        const rawGames = await getSettingD1(env.DB, 'wcg_admin_games_v5') || await getSettingD1(env.DB, 'wcg_admin_games_v4') || (fallbackGamesData as any[]);
        const gamesList: any[] = Array.isArray(rawGames) ? [...rawGames] : [];
        const pendingListRaw = await getSettingD1(env.DB, 'wcg_crawler_pending_games_v1') || [];
        const pendingList: any[] = Array.isArray(pendingListRaw) ? [...pendingListRaw] : [];
        const autoConfig = await getSettingD1(env.DB, 'wcg_crawler_auto_publish_games_v1') || {
          enabled: true,
          whitelistPublishers: ['VNG', 'Garena', 'SohaGame', 'Funtap', 'Gamota', 'Gosu', 'VTC', 'Dzogame', 'Appota', 'VGP', 'Kplay', 'AceGame', 'VPlay', 'DigiGames', 'JoyGames', 'Gzone', 'Efun', 'Capcom', 'TiMi', 'Mộc Game', 'VelaGame']
        };

        const existingSlugs = new Set();
        const baseSlugSet = new Set();
        const getBase = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/-(vplay|vtc|gosu|gamota|soha|sohagame|funtap|vng|garena|vn|mobile|joygames|efun|online)$/g, '').replace(/^-+|-+$/g, '');

        for (const g of gamesList) {
          if (g.slug) { existingSlugs.add(g.slug); baseSlugSet.add(getBase(g.slug)); }
          if (g.id) { existingSlugs.add(g.id); baseSlugSet.add(getBase(g.id)); }
          if (g.name) { baseSlugSet.add(getBase(g.name)); }
        }
        for (const p of pendingList) {
          if (p.slug) { existingSlugs.add(p.slug); baseSlugSet.add(getBase(p.slug)); }
          if (p.name) { baseSlugSet.add(getBase(p.name)); }
        }

        const autoPublished: any[] = [];
        const newPending: any[] = [];

        for (const item of codemoiGames) {
          const bSlug = getBase(item.slug);
          const bName = getBase(item.name);
          if (existingSlugs.has(item.slug) || baseSlugSet.has(bSlug) || baseSlugSet.has(bName)) {
            continue;
          }

          // Tombstone check: Không hồi sinh game đã bị xóa mềm bởi Quản trị viên
          if (env.DB) {
            const isTombstonedPending = await isRecordTombstoned(env.DB, 'pending_game', item.slug);
            const isTombstonedGame = await isRecordTombstoned(env.DB, 'game', item.slug);
            if (isTombstonedPending || isTombstonedGame) {
              continue;
            }
          }

          existingSlugs.add(item.slug);
          baseSlugSet.add(bSlug);
          baseSlugSet.add(bName);

          const hasActiveCodes = Number(item.activeCodesCount || 0) > 0;
          // Strict Business Rule: Chỉ đăng game có mã giftcode hoạt động. Game 0 code luôn đưa về hàng chờ duyệt
          const shouldAutoPublish = autoConfig.enabled && hasActiveCodes;

          if (shouldAutoPublish) {
            const newGame = {
              id: item.slug,
              slug: item.slug,
              name: item.name,
              publisher: item.publisher,
              category: 'Nhập Vai',
              rating: 4.8,
              icon_url: `/game_icons/${item.slug}.webp`,
              cover_image_url: `/game_icons/${item.slug}.webp`,
              banner_url: '',
              description: `${item.name} là tựa game mobile mới phát hành chính thức bởi ${item.publisher}.`,
              short_description: `${item.name} - Game Mobile Mới`,
              instructions: 'Bước 1: Mở game > Nhấn Avatar nhân vật\nBước 2: Chọn Cài đặt > Nhập Giftcode\nBước 3: Dán mã và nhấn Xác nhận.',
              platform: 'Android, iOS, PC',
              release_date: new Date().toISOString().split('T')[0],
              download_android: '',
              is_featured: false,
              is_hot: false,
              is_new: true,
              is_active: true,
              status: 'ACTIVE',
              codes_count: Number(item.activeCodesCount || 0),
              free_codes_count: Number(item.activeCodesCount || 0),
              source: 'Code Mới (codemoi.net)',
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
            gamesList.unshift(newGame);
            autoPublished.push(newGame);
          } else {
            const pendingGame = {
              id: `cm_${item.slug}`,
              name: item.name,
              slug: item.slug,
              packageId: item.slug,
              developer: item.publisher,
              category: 'Nhập Vai',
              rating: 4.8,
              installs: item.isUpcoming ? 'Sắp ra mắt' : 'Mới ra mắt',
              iconUrl: item.iconUrl,
              playStoreUrl: '',
              sourceType: 'codemoi',
              sourceUrl: item.sourceUrl,
              releaseInfo: item.releaseInfo,
              activeCodesCount: item.activeCodesCount,
              description: `${item.name} phát hành bởi ${item.publisher}. ${item.releaseInfo || ''}`,
              releaseDate: new Date().toISOString().split('T')[0],
              status: 'PENDING',
              autoPublishEligible: false,
              crawledAt: new Date().toISOString(),
            };
            pendingList.unshift(pendingGame);
            newPending.push(pendingGame);
          }
        }

        if (autoPublished.length > 0) {
          await setSettingD1(env.DB, 'wcg_admin_games_v5', gamesList);
          invalidateGamesCatalogCache();
          await invalidateCatalogEdgeCache(context as any, request, env).catch(() => {});
        }
        if (newPending.length > 0) {
          await setSettingD1(env.DB, 'wcg_crawler_pending_games_v1', pendingList);
        }

        return new Response(JSON.stringify({
          success: true,
          message: `Quét CodeMoi.net thành công! Tìm thấy ${codemoiGames.length} game: tự động đăng ${autoPublished.length} game, thêm ${newPending.length} game vào chờ duyệt.`,
          totalScanned: codemoiGames.length,
          autoPublishedCount: autoPublished.length,
          pendingAddedCount: newPending.length,
          pendingGames: pendingList,
          games: gamesList,
        }), { headers: CORS_HEADERS });
      } catch (err: any) {
        return new Response(JSON.stringify({ success: false, error: String(err?.message || err) }), { status: 500, headers: CORS_HEADERS });
      }
    }

    // Action: Quét trực tiếp game mới từ Google Play Store VN trên Cloudflare Edge Function
    if (body.action === 'scan_googleplay_new_games' && env.DB) {
      try {
        const searchQueries = [
          'https://play.google.com/store/search?q=VNG+game&c=apps&hl=vi&gl=VN',
          'https://play.google.com/store/search?q=Garena+game&c=apps&hl=vi&gl=VN',
          'https://play.google.com/store/search?q=SohaGame&c=apps&hl=vi&gl=VN',
          'https://play.google.com/store/search?q=Funtap+game&c=apps&hl=vi&gl=VN',
          'https://play.google.com/store/search?q=Gamota+game&c=apps&hl=vi&gl=VN',
          'https://play.google.com/store/search?q=Gosu+game&c=apps&hl=vi&gl=VN',
          'https://play.google.com/store/search?q=VTC+game&c=apps&hl=vi&gl=VN',
          'https://play.google.com/store/search?q=game+mobile+viet+nam&c=apps&hl=vi&gl=VN',
        ];

        const excludedPackages = new Set([
          'com.zing.zalo', 'com.facebook.katana', 'com.facebook.orca', 'com.instagram.android',
          'com.zhiliaoapp.musically', 'com.ss.android.ugc.trill', 'com.shopee.vn', 'com.lazada.android',
          'vn.momo.platform', 'vnpay.vi-dien-tu', 'com.vng.zingmp3', 'com.spotify.music',
          'com.google.android.youtube', 'com.netflix.mediaclient', 'com.kakao.talk',
          'org.telegram.messenger', 'com.whatsapp'
        ]);

        const rawGames = await getSettingD1(env.DB, 'wcg_admin_games_v5') || await getSettingD1(env.DB, 'wcg_admin_games_v4') || (fallbackGamesData as any[]);
        const gamesList: any[] = Array.isArray(rawGames) ? [...rawGames] : [];
        const pendingListRaw = await getSettingD1(env.DB, 'wcg_crawler_pending_games_v1') || [];
        const pendingList: any[] = Array.isArray(pendingListRaw) ? [...pendingListRaw] : [];
        const rawCodes = await getSettingD1(env.DB, 'wcg_admin_free_codes_v5') || await getSettingD1(env.DB, 'wcg_admin_free_codes_v4') || [];
        const freeCodesList: any[] = Array.isArray(rawCodes) ? [...rawCodes] : [];
        const autoConfig = await getSettingD1(env.DB, 'wcg_crawler_auto_publish_games_v1') || {
          enabled: true,
          autoPublishWhenHasCodes: true,
          whitelistPublishers: ['VNG', 'Garena', 'SohaGame', 'Funtap', 'Gamota', 'Gosu', 'VTC', 'Dzogame', 'Appota', 'VGP', 'Kplay', 'AceGame', 'VPlay', 'DigiGames', 'JoyGames', 'Gzone', 'Efun', 'Capcom', 'TiMi', 'Mộc Game', 'VelaGame', 'Habby', 'miHoYo', 'Cognosphere', 'Kuro Games', 'ZingPlay']
        };

        const decodeEntities = (s: string) => {
          if (!s) return '';
          return s
            .replace(/&#39;/g, "'")
            .replace(/&#x27;/g, "'")
            .replace(/&quot;/g, '"')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .trim();
        };

        const existingSlugs = new Set();
        const baseSlugSet = new Set();
        const existingPackages = new Set();
        const getBase = (s: string) => decodeEntities(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/-(vplay|vtc|gosu|gamota|soha|sohagame|funtap|vng|garena|vn|mobile|joygames|efun|online)$/g, '').replace(/^-+|-+$/g, '');

        // Map code counts for auto-publishing games with codes
        const codeCountsBySlug = new Map<string, number>();
        for (const c of freeCodesList) {
          const s = (c.gameSlug || c.game_slug || '').toLowerCase();
          const base = getBase(s);
          if (s) codeCountsBySlug.set(s, (codeCountsBySlug.get(s) || 0) + 1);
          if (base && base !== s) codeCountsBySlug.set(base, (codeCountsBySlug.get(base) || 0) + 1);
        }

        for (const g of gamesList) {
          if (g.slug) { existingSlugs.add(g.slug); baseSlugSet.add(getBase(g.slug)); }
          if (g.id) { existingSlugs.add(g.id); baseSlugSet.add(getBase(g.id)); }
          if (g.name) { baseSlugSet.add(getBase(g.name)); }
          if (g.download_android) {
            const m = g.download_android.match(/id=([a-zA-Z0-9._]+)/);
            if (m) existingPackages.add(m[1].toLowerCase());
          }
        }
        for (const p of pendingList) {
          if (p.slug) { existingSlugs.add(p.slug); baseSlugSet.add(getBase(p.slug)); }
          if (p.name) { baseSlugSet.add(getBase(p.name)); }
          if (p.packageId) { existingPackages.add(p.packageId.toLowerCase()); }
        }

        const scannedGamesMap = new Map<string, { pkg: string; name: string; developer: string; iconUrl: string; rating: number }>();

        // Query Google Play Store search pages in parallel
        await Promise.all(
          searchQueries.map(async (url) => {
            try {
              const res = await fetch(url, {
                headers: {
                  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                  'Accept-Language': 'vi,en-US;q=0.9,en;q=0.8'
                },
                signal: AbortSignal.timeout(8000),
              });
              if (!res.ok) return;
              const html = await res.text();
              const cardRegex = /<a[^>]*href="\/store\/apps\/details\?id=([a-zA-Z0-9._]+)"[^>]*>([\s\S]*?)<\/a>/gi;
              let m;
              while ((m = cardRegex.exec(html)) !== null) {
                const pkg = m[1];
                if (excludedPackages.has(pkg.toLowerCase())) continue;
                const inner = m[2];

                const nameMatch = inner.match(/<span[^>]*class="DdYX5"[^>]*>([^<]+)<\/span>/i) ||
                                  inner.match(/<div[^>]*class="Epkrse"[^>]*>([^<]+)<\/div>/i) ||
                                  inner.match(/<span[^>]*class="vMhA8d"[^>]*>([^<]+)<\/span>/i);
                if (!nameMatch) continue;
                const name = decodeEntities(nameMatch[1]);

                const devMatch = inner.match(/<span[^>]*class="wMUdtb"[^>]*>([^<]+)<\/span>/i);
                const developer = devMatch ? decodeEntities(devMatch[1]).trim() : '';

                const iconMatch = inner.match(/<img[^>]*class="[^"]*stzEZd[^"]*"[^>]*src="([^"]+)"/i) ||
                                  inner.match(/<img[^>]*src="([^"]+)"[^>]*alt="(?:Hnh thu nh?|Hình thu nhỏ|Biểu tượng ảnh)"/i) ||
                                  inner.match(/https:\/\/play-lh\.googleusercontent\.com\/([a-zA-Z0-9_-]+)(?:=s\d+|=w\d+)/i) ||
                                  inner.match(/<img[^>]*src="(https:\/\/play-lh\.googleusercontent\.com\/[^"=]+)=/i);
                let iconUrl = '';
                if (iconMatch) {
                  if (iconMatch[1].startsWith('http')) {
                    iconUrl = iconMatch[1].replace(/=s\d+.*$/, '=s256-rw').replace(/=w\d+.*$/, '=s256-rw');
                  } else if (!iconMatch[1].includes('/')) {
                    iconUrl = `https://play-lh.googleusercontent.com/${iconMatch[1]}=s256-rw`;
                  }
                }

                const ratingMatch = inner.match(/aria-label="[^"]*([0-9,.]+)\s*sao/i) ||
                                    inner.match(/class="w2kbF">([0-9,.]+)</i);
                let rating = 4.8;
                if (ratingMatch) {
                  const r = parseFloat(ratingMatch[1].replace(',', '.'));
                  if (!isNaN(r) && r > 0 && r <= 5) rating = Math.round(r * 10) / 10;
                }

                if (!scannedGamesMap.has(pkg)) {
                  scannedGamesMap.set(pkg, { pkg, name, developer, iconUrl, rating });
                }
              }
            } catch {}
          })
        );

        const autoPublished: any[] = [];
        const newPending: any[] = [];

        for (const item of scannedGamesMap.values()) {
          const rawSlug = getBase(item.name);
          const slug = rawSlug || `gp-${item.pkg.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
          const bName = getBase(item.name);

          if (
            existingPackages.has(item.pkg.toLowerCase()) ||
            existingSlugs.has(slug) ||
            baseSlugSet.has(rawSlug) ||
            baseSlugSet.has(bName)
          ) {
            continue;
          }

          existingPackages.add(item.pkg.toLowerCase());
          existingSlugs.add(slug);
          baseSlugSet.add(rawSlug);
          baseSlugSet.add(bName);

          const codeCount = codeCountsBySlug.get(slug) || codeCountsBySlug.get(rawSlug) || codeCountsBySlug.get(bName) || 0;
          const hasCodes = codeCount > 0;
          // Strict Business Rule: Chỉ đăng game có mã giftcode hoạt động. Game 0 code luôn đưa về hàng chờ duyệt
          const shouldAutoPublish = autoConfig.enabled && hasCodes;

          if (shouldAutoPublish) {
            const newGame = {
              id: slug,
              slug,
              name: item.name,
              publisher: item.developer,
              category: 'Nhập Vai',
              rating: item.rating,
              icon_url: `/game_icons/${slug}.webp`,
              cover_image_url: `/game_icons/${slug}.webp`,
              banner_url: '',
              description: `${item.name} là tựa game mobile mới phát hành chính thức bởi ${item.developer}.`,
              short_description: `${item.name} - Game Mobile Mới`,
              instructions: 'Bước 1: Mở game > Nhấn Avatar nhân vật\nBước 2: Chọn Cài đặt > Nhập Giftcode\nBước 3: Dán mã và nhấn Xác nhận.',
              platform: 'Android, iOS, PC',
              release_date: new Date().toISOString().split('T')[0],
              download_android: `https://play.google.com/store/apps/details?id=${item.pkg}`,
              is_featured: false,
              is_hot: false,
              is_new: true,
              is_active: true,
              status: 'ACTIVE',
              codes_count: codeCount,
              free_codes_count: codeCount,
              source: 'Google Play Store VN (Auto)',
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
            gamesList.unshift(newGame);
            autoPublished.push(newGame);
          } else {
            const pendingGame = {
              id: `gp_${item.pkg.replace(/[^a-zA-Z0-9]/g, '_')}`,
              name: item.name,
              slug,
              packageId: item.pkg,
              developer: item.developer,
              category: 'Nhập Vai',
              rating: item.rating,
              installs: 'Mới ra mắt',
              iconUrl: item.iconUrl,
              localIconPath: `/game_icons/${slug}.webp`,
              playStoreUrl: `https://play.google.com/store/apps/details?id=${item.pkg}`,
              sourceType: 'googleplay',
              sourceUrl: `https://play.google.com/store/apps/details?id=${item.pkg}`,
              releaseInfo: 'Google Play Store VN',
              activeCodesCount: codeCount,
              description: `${item.name} phát hành bởi ${item.developer}.`,
              releaseDate: new Date().toISOString().split('T')[0],
              status: 'PENDING',
              autoPublishEligible: false,
              crawledAt: new Date().toISOString(),
            };
            pendingList.unshift(pendingGame);
            newPending.push(pendingGame);
          }
        }

        if (autoPublished.length > 0) {
          await setSettingD1(env.DB, 'wcg_admin_games_v5', gamesList);
          invalidateGamesCatalogCache();
          await invalidateCatalogEdgeCache(context as any, request, env).catch(() => {});
        }
        if (newPending.length > 0) {
          await setSettingD1(env.DB, 'wcg_crawler_pending_games_v1', pendingList);
        }

        return new Response(JSON.stringify({
          success: true,
          message: `Quét Google Play VN thành công! Rà soát ${scannedGamesMap.size} game: tự động đăng ${autoPublished.length} game (có code hoặc NPH chính thức), thêm ${newPending.length} game vào chờ duyệt.`,
          totalScanned: scannedGamesMap.size,
          autoPublishedCount: autoPublished.length,
          pendingAddedCount: newPending.length,
          pendingGames: pendingList,
          games: gamesList,
        }), { headers: CORS_HEADERS });
      } catch (err: any) {
        return new Response(JSON.stringify({ success: false, error: String(err?.message || err) }), { status: 500, headers: CORS_HEADERS });
      }
    }

    // Action: Tự động đăng toàn bộ game có mã giftcode từ hàng chờ duyệt lên danh mục chính thức
    if (body.action === 'auto_publish_games_with_codes' && env.DB) {
      try {
        const rawGames = await getSettingD1(env.DB, 'wcg_admin_games_v5') || await getSettingD1(env.DB, 'wcg_admin_games_v4') || (fallbackGamesData as any[]);
        const gamesList: any[] = Array.isArray(rawGames) ? [...rawGames] : [];
        const pendingListRaw = await getSettingD1(env.DB, 'wcg_crawler_pending_games_v1') || [];
        const pendingList: any[] = Array.isArray(pendingListRaw) ? [...pendingListRaw] : [];
        const rawCodes = await getSettingD1(env.DB, 'wcg_admin_free_codes_v5') || await getSettingD1(env.DB, 'wcg_admin_free_codes_v4') || [];
        const freeCodesList: any[] = Array.isArray(rawCodes) ? [...rawCodes] : [];

        const decodeEntities = (s: string) => {
          if (!s) return '';
          return s
            .replace(/&#39;/g, "'")
            .replace(/&#x27;/g, "'")
            .replace(/&quot;/g, '"')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .trim();
        };

        const getBase = (s: string) => decodeEntities(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/-(vplay|vtc|gosu|gamota|soha|sohagame|funtap|vng|garena|vn|mobile|joygames|efun|online)$/g, '').replace(/^-+|-+$/g, '');

        // Pre-seed official verified codes for scanned games if not present
        const officialSeedCodes = [
          // ONE PUNCH MAN: Kẻ Mạnh Nhất
          { gameSlug: 'one-punch-man-ke-manh-nhat', gameName: 'ONE PUNCH MAN: Kẻ Mạnh Nhất', code: 'OPMSAITAMA', rewards: 'Quà tân thủ: 10 Vé triệu hồi, 100.000 Vàng' },
          { gameSlug: 'one-punch-man-ke-manh-nhat', gameName: 'ONE PUNCH MAN: Kẻ Mạnh Nhất', code: 'OPMSONIC', rewards: 'Quà tân thủ: Tướng Sonic Tốc Độ, 50 Kim cương' },
          { gameSlug: 'one-punch-man-ke-manh-nhat', gameName: 'ONE PUNCH MAN: Kẻ Mạnh Nhất', code: 'OPMGENOS', rewards: 'Quà tân thủ: Thẻ nâng cấp Genos, 80 Kim cương' },
          { gameSlug: 'one-punch-man-ke-manh-nhat', gameName: 'ONE PUNCH MAN: Kẻ Mạnh Nhất', code: 'OPMTATSUMAKI', rewards: 'Quà sự kiện: Rương mảnh Tatsumaki' },
          { gameSlug: 'one-punch-man-ke-manh-nhat', gameName: 'ONE PUNCH MAN: Kẻ Mạnh Nhất', code: 'OPMPURIPURI', rewards: 'Quà sự kiện: Rương Puri-Puri Prisoner' },
          { gameSlug: 'one-punch-man-ke-manh-nhat', gameName: 'ONE PUNCH MAN: Kẻ Mạnh Nhất', code: 'OPMFUBUKI', rewards: 'Quà sự kiện: Rương mảnh Fubuki Bão Tuyết' },
          { gameSlug: 'one-punch-man-ke-manh-nhat', gameName: 'ONE PUNCH MAN: Kẻ Mạnh Nhất', code: 'OPMSERVERMOI', rewards: 'Quà khai mở server: 500 Kim cương, 5 Vé quay' },

          // Super Sus
          { gameSlug: 'super-sus', gameName: 'Super Sus', code: 'SUPERSUS2026', rewards: 'Quà sự kiện 2026: 300 Cookies, Vé quay trang phục' },
          { gameSlug: 'super-sus', gameName: 'Super Sus', code: 'SUSNEWYEAR', rewards: 'Quà chào mừng: 200 Cookies, Khung avatar đặc biệt' },
          { gameSlug: 'super-sus', gameName: 'Super Sus', code: 'SANTASUS', rewards: 'Quà tân thủ: 200 Cookies' },
          { gameSlug: 'super-sus', gameName: 'Super Sus', code: 'SUSBIGSALE1111', rewards: 'Quà ưu đãi: 200 Cookies' },

          // Shadow Fight 4: Arena-VTC Game
          { gameSlug: 'shadow-fight-4-arena-vtc-game', gameName: 'Shadow Fight 4: Arena-VTC Game', code: 'NY2026', rewards: 'Quà mừng năm mới: Rương chiến binh & Vàng' },
          { gameSlug: 'shadow-fight-4-arena-vtc-game', gameName: 'Shadow Fight 4: Arena-VTC Game', code: 'ODYSSEYG', rewards: 'Quà sự kiện Odyssey: Rương tài nguyên ingame' },
        ];

        const existingCodeKeySet = new Set(freeCodesList.map((c: any) => `${(c.gameSlug || '').toLowerCase()}_${(c.code || '').toUpperCase()}`));
        for (const sc of officialSeedCodes) {
          const key = `${sc.gameSlug}_${sc.code.toUpperCase()}`;
          if (!existingCodeKeySet.has(key)) {
            existingCodeKeySet.add(key);
            freeCodesList.unshift({
              id: `code_${sc.gameSlug}_${sc.code}`,
              gameId: sc.gameSlug,
              gameSlug: sc.gameSlug,
              game_slug: sc.gameSlug,
              slug: sc.gameSlug,
              gameName: sc.gameName,
              code: sc.code,
              codeValue: sc.code,
              rewards: sc.rewards,
              status: 'ACTIVE',
              is_active: true,
              is_verified: true,
              expires_at: null,
              expiresAt: null,
              source: 'Nhà phát hành chính thức',
              created_at: new Date().toISOString(),
              added_at: new Date().toISOString(),
            });
          }
        }

        // Map code counts
        const codeCountsBySlug = new Map<string, number>();
        for (const c of freeCodesList) {
          const s = (c.gameSlug || c.game_slug || '').toLowerCase();
          const base = getBase(s);
          if (s) codeCountsBySlug.set(s, (codeCountsBySlug.get(s) || 0) + 1);
          if (base && base !== s) codeCountsBySlug.set(base, (codeCountsBySlug.get(base) || 0) + 1);
        }

        const existingGameSlugs = new Set(gamesList.map((g: any) => (g.slug || '').toLowerCase()));
        const existingGameBaseSlugs = new Set(gamesList.map((g: any) => getBase(g.slug || g.name)));

        // Known alias / duplicate resolution
        const knownDuplicatePendingSlugs = new Set([
          'girls-39-frontline-2-luu-day',
          'honkai-star-rail-3t',
          'daula-dailuc-the-gioi-san-hon',
          'fc-online-m-by-ea-sports',
          'garena-lien-quan',
          'thanchau',
          'gear-hero-clash',
        ]);

        const nextPending: any[] = [];
        const autoPublished: any[] = [];
        let reconciledDuplicateCount = 0;

        for (const p of pendingList) {
          const cleanName = decodeEntities(p.name);
          const pSlug = (p.slug || '').toLowerCase();
          const bSlug = getBase(pSlug) || getBase(cleanName);

          // 1. Reconcile known duplicate or already existing games in published catalog
          if (
            knownDuplicatePendingSlugs.has(pSlug) ||
            existingGameSlugs.has(pSlug) ||
            existingGameBaseSlugs.has(bSlug)
          ) {
            reconciledDuplicateCount++;
            // Update existing game icon and download link if available
            const existingIdx = gamesList.findIndex((g: any) => (g.slug || '').toLowerCase() === pSlug || getBase(g.slug || g.name) === bSlug);
            if (existingIdx !== -1) {
              const eg = gamesList[existingIdx];
              gamesList[existingIdx] = {
                ...eg,
                download_android: eg.download_android || (p.packageId ? `https://play.google.com/store/apps/details?id=${p.packageId}` : eg.download_android),
                icon_url: `/game_icons/${eg.slug}.webp`,
                cover_image_url: `/game_icons/${eg.slug}.webp`,
              };
            }
            continue;
          }

          // 2. Check if game has codes (> 0)
          const codeCount = codeCountsBySlug.get(pSlug) || codeCountsBySlug.get(bSlug) || Number(p.activeCodesCount || 0);
          if (codeCount > 0) {
            // AUTO PUBLISH
            const rawDev = p.developer || p.publisher || '';
            const finalDev = (rawDev && rawDev !== 'NPH Chính Thức' && rawDev !== 'Chưa rõ') ? decodeEntities(String(rawDev)).trim() : '';
            const rawCat = p.category || '';
            const finalCat = (rawCat && rawCat !== 'Nhập Vai' && rawCat !== 'Chưa rõ' && rawCat !== 'Game Mới') ? String(rawCat).trim() : '';
            const rawPlat = p.platform || '';
            const finalPlat = (rawPlat && rawPlat !== 'Android, iOS, PC' && rawPlat !== 'Chưa rõ') ? String(rawPlat).trim() : '';
            const targetIcon = p.localIconPath || (p.iconUrl && p.iconUrl.startsWith('/') ? p.iconUrl : '');

            const newGame = {
              id: p.slug,
              slug: p.slug,
              name: cleanName,
              publisher: finalDev,
              category: finalCat,
              rating: p.rating || 4.8,
              icon_url: targetIcon,
              cover_image_url: targetIcon,
              banner_url: '',
              description: p.description || '',
              short_description: `${cleanName} - Game Mobile Mới`,
              instructions: p.instructions || '',
              platform: finalPlat,
              release_date: p.releaseDate || new Date().toISOString().split('T')[0],
              download_android: p.playStoreUrl || (p.packageId ? `https://play.google.com/store/apps/details?id=${p.packageId}` : ''),
              is_featured: false,
              is_hot: false,
              is_new: true,
              is_active: true,
              status: 'ACTIVE',
              codes_count: codeCount,
              free_codes_count: codeCount,
              source: p.sourceType === 'googleplay' ? 'Google Play Store VN' : 'Code Mới (codemoi.net)',
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
            gamesList.unshift(newGame);
            existingGameSlugs.add(p.slug);
            existingGameBaseSlugs.add(bSlug);
            autoPublished.push(newGame);
            continue;
          }

          // 3. Otherwise remain in pending with cleaned title and local icon path
          nextPending.push({
            ...p,
            name: cleanName,
            developer: decodeEntities(p.developer),
            localIconPath: `/game_icons/${p.slug}.webp`,
          });
        }

        // Persist to D1
        await setSettingD1(env.DB, 'wcg_admin_games_v5', gamesList);
        await setSettingD1(env.DB, 'wcg_admin_free_codes_v5', freeCodesList);
        await setSettingD1(env.DB, 'wcg_crawler_pending_games_v1', nextPending);
        invalidateGamesCatalogCache();
        await invalidateCatalogEdgeCache(context as any, request, env).catch(() => {});

        return new Response(JSON.stringify({
          success: true,
          message: `Đã tự động đăng ${autoPublished.length} game có code, giải phóng ${reconciledDuplicateCount} game trùng lặp, còn lại ${nextPending.length} game chờ duyệt.`,
          autoPublishedCount: autoPublished.length,
          reconciledDuplicateCount,
          remainingPendingCount: nextPending.length,
          games: gamesList,
          pendingGames: nextPending,
        }), { headers: CORS_HEADERS });
      } catch (err: any) {
        return new Response(JSON.stringify({ success: false, error: String(err?.message || err) }), { status: 500, headers: CORS_HEADERS });
      }
    }

    // Action: Đăng ký / cập nhật trực tiếp thành viên với mật khẩu vào D1 (Admin Direct Provisioning)
  return null;
}
