import { getSettingD1, setSettingD1, invalidateSettingMemoryCache } from './d1_service';
import { getRealEventsHub, saveRealEventsHub } from './realEventsHub';
import { secureRandomFloat } from './secure_random';

/**
 * Pool of 90 standardized FOMO simulation display names (never uses real user account names)
 */
export const PRESET_SIMULATED_NAMES: string[] = [
  // 1. Vietnamese Full Names (30 names)
  'Nguyen Minh Tuan', 'Tran Hoang Long', 'Le Hai Dang', 'Pham Quynh Nga', 'Hoang Bao Tram',
  'Do Gia Huy', 'Vu Quoc Anh', 'Bui Duc Thang', 'Dang Thao Vy', 'Ngo Quang Khai',
  'Duong Anh Khoa', 'Ly Tan Phat', 'Phan Thanh Tung', 'Vo Hoai Nam', 'Mai Anh Tuan',
  'Trinh Khanh Linh', 'Luu Hong Son', 'Doan Nhat Minh', 'Ha Minh Tri', 'Ta Thanh Hang',
  'Nguyen Huu Dat', 'Tran Van Kien', 'Le Dinh Trong', 'Pham Ngoc Anh', 'Hoang Thuy Dung',
  'Dinh Van Manh', 'Lam Quoc Bao', 'Vuong Dinh Nam', 'Ta Quoc Cuong', 'Chau Thanh Tuyen',

  // 2. Masked Vietnamese Phone Numbers (15 numbers)
  '0984562189', '0912389472', '0978912345', '0905671234', '0934129876',
  '0868123987', '0898765432', '0967894561', '0943216789', '0923456781',
  '0778912340', '0701234568', '0834567890', '0856789123', '0812345679',

  // 3. Gamer Usernames (15 names)
  'shadow_hunter', 'pro_sniper_99', 'nobita_gaming', 'phong_ba_game', 'than_kiem_9x',
  'trum_solo_ff', 'yasuo_gank_tem', 'naruto_vietnam', 'dragon_slayer', 'kien_lua_vip',
  'sat_thu_vo_danh', 'ninja_rua_99', 'phuong_hoang_lua', 'bach_ho_kiem', 'thien_ha_de_nhat',

  // 4. Custom Gamer & Food Usernames (30 names)
  'shadowwalker', 'mem_chua_chin', 'phantom_echo', 'khoai_tay_lac', 'pixeldrift',
  'banh_bao_chay', 'frostbyte', 'meo_luoi_tam', 'voidrunner', 'ca_rot_biet_bay',
  'neonpulse', 'cu_lac_rang', 'nightraven', 'to_ong_vo_ve', 'silentstorm',
  'kem_dua_chua', 'emberflare', 'tra_sua_khong_duong', 'lunarhaze', 'vit_troi_boi_ngua',
  'ironclaw', 'gau_khong_ngu', 'quantumfall', 'chuoi_chin_cay', 'abysswhisper',
  'com_nguoi_chien', 'astralbound', 'banh_mi_pate', 'cyberphantom', 'ca_phe_den_da'
];

export interface SimulationResultItem {
  giveawayId: string;
  giveawayTitle: string;
  simulatedName: string;
  cooldownSeconds: number;
  nextReleaseAt: string;
  idleMinutes: number;
  thresholdMinutes: number;
  virtualOffsetBefore: number;
  virtualOffsetAfter: number;
  realStock: number;
  virtualAdditionConfig: number;
  virtualCurrentBefore: number;
  virtualCurrentAfter: number;
  displayRemainingBefore: number;
  displayRemainingAfter: number;
}

export interface SimulationRunReport {
  success: boolean;
  timestamp: string;
  scannedCount: number;
  simulatedCount: number;
  skippedCount: number;
  simulations: SimulationResultItem[];
  reasons: Array<{ id: string; reason: string }>;
}

/**
 * Computes default initial idle threshold: 3x the global cooldown duration, minimum 60 minutes
 */
export function calculateDefaultIdleThresholdMinutes(globalCooldownSeconds: number): number {
  const cdSec = Math.max(0, Number(globalCooldownSeconds) || 0);
  const tripleMinutes = Math.ceil((cdSec * 3) / 60);
  return Math.max(60, tripleMinutes);
}

/**
 * Core job: scans and automatically simulates claims for giveaways with global cooldown enabled
 */
