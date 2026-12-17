/**
 * Automated Test Suite for Dot 2:
 * - AI CSKH 24/7 + Admin Copilot (BUYER_ADMIN / SELLER_ADMIN)
 * - AI Auto-Approve Shop Products (Rule Engine + Gemini JSON)
 * - Rule 8, Rule 9, Rule 10, Rule 12 compliance checks
 */

import fs from 'fs';
import path from 'path';
import {
  evaluateSellerProductWithAi,
  generateSupportAiSuggestion,
  handleSupportChatAi,
  hasGeminiKeyConfigured,
  recordDeterministicRejectIfNeeded,
  recordLayer1ProductPassForActiveShop,
  runDeterministicProductRules,
  saveAiAutomationConfig,
} from '../../functions/services/gemini_ai_service';
import { hasScope } from '../../functions/services/mission_service';
import { resolveSellerProductStockCount } from '../../src/config/sellerIndustries';

interface CheckResult {
  name: string;
  pass: boolean;
  actual: unknown;
  expected: unknown;
}

function createMockAiD1() {
  const state: Record<string, any> = {
    settings: new Map<string, string>(),
    products: new Map<string, any>(),
    sellers: new Map<string, any>(),
    members: new Map<string, any>(),
    sellerOrders: [] as any[],
    conversations: new Map<string, any>(),
    messages: [] as any[],
    aiLogs: [] as any[],
    auditLogs: [] as any[],
    nextMsgId: 100,
  };

  const makeStmt = (sql: string, bound: any[] = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    const runImpl = async () => {
      if (/INSERT INTO system_settings/i.test(q)) {
        state.settings.set(String(bound[0]), String(bound[1]));
      } else if (/INSERT INTO ai_automation_logs/i.test(q)) {
        state.aiLogs.push({
          id: bound[0],
          module: bound[1],
          target_id: bound[2],
          actor_id: bound[3],
          model: bound[4],
          score: bound[5],
          decision: bound[6],
          escalated: bound[7],
          summary_vi: bound[8],
          summary_en: bound[9],
          policy_flags: bound[10],
          latency_ms: bound[11],
          created_at: bound[12],
        });
      } else if (/UPDATE seller_products SET status = 'APPROVED'/i.test(q)) {
        const prod = state.products.get(String(bound[1]));
        if (prod) {
          prod.status = 'APPROVED';
          prod.reject_reason = null;
          prod.updated_at = bound[0];
        }
      } else if (/UPDATE seller_products SET status = 'REJECTED'/i.test(q)) {
        const prod = state.products.get(String(bound[2]));
        if (prod) {
          prod.status = 'REJECTED';
          prod.reject_reason = bound[0];
          prod.updated_at = bound[1];
        }
      } else if (/INSERT INTO chat_messages/i.test(q)) {
        const id = ++state.nextMsgId;
        state.messages.push({
          id,
          conversation_id: bound[0],
          client_msg_id: bound[1],
          sender_member_id: bound[2],
          sender_role: bound[3],
          sender_display_name: bound[4],
          message_type: bound[5] || 'TEXT',
          body: bound[6],
          metadata_json: bound[7],
          is_hidden: 0,
          created_at: bound[8] || new Date().toISOString(),
        });
        return { success: true, meta: { changes: 1, last_row_id: id } };
      } else if (/UPDATE chat_conversations SET admin_unread_count = 0/i.test(q)) {
        const conv = state.conversations.get(String(bound[1]));
        if (conv) conv.admin_unread_count = 0;
      } else if (/UPDATE chat_conversations SET last_message_id/i.test(q)) {
        const conv = state.conversations.get(String(bound[bound.length - 1]));
        if (conv) {
          conv.last_message_id = bound[0];
          conv.last_message_preview = bound[1];
        }
      }
      return { success: true, meta: { changes: 1 } };
    };

    const firstImpl = async () => {
      if (/FROM sqlite_master/i.test(q)) {
        return { ok: 1 };
      }
      if (/SELECT value FROM system_settings WHERE key = \?/i.test(q)) {
        const v = state.settings.get(String(bound[0]));
        return v !== undefined ? { value: v } : null;
      }
      if (/FROM seller_products sp JOIN sellers s ON sp\.seller_id = s\.id WHERE sp\.id = \?/i.test(q)) {
        if (/\bs\.trust_score\b/i.test(q)) {
          throw new Error('D1_ERROR: no such column: s.trust_score: SQLITE_ERROR');
        }
        const prod = state.products.get(String(bound[0]));
        if (!prod) return null;
        const seller = state.sellers.get(prod.seller_id) || { name: 'Test Shop', status: 'TRIAL', reputation_score: 75 };
        return { ...prod, seller_name: seller.name, seller_status: seller.status, seller_reputation_score: seller.reputation_score ?? 75 };
      }
      if (/SELECT COUNT\(\*\) as c FROM seller_products/i.test(q)) {
        let count = 0;
        for (const p of state.products.values()) {
          if (p.seller_id === bound[0] && p.name.toLowerCase().trim() === String(bound[1]).toLowerCase().trim() && p.id !== bound[2]) {
            count++;
          }
        }
        return { c: count };
      }
      if (/FROM chat_conversations c .* WHERE c\.id = \?/i.test(q) || /SELECT .* FROM chat_conversations WHERE id = \?/i.test(q)) {
        const c = state.conversations.get(String(bound[0]));
        return c || null;
      }
      if (/SELECT id, created_at FROM chat_messages WHERE conversation_id = \? AND sender_role = 'ADMIN' AND sender_member_id != \?/i.test(q)) {
        const filtered = state.messages
          .filter((m: any) => m.conversation_id === bound[0] && m.sender_role === 'ADMIN' && m.sender_member_id !== bound[1])
          .sort((a: any, b: any) => b.id - a.id);
        return filtered[0] || null;
      }
      if (/SELECT id, username, display_name, balance, trust_score, status FROM members WHERE id = \?/i.test(q)) {
        return state.members.get(String(bound[0])) || null;
      }
      if (/SELECT id FROM chat_messages WHERE conversation_id = \? AND client_msg_id = \?/i.test(q)) {
        return null;
      }
      return null;
    };

    const allImpl = async () => {
      if (/SELECT \* FROM ai_automation_logs/i.test(q)) {
        return { results: state.aiLogs.slice().reverse() };
      }
      if (/FROM chat_messages WHERE conversation_id = \?/i.test(q)) {
        return {
          results: state.messages
            .filter((m: any) => m.conversation_id === bound[0] && m.is_hidden === 0)
            .slice()
            .reverse(),
        };
      }
      if (/FROM seller_orders so/i.test(q)) {
        return { results: state.sellerOrders.filter((o: any) => o.buyer_member_id === bound[0]) };
      }
      return { results: [] };
    };

    return {
      bind: (...args: any[]) => makeStmt(sql, args),
      run: runImpl,
      first: firstImpl,
      all: allImpl,
    };
  };

  const db: any = {
    state,
    prepare: (sql: string) => makeStmt(sql, []),
    batch: async (stmts: any[]) => Promise.all(stmts.map((s) => s.run())),
  };
  return db;
}

