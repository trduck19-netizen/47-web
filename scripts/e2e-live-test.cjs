// scripts/e2e-live-test.cjs
// Automated Live E2E test script: User AI API & Cross-shop Affiliate API
// Universal Mall Platform (universal-mall-shop.pages.dev)
// Compliance: Rule 7 (Zero Test Artifacts), Rule 10 (Zero Secrets in Git), Rule 11 (Strict Timeout)

const https = require('https');

const BASE_URL = 'https://universal-mall-shop.pages.dev';

function requestJson(url, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const reqOptions = {
      hostname: parsedUrl.hostname,
      port: 443,
      path: parsedUrl.pathname + parsedUrl.search,
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mall-E2E-Tester/1.0',
        ...(options.headers || {})
      },
      timeout: 10000
    };

    const req = https.request(reqOptions, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(data);
        } catch {
          json = { raw: data };
        }
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          data: json
        });
      });
    });

    req.on('error', err => resolve({ statusCode: 0, error: err.message }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ statusCode: 408, error: 'TIMEOUT (10s)' });
    });

    if (body) {
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
}

async function runE2ETests() {
  console.log('================================================================================');
  console.log('🧪 STARTING LIVE E2E TESTS: ACCOUNT SIGN-IN, USER AI API & AFFILIATE API');
  console.log(`🌐 Target Server: ${BASE_URL}`);
  console.log('================================================================================\n');

  let testPassed = 0;
  let testFailed = 0;
  const now = Date.now();
  const testUsername = `tester_${now.toString(36).slice(-6)}`;
  const testEmail = `${testUsername}@universal-mall.local`;
  const testPassword = 'TestPassword123!';

  let sessionToken = '';
  let memberId = '';
  let createdKeyId = '';
  let createdRawKey = '';

  try {
    // -------------------------------------------------------------
    // STAGE 1: REGISTER OR LOG IN TO LIVE TEST ACCOUNT
    // -------------------------------------------------------------
    console.log('👤 [STEP 1]: Registering Live Test Account...');
    let registerRes = await requestJson(`${BASE_URL}/api/auth/register`, { method: 'POST' }, {
      username: testUsername,
      email: testEmail,
      displayName: `Tester ${testUsername}`,
      password: testPassword,
      turnstileToken: process.env.E2E_TURNSTILE_TOKEN || ''
    });

    if ((registerRes.statusCode === 200 || registerRes.statusCode === 201) && registerRes.data?.success && registerRes.data?.token) {
      sessionToken = registerRes.data.token;
      memberId = registerRes.data.user?.id || '';
      console.log(`  ✅ [PASS] Registration succeeded! Member ID: ${memberId}`);
      console.log(`     Session Token: ${sessionToken.slice(0, 16)}••••••••`);
      testPassed++;
    } else {
      console.log(`  ℹ️ Registration hit IP anti-spam guard (${registerRes.data?.message || registerRes.statusCode}). Falling back to existing test account login...`);
      // Try signing in with a previously created test account
      const knownUser = 'tester_uec2a2';
      const loginRes = await requestJson(`${BASE_URL}/api/auth/login`, { method: 'POST' }, {
        identifier: knownUser,
        password: testPassword,
        turnstileToken: process.env.E2E_TURNSTILE_TOKEN || ''
      });

      if (loginRes.statusCode === 200 && loginRes.data?.success && loginRes.data?.token) {
        sessionToken = loginRes.data.token;
        memberId = loginRes.data.user?.id || '';
        console.log(`  ✅ [PASS] Logged in as test account ${knownUser}! Member ID: ${memberId}`);
        console.log(`     Session Token: ${sessionToken.slice(0, 16)}••••••••`);
        testPassed++;
      } else {
        console.log(`  ❌ [FAIL] Unable to sign in to test account:`, loginRes.data);
        testFailed++;
        return;
      }
    }

    // -------------------------------------------------------------
    // STAGE 2: TEST USER AI API KEYS SUBSYSTEM
    // -------------------------------------------------------------
    console.log('\n🔑 [STEP 2]: Creating User AI API Key (wcg_ai_usr_)...');
    const createKeyRes = await requestJson(`${BASE_URL}/api/user/ai-keys`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${sessionToken}` }
    }, {
      name: 'Agent E2E Test Key',
      max_devices: 2,
      daily_spend_limit: 100000,
      scopes: ['profile', 'shopping', 'reviews']
    });

    if (createKeyRes.statusCode === 200 && createKeyRes.data?.success && createKeyRes.data?.key?.rawKey) {
      createdKeyId = createKeyRes.data.key.id;
      createdRawKey = createKeyRes.data.key.rawKey;
      console.log(`  ✅ [PASS] Created AI Key successfully! Key ID: ${createdKeyId}`);
      console.log(`     Masked prefix: ${createKeyRes.data.key.key_prefix}`);
      console.log(`     Generated raw key: ${createdRawKey.slice(0, 18)}••••••••`);
      testPassed++;
    } else {
      console.log(`  ❌ [FAIL] Creating AI key failed:`, createKeyRes.data);
      testFailed++;
    }

    // Check key listing (ensure raw key is never exposed)
    console.log('\n📋 [STEP 3]: Inspecting Key List (Security: Raw Key Must Not Leak)...');
    const listKeysRes = await requestJson(`${BASE_URL}/api/user/ai-keys`, {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${sessionToken}` }
    });

    if (listKeysRes.statusCode === 200 && listKeysRes.data?.success && Array.isArray(listKeysRes.data.keys)) {
      const found = listKeysRes.data.keys.find(k => k.id === createdKeyId);
      if (found && !found.rawKey && found.key_prefix) {
        console.log(`  ✅ [PASS] Key list returned expected masked entry. Raw key is neither stored nor returned!`);
        testPassed++;
      } else {
        console.log(`  ❌ [FAIL] Key missing or rawKey leaked!`, found);
        testFailed++;
      }
    } else {
      console.log(`  ❌ [FAIL] Failed to list keys:`, listKeysRes.data);
      testFailed++;
    }

    // Call API authenticated with User AI Key wcg_ai_usr_
    console.log('\n🚀 [STEP 4]: Calling Authenticated API with AI Key (Authorization: Bearer wcg_ai_usr_)...');
    const meRes = await requestJson(`${BASE_URL}/api/auth/me`, {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${createdRawKey}` }
    });

    if (meRes.statusCode === 200 && meRes.data?.success && meRes.data?.user?.email) {
      console.log(`  ✅ [PASS] Authenticated with AI Key! Returned profile: ${meRes.data.user.email}`);
      testPassed++;
    } else {
      console.log(`  ❌ [FAIL] Calling API with AI Key failed:`, meRes.statusCode, meRes.data);
      testFailed++;
    }

    // Anti-backdoor check: AI Key must not be allowed to create another AI key
    console.log('\n🛡️ [STEP 5]: Anti-Backdoor Check: AI Key Self-Creating Key (Must Block 403)...');
    const backdoorRes = await requestJson(`${BASE_URL}/api/user/ai-keys`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${createdRawKey}` }
    }, { name: 'Malicious Backdoor Key' });

    if (backdoorRes.statusCode === 403) {
      console.log(`  ✅ [PASS] Blocked cleanly (HTTP 403): ${backdoorRes.data?.error}`);
      testPassed++;
    } else {
      console.log(`  ❌ [FAIL] Failed to block AI key self-creation! Code: ${backdoorRes.statusCode}`);
      testFailed++;
    }

    // Anti-backdoor check: AI Key must not read security alerts
    console.log('\n🛡️ [STEP 6]: Anti-Backdoor Check: AI Key Reading Security Alerts (Must Block 403)...');
    const alertsRes = await requestJson(`${BASE_URL}/api/user/ai-keys/alerts`, {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${createdRawKey}` }
    });

    if (alertsRes.statusCode === 403) {
      console.log(`  ✅ [PASS] Blocked cleanly (HTTP 403): ${alertsRes.data?.error}`);
      testPassed++;
    } else {
      console.log(`  ❌ [FAIL] Failed to block AI key reading alerts! Code: ${alertsRes.statusCode}`);
      testFailed++;
    }

    // -------------------------------------------------------------
    // STAGE 3: TEST INTER-SHOP AFFILIATE / RESELLER API SUBSYSTEM
    // -------------------------------------------------------------
    console.log('\n🏪 [STEP 7]: Affiliate API Check: Unauthenticated Call (Must Return 401)...');
    const catalogNoAuth = await requestJson(`${BASE_URL}/api/seller/affiliate/catalog`, { method: 'GET' });
    if (catalogNoAuth.statusCode === 401) {
      console.log(`  ✅ [PASS] Blocked unauthenticated call (HTTP 401): ${catalogNoAuth.data?.error}`);
      testPassed++;
    } else {
      console.log(`  ❌ [FAIL] Did not block with 401:`, catalogNoAuth.statusCode);
      testFailed++;
    }

    console.log('\n🏪 [STEP 8]: Affiliate API Check: Forged Pair Key wcg_shop_... (Must Return 401)...');
    const catalogFakeKey = await requestJson(`${BASE_URL}/api/seller/affiliate/catalog`, {
      method: 'GET',
      headers: { 'Authorization': 'Bearer wcg_shop_00000000000000000000000000000000' }
    });
    if (catalogFakeKey.statusCode === 401) {
      console.log(`  ✅ [PASS] Blocked forged pair key cleanly (HTTP 401): ${catalogFakeKey.data?.error}`);
      testPassed++;
    } else {
      console.log(`  ❌ [FAIL] Did not block forged pair key:`, catalogFakeKey.statusCode, catalogFakeKey.data);
      testFailed++;
    }

    console.log('\n🏪 [STEP 9]: Seller Authorization Check: Partnership Request Without Active Shop (Must Return 401/403/404)...');
    const reqNoShop = await requestJson(`${BASE_URL}/api/seller/affiliate/requests`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${sessionToken}` }
    }, { supplier_seller_id: 'seller_universal_mall' });

    if (reqNoShop.statusCode === 401 || reqNoShop.statusCode === 403 || reqNoShop.statusCode === 404) {
      console.log(`  ✅ [PASS] Blocked partnership request without active shop (HTTP ${reqNoShop.statusCode}): ${reqNoShop.data?.error}`);
      testPassed++;
    } else {
      console.log(`  ❌ [FAIL] Did not block partnership request without active shop:`, reqNoShop.statusCode, reqNoShop.data);
      testFailed++;
    }

    console.log('\n🏪 [STEP 10]: Product Ownership Guard: Unauthorized Resell Toggle (Must Return 401/403/404)...');
    const resellNoAuth = await requestJson(`${BASE_URL}/api/seller/products/prod_sample_01/resell`, {
      method: 'PUT',
      headers: { 'Authorization': `Bearer ${sessionToken}` }
    }, { resell_enabled: 1 });

    if (resellNoAuth.statusCode === 401 || resellNoAuth.statusCode === 403 || resellNoAuth.statusCode === 404) {
      console.log(`  ✅ [PASS] Blocked resell configuration on unowned product (HTTP ${resellNoAuth.statusCode}): ${resellNoAuth.data?.error}`);
      testPassed++;
    } else {
      console.log(`  ❌ [FAIL] Did not block unauthorized resell configuration:`, resellNoAuth.statusCode, resellNoAuth.data);
      testFailed++;
    }

    // -------------------------------------------------------------
    // STAGE 4: CLEANUP PER RULE 7
    // -------------------------------------------------------------
    console.log('\n🧹 [STEP 11]: Cleaning Up Test Artifacts (Revoking AI Key per Rule 7)...');
    if (createdKeyId && sessionToken) {
      const revokeRes = await requestJson(`${BASE_URL}/api/user/ai-keys/${createdKeyId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${sessionToken}` }
      });

      if (revokeRes.statusCode === 200 && revokeRes.data?.success) {
        console.log(`  ✅ [PASS] Revoked and disabled test AI Key successfully!`);
        testPassed++;
      } else {
        console.log(`  ⚠️ Error revoking test AI Key:`, revokeRes.data);
      }

      // Verify key is immediately invalidated
      const testRevokedRes = await requestJson(`${BASE_URL}/api/auth/me`, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${createdRawKey}` }
      });

      if (testRevokedRes.statusCode === 401) {
        console.log(`  ✅ [PASS] Verified revoked key: API immediately returned HTTP 401!`);
        testPassed++;
      } else {
        console.log(`  ❌ [FAIL] Revoked key still accepted:`, testRevokedRes.statusCode);
        testFailed++;
      }
    }

  } catch (err) {
    console.error('Unhandled exception during E2E test execution:', err);
    testFailed++;
  }

  console.log('\n================================================================================');
  console.log(`📊 LIVE E2E TEST SUMMARY:`);
  console.log(`   - Passed checks (PASS): ${testPassed}`);
  console.log(`   - Failed checks (FAIL): ${testFailed}`);
  if (testFailed === 0) {
    console.log('🎉 [100% PASS] BOTH USER AI API AND AFFILIATE API SUBSYSTEMS PASSED!');
  } else {
    console.log('⚠️ Please inspect the failed steps above.');
  }
  console.log('================================================================================');
}

runE2ETests();