export async function runGiveawaySimulation(
  db: D1Database,
  options: {
    forceEventId?: string;
    bypassCooldown?: boolean;
    bypassIdleThreshold?: boolean;
  } = {}
): Promise<SimulationRunReport> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const report: SimulationRunReport = {
    success: true,
    timestamp: nowIso,
    scannedCount: 0,
    simulatedCount: 0,
    skippedCount: 0,
    simulations: [],
    reasons: [],
  };

  try {
    const rawGiveaways = await getSettingD1<any[]>(db, 'wcg_admin_giveaways_v4', [], true);
    if (!Array.isArray(rawGiveaways) || rawGiveaways.length === 0) {
      return report;
    }

    // Filter only events with global cooldown configured (global_cooldown_seconds > 0)
    const candidates = rawGiveaways.filter((gw: any) => {
      if (!gw || !gw.id) return false;
      if (options.forceEventId && gw.id !== options.forceEventId) return false;
      return Number(gw.global_cooldown_seconds || 0) > 0;
    });

    report.scannedCount = candidates.length;

    let updatedAny = false;

    for (const gw of rawGiveaways) {
      if (!gw || !gw.id) continue;
      if (options.forceEventId && gw.id !== options.forceEventId) continue;

      const cdSec = Number(gw.global_cooldown_seconds || 0);
      if (cdSec <= 0) continue;

      // 1. Check status: must be open (never touch/simulate closed events)
      const isClosed = gw.is_active === false || gw.is_active === 0 || gw.is_active === '0' || gw.status === 'ENDED' || gw.status === 'PAUSED' || gw.status === 'CLOSED';
      if (isClosed) {
        report.skippedCount++;
        report.reasons.push({ id: gw.id, reason: 'Event is closed or paused' });
        continue;
      }

      // 2. Check pool: must have remaining codes
      const realStock = Array.isArray(gw.codes_pool)
        ? gw.codes_pool.length
        : Math.max(0, Number(gw.remaining_codes || 0));
      if (realStock <= 0) {
        report.skippedCount++;
        report.reasons.push({ id: gw.id, reason: 'Event code pool is exhausted' });
        continue;
      }

      // 3. Check per-event simulation toggle: ON by default
      const isSimulationEnabled = gw.enable_auto_simulation !== false;
      if (!isSimulationEnabled) {
        report.skippedCount++;
        report.reasons.push({ id: gw.id, reason: 'Simulation feature is disabled in admin settings' });
        continue;
      }

      // 4. Check active cooldown (prevent duplicates: do not trigger another simulation while a cooldown is running)
      if (!options.bypassCooldown && gw.last_global_claim_at) {
        const lastGlobalMs = new Date(gw.last_global_claim_at).getTime();
        if (!isNaN(lastGlobalMs)) {
          const remainingCooldownMs = (lastGlobalMs + cdSec * 1000) - nowMs;
          if (remainingCooldownMs > 0) {
            report.skippedCount++;
            report.reasons.push({
              id: gw.id,
              reason: `Currently in cooldown (${Math.ceil(remainingCooldownMs / 1000)}s remaining)`,
            });
            continue;
          }
        }
      }

      // 5. Check whether time since the latest REAL claim exceeds the idle threshold
      const configuredThreshold = Number(gw.simulation_idle_threshold_minutes);
      const thresholdMinutes = configuredThreshold > 0
        ? configuredThreshold
        : calculateDefaultIdleThresholdMinutes(cdSec);

      // Latest REAL claim timestamp: prefer last_real_claim_at, fallback to non-simulated claim_history or created_at
      let lastRealMs = 0;
      if (gw.last_real_claim_at) {
        lastRealMs = new Date(gw.last_real_claim_at).getTime();
      } else if (Array.isArray(gw.claim_history)) {
        const lastRealItem = gw.claim_history.find((c: any) => !c.is_simulated);
        if (lastRealItem && lastRealItem.claimedAt) {
          lastRealMs = new Date(lastRealItem.claimedAt).getTime();
        }
      }
      if (!lastRealMs || isNaN(lastRealMs)) {
        lastRealMs = gw.created_at ? new Date(gw.created_at).getTime() : 0;
      }

      const idleMs = nowMs - lastRealMs;
      const thresholdMs = thresholdMinutes * 60 * 1000;

      if (!options.bypassIdleThreshold && idleMs < thresholdMs) {
        const idleMins = Math.floor(idleMs / 60000);
        report.skippedCount++;
        report.reasons.push({
          id: gw.id,
          reason: `Idle threshold without real claims not yet reached (${idleMins}/${thresholdMinutes} mins)`,
        });
        continue;
      }

      // 6. ALL CONDITIONS MET: EXECUTE SIMULATION
      // 6.1 Pick 1 random name from the 90 FOMO pool, avoiding the currently displayed name
      const currentClaimerName = String(gw.last_claimer_name || '').trim();
      const eligibleNames = PRESET_SIMULATED_NAMES.filter(
        (name) => name.toLowerCase() !== currentClaimerName.toLowerCase()
      );
      const chosenPool = eligibleNames.length > 0 ? eligibleNames : PRESET_SIMULATED_NAMES;
      const simulatedName = chosenPool[Math.floor(secureRandomFloat() * chosenPool.length)];

      const offsetBefore = Number(gw.virtual_claimed_offset) || 0;
      const offsetAfter = offsetBefore + 1;

      // 6.2 Calculate displayed stock addition (FOMO Stock Addition)
      // Configured addition amount (default 20)
      const additionConfig = gw.virtual_remaining_addition !== undefined && gw.virtual_remaining_addition !== null
        ? Math.max(0, Number(gw.virtual_remaining_addition))
        : 20;

      let currentAdditionBefore = gw.virtual_remaining_current !== undefined && gw.virtual_remaining_current !== null
        ? Number(gw.virtual_remaining_current)
        : additionConfig;

      // Each simulated claim decrements the displayed count by 1 (decrementing the addition buffer by 1)
      let currentAdditionAfter = currentAdditionBefore - 1;

      // Whenever displayed stock reaches actual remaining stock (addition buffer depleted <= 0),
      // immediately replenish the buffer by additionConfig
      if (currentAdditionAfter <= 0) {
        currentAdditionAfter = additionConfig;
      }

      const displayRemainingBefore = realStock + currentAdditionBefore;
      const displayRemainingAfter = realStock + currentAdditionAfter;

      // 6.3 Update event state
      gw.last_claimer_name = simulatedName;
      gw.last_global_claim_at = nowIso;
      gw.last_simulated_claim_at = nowIso;
      gw.is_last_claim_simulated = true;
      gw.virtual_claimed_offset = offsetAfter;
      gw.virtual_remaining_addition = additionConfig;
      gw.virtual_remaining_current = currentAdditionAfter;
      gw.updated_at = nowIso;

      // 6.4 Append 1 record to claim_history flagged with is_simulated: true
      const simClaimRecord = {
        id: `sim_cl_${gw.id}_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`,
        user: simulatedName,
        email: '',
        code: '•••••••• (Simulated)',
        claimedAt: nowIso,
        is_simulated: true,
      };

      const existingHistory = Array.isArray(gw.claim_history) ? gw.claim_history : [];
      gw.claim_history = [simClaimRecord, ...existingHistory].slice(0, 100);

      // 6.5 Sync directly to D1 giveaways table
      await db.prepare(`
        UPDATE giveaways
        SET last_global_claim_at = ?,
            last_claimer_name = ?,
            virtual_claimed_offset = virtual_claimed_offset + 1,
            virtual_remaining_addition = ?,
            virtual_remaining_current = ?,
            last_simulated_claim_at = ?,
            is_last_claim_simulated = 1,
            updated_at = ?
        WHERE id = ?
      `).bind(nowIso, simulatedName, additionConfig, currentAdditionAfter, nowIso, nowIso, gw.id).run().catch((e: unknown) => {
        console.warn(`[Simulation D1 Update Error: ${gw.id}]`, e instanceof Error ? e.message : String(e));
      });

      // 6.5 Emit event to RealEventsHub for smooth toast notification display
      try {
        const hub = await getRealEventsHub({ DB: db } as any);
        if (hub) {
          hub.peakGiveawayClaimedCounts = hub.peakGiveawayClaimedCounts || {};
          const currentPeak = Number(hub.peakGiveawayClaimedCounts[gw.id] || 0);
          hub.peakGiveawayClaimedCounts[gw.id] = Math.max(currentPeak, (Number(gw.claimed_codes) || 0) + offsetAfter);

          const simEvt = {
            id: `evt_sim_gw_${gw.id}_${Date.now()}`,
            type: 'CLAIM_GIVEAWAY',
            title: 'Gift Claimed Successfully',
            giveawayId: gw.id,
            giveawayTitle: gw.title,
            userName: simulatedName,
            message: `${simulatedName} just claimed giftcode ${gw.title}`,
            timeAgo: 'just now',
            timestamp: nowMs,
            scheduledFireTime: nowMs,
            isRealUser: false,
            isSimulated: true,
          };
          hub.events = [simEvt, ...(hub.events || [])].slice(0, 20);
          await saveRealEventsHub({ DB: db } as any, hub);
        }
      } catch (err: any) {
        console.warn('[Simulation Hub Update Warning]', err?.message);
      }

      report.simulatedCount++;
      report.simulations.push({
        giveawayId: gw.id,
        giveawayTitle: gw.title,
        simulatedName,
        cooldownSeconds: cdSec,
        nextReleaseAt: new Date(nowMs + cdSec * 1000).toISOString(),
        idleMinutes: Math.floor(idleMs / 60000),
        thresholdMinutes,
        virtualOffsetBefore: offsetBefore,
        virtualOffsetAfter: offsetAfter,
        realStock,
        virtualAdditionConfig: additionConfig,
        virtualCurrentBefore: currentAdditionBefore,
        virtualCurrentAfter: currentAdditionAfter,
        displayRemainingBefore,
        displayRemainingAfter,
      });

      updatedAny = true;
    }

    if (updatedAny) {
      await setSettingD1(db, 'wcg_admin_giveaways_v4', rawGiveaways).catch(() => {});
      invalidateSettingMemoryCache('wcg_admin_giveaways_v4');
      invalidateSettingMemoryCache('wcg_master_state_v4');
      await setSettingD1(db, 'wcg_last_giveaway_simulation_run', nowIso).catch(() => {});
    }

    return report;
  } catch (err: any) {
    report.success = false;
    (report as any).error = String(err?.message || err);
    return report;
  }
}