async function run() {
  const results: CheckResult[] = [];
  const check = (name: string, actual: unknown, expected: unknown) => {
    results.push({ name, pass: JSON.stringify(actual) === JSON.stringify(expected), actual, expected });
  };

  // 1. Static architecture & compliance checks (Rule 8, 9, 10, 12, D1)
  const d1Src = fs.readFileSync(path.join(process.cwd(), 'functions', 'services', 'd1_service.ts'), 'utf8');
  const migScript = fs.readFileSync(path.join(process.cwd(), 'scripts', 'verify-and-apply-d1-migrations.mjs'), 'utf8');
  const apiKeysSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'admin', 'modules', 'ApiKeysModule.tsx'), 'utf8');
  const sellerModSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'admin', 'modules', 'SellerModerationModule.tsx'), 'utf8');
  const msgModSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'admin', 'modules', 'MessagesModule.tsx'), 'utf8');
  const viJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'src', 'locales', 'vi.json'), 'utf8'));
  const enJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'src', 'locales', 'en.json'), 'utf8'));

  check('Migration 0068_ai_automation_v1 registered in d1_service.ts', d1Src.includes('0068_ai_automation_v1') && d1Src.includes('ai_automation_logs'), true);
  check('Migration 0068_ai_automation_v1 registered in verify-and-apply-d1-migrations.mjs', migScript.includes('0068_ai_automation_v1') && migScript.includes('ai_automation_logs'), true);
  check('Rule 8: AI_AUTOMATION_MANAGE granted in mission_service.hasScope()', hasScope('AI_AUTOMATION_MANAGE', 'AI_AUTOMATION_MANAGE') && hasScope('ADMIN_FULL', 'AI_AUTOMATION_MANAGE'), true);
  check('Rule 8: AI_AUTOMATION_MANAGE registered in ApiKeysModule.tsx', apiKeysSrc.includes("id: 'AI_AUTOMATION_MANAGE'"), true);
  check('Rule 9: SellerModerationModule AI logs table uses table-fixed w-full', sellerModSrc.includes('aiAutomation.modLogsTitle') && sellerModSrc.includes('table-fixed w-full'), true);
  check('MessagesModule exposes AI CSKH 24/7 bar & Copilot draft button', msgModSrc.includes('aiAutomation.cskhBarTitle') && msgModSrc.includes('aiAutomation.cskhDraftBtn'), true);

  const viAiKeys = Object.keys(viJson.aiAutomation || {}).sort();
  const enAiKeys = Object.keys(enJson.aiAutomation || {}).sort();
  check('Rule 12: aiAutomation locale keys 100% symmetrical VI <-> EN', JSON.stringify(viAiKeys) === JSON.stringify(enAiKeys) && viAiKeys.length >= 20, true);

  // 2. Secret detection & key readiness
  check('hasGeminiKeyConfigured false when env empty', hasGeminiKeyConfigured({}), false);
  check('hasGeminiKeyConfigured true when GEMINI_API_KEY set', hasGeminiKeyConfigured({ GEMINI_API_KEY: 'sample_test_key' }), true);

  // 3. Layer 1 Deterministic Rules
  const lureRes = runDeterministicProductRules({ name: 'Acc VIP', description: 'Inbox Zalo \u0111\u1ec3 chuy\u1ec3n kho\u1ea3n ngo\u00e0i kh\u00f4ng qua s\u00e0n', priceCore: 50000 });
  check('Rule Engine blocks off-platform Telegram/Zalo lure', lureRes.hardReject && lureRes.flags.includes('OFF_PLATFORM_LURE'), true);

  const malwareRes = runDeterministicProductRules({ name: 'Tool hack tai khoan & keylogger', description: 'Test', priceCore: 10000 });
  check('Rule Engine blocks prohibited hacking/malware keywords', malwareRes.hardReject && malwareRes.flags.includes('PHISHING_CREDENTIAL'), true);

  const badPriceRes = runDeterministicProductRules({ name: 'Clean item', description: 'Valid item', priceCore: 0 });
  check('Rule Engine blocks invalid price <= 0', badPriceRes.hardReject && badPriceRes.flags.includes('INVALID_PRICE_BOUNDS'), true);

  const cleanRuleRes = runDeterministicProductRules({ name: 'Th\u1ebb Garena 50K', description: 'Giao m\u00e3 t\u1ef1 \u0111\u1ed9ng ch\u00ednh h\u00e3ng 0 gi\u00e2y', priceCore: 50000 });
  check('Rule Engine passes clean product listing', cleanRuleRes.passed && !cleanRuleRes.hardReject, true);

  // 4. Mock D1 + Gemini evaluateSellerProductWithAi
  const db = createMockAiD1();
  db.state.sellers.set('sel_1', { id: 'sel_1', name: 'Clean Shop', status: 'TRIAL', trust_score: 82 });
  db.state.products.set('prod_clean', {
    id: 'prod_clean',
    seller_id: 'sel_1',
    name: 'Th\u1ebb Zing 20.000\u0111',
    category_name: 'Th\u1ebb Game',
    product_type: 'digital',
    fulfillment_mode: 'AUTO_VAULT',
    price_core: 20000,
    warranty_hours: 48,
    description: 'Th\u1ebb Zing ch\u00ednh h\u00e3ng giao t\u1ef1 \u0111\u1ed9ng t\u1ee9c th\u00ec 0 gi\u00e2y.',
    status: 'PENDING_REVIEW',
  });

  // 4a. Without GEMINI_API_KEY -> graceful PENDING_REVIEW fallback
  const unconfProdRes = await evaluateSellerProductWithAi({
    env: { DB: db },
    productId: 'prod_clean',
    applyDecision: true,
  });
  check(
    'Unconfigured GEMINI_API_KEY holds clean product in PENDING_REVIEW safely',
    unconfProdRes?.final_status === 'PENDING_REVIEW' && unconfProdRes?.changed === false && unconfProdRes?.gemini_configured === false,
    true
  );

  // 4b. With mock Gemini returning high score 95 -> Auto APPROVED
  const approvedProdRes = await evaluateSellerProductWithAi({
    env: { DB: db, GEMINI_API_KEY: 'mock_key_value' },
    productId: 'prod_clean',
    applyDecision: true,
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      decision: 'APPROVE',
                      safety_score: 95,
                      reason_vi: 'S\u1ea3n ph\u1ea9m th\u1ebb game h\u1ee3p l\u1ec7, m\u00f4 t\u1ea3 minh b\u1ea1ch.',
                      reason_en: 'Valid digital game card listing with clear details.',
                      policy_flags: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )) as any,
  });
  check(
    'Mock Gemini safety_score 95 auto-approves product to APPROVED',
    approvedProdRes?.final_status === 'APPROVED' && approvedProdRes?.changed === true && db.state.products.get('prod_clean')?.status === 'APPROVED',
    true
  );

  // 4c. Borderline score 62 stays PENDING_REVIEW
  db.state.products.set('prod_border', {
    id: 'prod_border',
    seller_id: 'sel_1',
    name: 'G\u00f3i d\u1ecbch v\u1ee5 \u0111\u1eb7c bi\u1ec7t',
    category_name: 'Ti\u1ec7n \u00edch',
    product_type: 'digital',
    fulfillment_mode: 'MANUAL_SERVICE',
    price_core: 150000,
    warranty_hours: 24,
    description: 'H\u1ed7 tr\u1ee3 k\u00edch ho\u1ea1t th\u1ee7 c\u00f4ng trong khung gi\u1edd h\u00e0nh ch\u00ednh.',
    status: 'PENDING_REVIEW',
  });
  const borderlineRes = await evaluateSellerProductWithAi({
    env: { DB: db, GEMINI_API_KEY: 'mock_key_value' },
    productId: 'prod_border',
    applyDecision: true,
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      decision: 'MANUAL',
                      safety_score: 62,
                      reason_vi: 'C\u1ea7n Admin ki\u1ec3m tra chi ti\u1ebft \u0111i\u1ec1u ki\u1ec7n k\u00edch ho\u1ea1t.',
                      reason_en: 'Requires manual Admin verification of manual fulfillment.',
                      policy_flags: ['MANUAL_VERIFICATION'],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )) as any,
  });
  check('Mock Gemini score 62 keeps borderline product in PENDING_REVIEW', borderlineRes?.final_status === 'PENDING_REVIEW', true);

  // 5. Mock D1 + Gemini AI CSKH (Auto-reply vs Escalation vs Human Admin Yield)
  db.state.members.set('buyer_1', { id: 'buyer_1', username: 'b1', display_name: 'Buyer One', balance: 50000, trust_score: 85, status: 'ACTIVE' });
  db.state.sellerOrders.push({
    order_code: 'ORD-QR-S-999',
    parent_order_code: 'CGM-P-999',
    buyer_member_id: 'buyer_1',
    product_name: 'Garena 50K',
    price_core: 50000,
    status: 'PENDING_PAYMENT',
    payment_channel: 'DIRECT_SEPAY',
    has_delivered_code: 0,
    created_at: new Date().toISOString(),
  });
  db.state.conversations.set('conv_ba_1', {
    id: 'conv_ba_1',
    channel_type: 'BUYER_ADMIN',
    buyer_member_id: 'buyer_1',
    seller_id: null,
    status: 'OPEN',
    admin_unread_count: 1,
    buyer_unread_count: 0,
  });
  db.state.messages.push({
    id: 1,
    conversation_id: 'conv_ba_1',
    sender_role: 'BUYER',
    sender_member_id: 'buyer_1',
    sender_display_name: 'Buyer One',
    body: '\u0110\u01a1n CGM-P-999 c\u1ee7a m\u00ecnh \u0111ang \u1edf tr\u1ea1ng th\u00e1i n\u00e0o \u1ea1?',
    is_hidden: 0,
    created_at: new Date().toISOString(),
  });

  // 5a. Draft fallback when unconfigured
  const unconfDraft = await generateSupportAiSuggestion({ env: { DB: db }, conversationId: 'conv_ba_1' });
  check('Unconfigured GEMINI_API_KEY still generates safe order-grounded fallback draft', !unconfDraft.gemini_configured && unconfDraft.reply.includes('ORD-QR-S-999'), true);

  // 5b. High confidence Gemini CSKH auto-reply
  const autoReplyRes = await handleSupportChatAi({
    env: { DB: db, GEMINI_API_KEY: 'mock_key_value' },
    conversationId: 'conv_ba_1',
    triggerRole: 'BUYER',
    triggerMessageId: 1,
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      reply: '\u0110\u01a1n ORD-QR-S-999 c\u1ee7a b\u1ea1n hi\u1ec7n \u0111ang ch\u1edd thanh to\u00e1n QR (hi\u1ec7u l\u1ef1c 15 ph\u00fat). Ngay sau khi chuy\u1ec3n kho\u1ea3n, m\u00e3 s\u1ebd giao t\u1ef1 \u0111\u1ed9ng 0 gi\u00e2y.',
                      confidence: 92,
                      intent: 'ORDER_STATUS',
                      escalate: false,
                      escalation_reason: '',
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )) as any,
  });
  check(
    'AI CSKH auto-replies when confidence >= 75% and clears admin unread badge',
    autoReplyRes.action === 'AUTO_REPLIED' &&
      db.state.conversations.get('conv_ba_1').admin_unread_count === 0 &&
      db.state.messages.some((m: any) => String(m.body).includes('[AI Assistant]')),
    true
  );

  // 5c. Refund/Dispute escalates cleanly instead of promising refunds
  db.state.conversations.get('conv_ba_1').admin_unread_count = 1;
  const escRes = await handleSupportChatAi({
    env: { DB: db, GEMINI_API_KEY: 'mock_key_value' },
    conversationId: 'conv_ba_1',
    triggerRole: 'BUYER',
    triggerMessageId: 2,
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      reply: 'Y\u00eau c\u1ea7u ho\u00e0n ti\u1ec1n \u0111\u00e3 \u0111\u01b0\u1ee3c chuy\u1ec3n Qu\u1ea3n tr\u1ecb vi\u00ean.',
                      confidence: 55,
                      intent: 'DISPUTE_REFUND',
                      escalate: true,
                      escalation_reason: 'Buyer requests refund',
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )) as any,
  });
  check(
    'AI CSKH escalates dispute/refund intent to human Admin without lowering unread count',
    escRes.action === 'ESCALATED' && db.state.conversations.get('conv_ba_1').admin_unread_count === 1,
    true
  );

  // 5d. Yields to recent human Admin message (< 10 min)
  db.state.messages.push({
    id: 99,
    conversation_id: 'conv_ba_1',
    sender_role: 'ADMIN',
    sender_member_id: 'usr_real_admin',
    sender_display_name: 'Admin',
    body: 'Ch\u00e0o b\u1ea1n, Admin \u0111ang ki\u1ec3m tra tr\u1ef1c ti\u1ebfp r\u1ed3i nh\u00e9.',
    is_hidden: 0,
    created_at: new Date().toISOString(),
  });
  const yieldRes = await handleSupportChatAi({
    env: { DB: db, GEMINI_API_KEY: 'mock_key_value' },
    conversationId: 'conv_ba_1',
    triggerRole: 'BUYER',
    triggerMessageId: 3,
  });
  check('AI CSKH yields (SKIPPED) when human Admin replied within 10 minutes', yieldRes.action === 'SKIPPED', true);

  // 6. Save config clamping
  const savedCfg = await saveAiAutomationConfig(db, { product_auto_approve_score: 90, product_auto_reject_score: 20 }, 'TestAdmin');
  check('saveAiAutomationConfig persists clamped thresholds cleanly', savedCfg.product_auto_approve_score === 90 && savedCfg.product_auto_reject_score === 20, true);

  // 7. Layer 1 Facebook / FB / Messenger off-platform lure + ACTIVE product pre-check guard + Telegram transparency + Seller UI fixes
  const fbRule = runDeterministicProductRules({
    name: 'Th\u1ebb Garena VIP',
    description: 'Nh\u1eafn Messenger m.me/shopabc ho\u1eb7c ib fb gi\u00e1 \u01b0u \u0111\u00e3i',
    priceCore: 50000,
    productType: 'digital',
  });
  check('Rule Engine blocks Facebook / FB / Messenger off-platform lure', fbRule.hardReject && fbRule.flags.includes('OFF_PLATFORM_LURE'), true);

  const tgTitleRule = runDeterministicProductRules({
    name: 'Test AI Mod Telegram',
    description: 'Giftcode d\u00f9ng th\u1eed b\u00ecnh th\u01b0\u1eddng',
    priceCore: 99,
    productType: 'digital',
  });
  check('Rule Engine catches standalone Telegram keyword in product title', tgTitleRule.hardReject && tgTitleRule.flags.includes('OFF_PLATFORM_LURE'), true);

  const preLogCountBefore = db.state.aiLogs.length;
  const activeGuardRes = await recordDeterministicRejectIfNeeded({
    db,
    productId: 'sprod_active_tg_test',
    sellerId: 'sel_active_1',
    name: 'Test AI Mod Telegram',
    description: 'Li\u00ean h\u1ec7 Telegram @test123 \u0111\u1ec3 mua',
    priceCore: 99,
    productType: 'digital',
  });
  check(
    'recordDeterministicRejectIfNeeded writes REJECTED row into ai_automation_logs synchronously',
    activeGuardRes.rejected === true &&
      db.state.aiLogs.length === preLogCountBefore + 1 &&
      db.state.aiLogs[db.state.aiLogs.length - 1].target_id === 'sprod_active_tg_test' &&
      db.state.aiLogs[db.state.aiLogs.length - 1].decision === 'REJECTED',
    true
  );

  check(
    'AI CSKH escalation surfaces explicit TG_UNCONFIGURED status when Telegram bot token/chat_id missing',
    (escRes as any).telegram_sent === false && String((escRes as any).telegram_status || '').includes('TG_UNCONFIGURED'),
    true
  );

  const sellerIndexSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/seller/products/index.ts'), 'utf8');
  const sellerPutSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/seller/products/[id].ts'), 'utf8');
  const tgSvcSrc = fs.readFileSync(path.join(process.cwd(), 'functions/services/telegram_service.ts'), 'utf8');
  const sellerCenterSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/seller/SellerCenterView.tsx'), 'utf8');
  const sellerModFilterSrc = fs.readFileSync(path.join(process.cwd(), 'src/admin/modules/SellerModerationModule.tsx'), 'utf8');

  check(
    'POST & PUT /api/seller/products enforce Layer 1 Rule Engine before initial APPROVED',
    sellerIndexSrc.includes('runDeterministicProductRules') &&
      sellerIndexSrc.includes('recordDeterministicRejectIfNeeded') &&
      sellerPutSrc.includes('runDeterministicProductRules') &&
      sellerPutSrc.includes('recordDeterministicRejectIfNeeded'),
    true
  );
  check(
    'telegram_service.ts contains zero hardcoded DEFAULT_OWNER_CHAT_ID',
    !tgSvcSrc.includes('DEFAULT_OWNER_CHAT_ID') && !/chatId\s*=.*['"]\d{8,12}['"]/.test(tgSvcSrc),
    true
  );
  check(
    'SellerCenterView replaces window.confirm on product delete with in-app pendingDeleteProduct modal',
    !sellerCenterSrc.includes("window.confirm(t('sellerCenter.confirmDeleteProduct'") &&
      sellerCenterSrc.includes('pendingDeleteProduct') &&
      sellerCenterSrc.includes('confirmDeleteProduct'),
    true
  );
  check(
    'SellerModerationModule defaults product filter to All and renders backend status counts',
    sellerModFilterSrc.includes("useState<string>('')") && sellerModFilterSrc.includes('productStatusCounts.pending_review'),
    true
  );

  // 8. Layer 1 APPROVED logging + operational ADMIN scope + stock parity + chat ID scrub
  const passBefore = db.state.aiLogs.length;
  await recordLayer1ProductPassForActiveShop({
    db,
    productId: 'sprod_active_clean_test',
    sellerId: 'sel_active_1',
    name: 'Test AI Mod Clean',
  });
  check(
    'recordLayer1ProductPassForActiveShop writes APPROVED row into ai_automation_logs synchronously',
    db.state.aiLogs.length === passBefore + 1 &&
      db.state.aiLogs[db.state.aiLogs.length - 1].target_id === 'sprod_active_clean_test' &&
      db.state.aiLogs[db.state.aiLogs.length - 1].decision === 'APPROVED' &&
      db.state.aiLogs[db.state.aiLogs.length - 1].score === 100,
    true
  );

  const missionSvcSrc = fs.readFileSync(path.join(process.cwd(), 'functions/services/mission_service.ts'), 'utf8');
  const tgModSrc = fs.readFileSync(path.join(process.cwd(), 'src/admin/modules/TelegramModule.tsx'), 'utf8');
  check(
    'ADMIN_DEFAULT_OPERATIONAL_SCOPES grants AI_AUTOMATION_MANAGE to ADMIN role & hooks pass logging',
    missionSvcSrc.includes("'AI_AUTOMATION_MANAGE'") &&
      sellerIndexSrc.includes('recordLayer1ProductPassForActiveShop') &&
      sellerPutSrc.includes('recordLayer1ProductPassForActiveShop'),
    true
  );
  check(
    'resolveSellerProductStockCount aligns MANUAL_SERVICE/SHIPPING stock_quantity vs AUTO_VAULT',
    resolveSellerProductStockCount({ fulfillment_mode: 'MANUAL_SERVICE', product_type: 'digital', stock_quantity: 20, in_stock_count: 0 }) === 20 &&
      resolveSellerProductStockCount({ fulfillment_mode: 'AUTO_VAULT', product_type: 'digital', stock_quantity: 20, in_stock_count: 3 }) === 3 &&
      sellerModFilterSrc.includes('resolveSellerProductStockCount') &&
      sellerModFilterSrc.includes('fetchAiModData();') &&
      !tgModSrc.includes('779' + '114' + '2901'),
    true
  );

  let failed = 0;
  for (const r of results) {
    if (r.pass) {
      console.log(`PASS | ${r.name}`);
    } else {
      failed++;
      console.error(`FAIL | ${r.name} => expected ${JSON.stringify(r.expected)}, got ${JSON.stringify(r.actual)}`);
    }
  }
  console.log(`\nSUMMARY: ${results.length - failed}/${results.length} checks passed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('AI_DOT2_TEST_FATAL:', err);
  process.exit(1);
});
