-- ============================================================================
-- Authoritative Cloudflare D1 Production Schema Snapshot (DDL ONLY — ZERO DATA)
-- Database: 47webdanganh | Tables: 195 | Indexes: 381
-- Generated via: node scripts/export-d1-schema.mjs
-- ============================================================================
PRAGMA foreign_keys = OFF;

-- [1] TABLES (195)
CREATE TABLE admin_settings (
          key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
CREATE TABLE agent_action_approvals (
      id TEXT PRIMARY KEY,
      actor_type TEXT NOT NULL,
      owner_member_id TEXT NOT NULL,
      seller_id TEXT DEFAULT NULL,
      api_key_id TEXT DEFAULT NULL,
      action_level INTEGER NOT NULL DEFAULT 3,
      action_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      estimated_amount_core INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      approval_reason TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      decided_by_member_id TEXT DEFAULT NULL,
      decided_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
CREATE TABLE ai_automation_logs (
      id TEXT PRIMARY KEY,
      module TEXT NOT NULL,
      target_id TEXT NOT NULL,
      actor_id TEXT DEFAULT NULL,
      model TEXT NOT NULL DEFAULT 'rule_engine',
      score INTEGER NOT NULL DEFAULT 0,
      decision TEXT NOT NULL,
      escalated INTEGER NOT NULL DEFAULT 0,
      summary_vi TEXT DEFAULT NULL,
      summary_en TEXT DEFAULT NULL,
      policy_flags TEXT DEFAULT NULL,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    , trace_id TEXT DEFAULT NULL, prompt_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0, cached_tokens INTEGER NOT NULL DEFAULT 0, total_tokens INTEGER NOT NULL DEFAULT 0, input_snapshot TEXT DEFAULT NULL, output_snapshot TEXT DEFAULT NULL, guardrail_flags TEXT DEFAULT NULL, http_status INTEGER NOT NULL DEFAULT 200, routing_tier TEXT DEFAULT NULL, tools_used TEXT DEFAULT NULL, rag_sources TEXT DEFAULT NULL, cache_mode TEXT DEFAULT NULL);
CREATE TABLE ai_knowledge_chunks (
    id TEXT PRIMARY KEY,
    source_doc TEXT NOT NULL,
    section_code TEXT NOT NULL DEFAULT '',
    canonical_path_vi TEXT NOT NULL,
    canonical_path_en TEXT NOT NULL,
    title_vi TEXT NOT NULL,
    title_en TEXT NOT NULL,
    content_vi TEXT NOT NULL,
    content_en TEXT NOT NULL,
    keywords_ascii TEXT NOT NULL DEFAULT '',
    priority INTEGER NOT NULL DEFAULT 50,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_custom INTEGER NOT NULL DEFAULT 0,
    content_hash TEXT NOT NULL DEFAULT '',
    updated_by TEXT DEFAULT 'system',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE auto_shop_onboarding_logs (
      id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL,
      ip_hash TEXT DEFAULT NULL,
      device_hash TEXT DEFAULT NULL,
      requested_slug TEXT NOT NULL,
      risk_score INTEGER NOT NULL DEFAULT 0 CHECK (risk_score >= 0 AND risk_score <= 100),
      risk_reasons_json TEXT NOT NULL DEFAULT '[]',
      decision TEXT NOT NULL CHECK (decision IN ('AUTO_APPROVED', 'QUEUED_REVIEW', 'BLOCKED_SPAM')),
      seller_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
CREATE TABLE bank_alias_map (
      alias TEXT PRIMARY KEY,
      bank_bin TEXT NOT NULL,
      bank_code TEXT NOT NULL,
      short_name TEXT NOT NULL,
      official_name TEXT NOT NULL
    );
CREATE TABLE billing_sweep_locks (
          lock_key TEXT PRIMARY KEY,
          owner_token TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
CREATE TABLE buyer_bounty_proposals (
      id TEXT PRIMARY KEY,
      bounty_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      offered_price_core INTEGER NOT NULL,
      note_clean TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING',
      created_at TEXT NOT NULL
    );
CREATE TABLE buyer_bounty_requests (
      id TEXT PRIMARY KEY,
      buyer_member_id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      title TEXT NOT NULL,
      requirements_clean TEXT NOT NULL,
      required_format_hint TEXT,
      budget_max_core INTEGER NOT NULL,
      source_zero_query TEXT,
      status TEXT NOT NULL DEFAULT 'OPEN',
      accepted_proposal_id TEXT,
      matched_order_id TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
CREATE TABLE cart_items (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          product_name TEXT NOT NULL,
          price_core REAL NOT NULL,
          quantity INTEGER NOT NULL DEFAULT 1,
          variant_id TEXT,
          variant_name TEXT,
          attributes_json TEXT,
          product_type TEXT DEFAULT 'digital',
          weight_grams INTEGER DEFAULT 0,
          cover_url TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, product_id, variant_id)
        );
CREATE TABLE categories (
    id TEXT PRIMARY KEY,
    industry_id TEXT NOT NULL,
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    icon TEXT,
    description TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE chat_conversations (
          id TEXT PRIMARY KEY,
          channel_type TEXT NOT NULL,
          buyer_member_id TEXT DEFAULT NULL,
          seller_id TEXT DEFAULT NULL,
          participant_key TEXT NOT NULL UNIQUE,
          subject TEXT NOT NULL DEFAULT '',
          context_order_id TEXT DEFAULT NULL,
          context_product_id TEXT DEFAULT NULL,
          last_message_id INTEGER NOT NULL DEFAULT 0,
          last_message_preview TEXT NOT NULL DEFAULT '',
          last_sender_role TEXT NOT NULL DEFAULT '',
          last_message_at TEXT NOT NULL,
          buyer_unread_count INTEGER NOT NULL DEFAULT 0,
          seller_unread_count INTEGER NOT NULL DEFAULT 0,
          admin_unread_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'OPEN',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
CREATE TABLE chat_messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          conversation_id TEXT NOT NULL,
          client_msg_id TEXT DEFAULT NULL,
          sender_member_id TEXT NOT NULL,
          sender_role TEXT NOT NULL,
          sender_display_name TEXT NOT NULL,
          message_type TEXT NOT NULL DEFAULT 'TEXT',
          body TEXT NOT NULL,
          metadata_json TEXT NOT NULL DEFAULT '{}',
          is_read_by_recipient INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
CREATE TABLE code_reports (
        id TEXT PRIMARY KEY,
        game_slug TEXT NOT NULL,
        code TEXT NOT NULL,
        reason TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        note TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        resolved_by TEXT,
        resolved_at TEXT
      );
CREATE TABLE codes (
          id TEXT PRIMARY KEY,
          game_slug TEXT NOT NULL,
          code TEXT NOT NULL,
          rewards TEXT,
          status TEXT NOT NULL DEFAULT 'active',
          expires_at TEXT,
          source TEXT DEFAULT 'crawler',
          added_at TEXT DEFAULT (datetime('now')),
          created_at TEXT DEFAULT (datetime('now')),
          UNIQUE(game_slug, code)
        );
CREATE TABLE deal_hunter_clicks (
    click_code TEXT PRIMARY KEY,
    buyer_member_id TEXT DEFAULT NULL,
    context_seller_id TEXT DEFAULT NULL,
    source_surface TEXT NOT NULL CHECK (source_surface IN ('MALL_PAGE', 'SELLER_TAB')),
    input_platform TEXT NOT NULL CHECK (input_platform IN ('SHOPEE', 'TIKTOK')),
    input_url TEXT NOT NULL,
    external_item_id TEXT NOT NULL DEFAULT '',
    target_platform TEXT NOT NULL,
    credential_mode TEXT NOT NULL CHECK (credential_mode IN ('PLATFORM_POOL', 'SELLER_CUSTOM')),
    listed_price_vnd INTEGER NOT NULL DEFAULT 0,
    estimated_cashback_core INTEGER NOT NULL DEFAULT 0,
    snapshot_split_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE deal_hunter_conversions (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    external_order_id TEXT NOT NULL,
    click_code TEXT DEFAULT NULL,
    buyer_member_id TEXT DEFAULT NULL,
    context_seller_id TEXT DEFAULT NULL,
    credential_mode TEXT NOT NULL DEFAULT 'PLATFORM_POOL' CHECK (credential_mode IN ('PLATFORM_POOL', 'SELLER_CUSTOM')),
    order_amount_vnd INTEGER NOT NULL DEFAULT 0,
    gross_commission_vnd INTEGER NOT NULL DEFAULT 0,
    platform_share_core INTEGER NOT NULL DEFAULT 0,
    seller_commission_core INTEGER NOT NULL DEFAULT 0,
    buyer_cashback_core INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reject_reason TEXT DEFAULT NULL,
    settled_by TEXT DEFAULT NULL,
    settled_at TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(provider, external_order_id)
  );
CREATE TABLE deal_hunter_curated_offers (
    id TEXT PRIMARY KEY,
    scope_seller_id TEXT DEFAULT NULL,
    platform TEXT NOT NULL CHECK (platform IN ('SHOPEE', 'TIKTOK')),
    external_shop_id TEXT NOT NULL DEFAULT '',
    external_item_id TEXT NOT NULL DEFAULT '',
    normalized_keywords TEXT NOT NULL,
    title TEXT NOT NULL,
    image_url TEXT NOT NULL DEFAULT '',
    listed_price_vnd INTEGER NOT NULL,
    original_price_vnd INTEGER NOT NULL DEFAULT 0,
    shop_name TEXT NOT NULL DEFAULT '',
    is_mall INTEGER NOT NULL DEFAULT 0,
    rating_star REAL NOT NULL DEFAULT 4.9,
    sold_count INTEGER NOT NULL DEFAULT 0,
    commission_pct REAL NOT NULL DEFAULT 8.0,
    target_url TEXT NOT NULL,
    video_live_deal_url TEXT NOT NULL DEFAULT '',
    video_live_discount_vnd INTEGER NOT NULL DEFAULT 0,
    linked_internal_product_id TEXT DEFAULT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE deal_hunter_providers (
    provider_id TEXT PRIMARY KEY CHECK (provider_id IN ('D1_CATALOG', 'ACCESSTRADE', 'SHOPEE_OPENAPI', 'TIKTOK_PARTNER')),
    enabled INTEGER NOT NULL DEFAULT 0,
    encrypted_credentials_json TEXT NOT NULL DEFAULT '',
    commission_default_pct REAL NOT NULL DEFAULT 8.0,
    auto_settle_postback INTEGER NOT NULL DEFAULT 0,
    last_health_status TEXT DEFAULT 'NOT_CONFIGURED',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE deal_hunter_vouchers (
    id TEXT PRIMARY KEY,
    scope_seller_id TEXT DEFAULT NULL,
    platform TEXT NOT NULL CHECK (platform IN ('SHOPEE', 'TIKTOK', 'ALL')),
    code TEXT NOT NULL,
    title TEXT NOT NULL,
    category_keyword TEXT NOT NULL DEFAULT '',
    external_shop_id TEXT NOT NULL DEFAULT '',
    discount_type TEXT NOT NULL DEFAULT 'PERCENT' CHECK (discount_type IN ('PERCENT', 'FIXED')),
    discount_value INTEGER NOT NULL,
    max_discount_vnd INTEGER NOT NULL DEFAULT 50000,
    min_order_vnd INTEGER NOT NULL DEFAULT 0,
    valid_until TEXT DEFAULT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE deleted_records_history (
        id TEXT PRIMARY KEY,
        record_type TEXT NOT NULL,
        record_id TEXT NOT NULL,
        record_slug TEXT,
        title TEXT,
        deleted_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_by TEXT NOT NULL DEFAULT 'admin',
        delete_reason TEXT,
        original_data TEXT NOT NULL,
        restored_at TEXT,
        restored_by TEXT
      );
CREATE TABLE digital_bundle_campaigns (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      title_vi TEXT NOT NULL,
      title_en TEXT NOT NULL,
      description_vi TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      required_pick_count INTEGER NOT NULL DEFAULT 3 CHECK (required_pick_count >= 2 AND required_pick_count <= 10),
      discount_type TEXT NOT NULL DEFAULT 'PERCENT' CHECK (discount_type IN ('PERCENT', 'FIXED_CORE', 'FIXED_BUNDLE_PRICE')),
      discount_value INTEGER NOT NULL DEFAULT 10 CHECK (discount_value >= 0),
      allow_voucher_stacking INTEGER NOT NULL DEFAULT 0,
      max_uses_per_buyer INTEGER NOT NULL DEFAULT 5,
      total_quota INTEGER DEFAULT NULL,
      used_count INTEGER NOT NULL DEFAULT 0,
      starts_at TEXT DEFAULT NULL,
      ends_at TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'ENDED')),
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE digital_bundle_items (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      variant_key TEXT NOT NULL DEFAULT 'default',
      max_qty_per_bundle INTEGER NOT NULL DEFAULT 1 CHECK (max_qty_per_bundle >= 1 AND max_qty_per_bundle <= 5),
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(campaign_id, product_id, variant_key)
    );
CREATE TABLE digital_bundle_quotes (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      campaign_version INTEGER NOT NULL DEFAULT 1,
      seller_id TEXT NOT NULL,
      buyer_member_id TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal_core INTEGER NOT NULL DEFAULT 0,
      discount_core INTEGER NOT NULL DEFAULT 0,
      total_payable_core INTEGER NOT NULL DEFAULT 0,
      currency_code TEXT NOT NULL DEFAULT 'CORE',
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CONVERTED', 'EXPIRED', 'CANCELLED')),
      parent_order_id TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE digital_catalog_items (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      industry_id TEXT NOT NULL DEFAULT 'digital_accounts',
      code_type TEXT NOT NULL DEFAULT 'GIFTCODE',
      publisher TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL DEFAULT 'ALL',
      region TEXT NOT NULL DEFAULT 'VN',
      region_exceptions_json TEXT NOT NULL DEFAULT '[]',
      edition TEXT NOT NULL DEFAULT 'STANDARD',
      denomination_label TEXT NOT NULL DEFAULT '',
      currency_code TEXT NOT NULL DEFAULT 'CORE',
      duration_days INTEGER DEFAULT NULL,
      device_scope TEXT NOT NULL DEFAULT '',
      activation_method TEXT NOT NULL DEFAULT 'CODE_REDEEM',
      title_vi TEXT NOT NULL,
      title_en TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE digital_file_grants (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      buyer_member_id TEXT NOT NULL,
      release_id TEXT NOT NULL,
      updates_policy TEXT NOT NULL DEFAULT 'PINNED_VERSION',
      max_downloads INTEGER NOT NULL DEFAULT 5,
      download_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      last_downloaded_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
CREATE TABLE digital_offer_links (
      id TEXT PRIMARY KEY,
      catalog_item_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      variant_key TEXT NOT NULL DEFAULT 'default',
      source_inventory_key TEXT DEFAULT NULL,
      is_reseller_mirror INTEGER NOT NULL DEFAULT 0,
      approval_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
      approved_by TEXT DEFAULT NULL,
      approved_at TEXT DEFAULT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(seller_id, product_id, variant_key)
    );
CREATE TABLE digital_watch_notifications (
      id TEXT PRIMARY KEY,
      rule_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      variant_key TEXT NOT NULL DEFAULT 'default',
      match_epoch INTEGER NOT NULL,
      channel TEXT NOT NULL DEFAULT 'IN_APP' CHECK (channel IN ('IN_APP', 'EMAIL')),
      snapshot_price_core INTEGER NOT NULL DEFAULT 0,
      snapshot_stock INTEGER NOT NULL DEFAULT 0,
      title_vi TEXT NOT NULL,
      title_en TEXT NOT NULL,
      body_vi TEXT NOT NULL,
      body_en TEXT NOT NULL,
      read_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(rule_id, match_epoch, channel)
    );
CREATE TABLE digital_watch_rules (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      variant_key TEXT NOT NULL DEFAULT 'default',
      condition_type TEXT NOT NULL CHECK (condition_type IN ('RESTOCK', 'PRICE_DROP', 'BOTH')),
      target_price_core INTEGER DEFAULT NULL,
      currency_code TEXT NOT NULL DEFAULT 'CORE',
      notify_in_app INTEGER NOT NULL DEFAULT 1,
      notify_email INTEGER NOT NULL DEFAULT 0,
      consent_given_at TEXT NOT NULL DEFAULT (datetime('now')),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'CANCELLED')),
      last_condition_met INTEGER NOT NULL DEFAULT 0,
      last_matched_epoch INTEGER NOT NULL DEFAULT 0,
      last_notified_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, seller_id, product_id, variant_key, condition_type)
    );
CREATE TABLE download_clicks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          game_slug TEXT NOT NULL,
          store TEXT NOT NULL CHECK (store IN ('google_play', 'app_store')),
          platform_detected TEXT NOT NULL CHECK (platform_detected IN ('android', 'ios', 'desktop', 'other')),
          via TEXT NOT NULL CHECK (via IN ('button', 'qr_scan')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
CREATE TABLE email_notification_logs (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        subject TEXT NOT NULL,
        recipient_count INTEGER DEFAULT 0,
        success_count INTEGER DEFAULT 0,
        status TEXT DEFAULT 'SENT',
        sent_by TEXT DEFAULT 'SYSTEM',
        error_message TEXT,
        created_at TEXT NOT NULL
      );
CREATE TABLE email_subscribers (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        user_id TEXT,
        notify_followed_codes INTEGER DEFAULT 1,
        notify_giveaways INTEGER DEFAULT 1,
        notify_sales INTEGER DEFAULT 1,
        subscribed_games TEXT DEFAULT '[]',
        unsubscribe_token TEXT UNIQUE NOT NULL,
        is_active INTEGER DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
CREATE TABLE escalating_price_resets (
            id TEXT PRIMARY KEY,
            product_id TEXT NOT NULL,
            admin_id TEXT,
            admin_name TEXT,
            previous_count INTEGER NOT NULL DEFAULT 0,
            reason TEXT,
            reset_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
          );
CREATE TABLE external_supplier_ledger (
          id TEXT PRIMARY KEY,
          supplier_id TEXT NOT NULL,
          order_id TEXT,
          order_code TEXT,
          entry_type TEXT NOT NULL,
          cost_core REAL NOT NULL DEFAULT 0,
          selling_core REAL NOT NULL DEFAULT 0,
          profit_core REAL NOT NULL DEFAULT 0,
          balance_due_after REAL NOT NULL DEFAULT 0,
          external_order_ref TEXT,
          status TEXT NOT NULL DEFAULT 'RECORDED',
          actor TEXT,
          note TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(supplier_id, external_order_ref, entry_type)
        );
CREATE TABLE external_supplier_products (
          id TEXT PRIMARY KEY,
          supplier_id TEXT NOT NULL,
          external_sku TEXT NOT NULL,
          external_name TEXT NOT NULL,
          local_product_id TEXT,
          supplier_cost_core REAL NOT NULL DEFAULT 0,
          selling_price_core REAL NOT NULL DEFAULT 0,
          profit_core REAL NOT NULL DEFAULT 0,
          external_stock INTEGER NOT NULL DEFAULT 0,
          affiliate_target_url TEXT,
          anti_loss_paused INTEGER NOT NULL DEFAULT 0,
          anti_loss_reason TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          last_synced_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(supplier_id, external_sku)
        );
CREATE TABLE external_suppliers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          code TEXT NOT NULL UNIQUE,
          mode TEXT NOT NULL DEFAULT 'POSTPAID_CREDIT',
          base_url TEXT NOT NULL,
          auth_type TEXT NOT NULL DEFAULT 'BEARER',
          auth_header_name TEXT NOT NULL DEFAULT 'Authorization',
          encrypted_api_key TEXT,
          api_key_prefix TEXT,
          encrypted_webhook_secret TEXT,
          webhook_secret_prefix TEXT,
          catalog_path TEXT,
          order_path TEXT,
          balance_path TEXT,
          field_mapping_json TEXT,
          supports_idempotency INTEGER NOT NULL DEFAULT 0,
          markup_type TEXT NOT NULL DEFAULT 'PERCENT',
          markup_value REAL NOT NULL DEFAULT 15,
          min_margin_core REAL NOT NULL DEFAULT 0,
          credit_limit_core REAL NOT NULL DEFAULT 0,
          credit_used_core REAL NOT NULL DEFAULT 0,
          prepaid_balance_core REAL NOT NULL DEFAULT 0,
          prepaid_min_balance REAL NOT NULL DEFAULT 0,
          auto_pause_enabled INTEGER NOT NULL DEFAULT 1,
          is_active INTEGER NOT NULL DEFAULT 1,
          last_sync_at TEXT,
          last_health_status TEXT,
          last_error TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
CREATE TABLE first_purchase_resets (
            id TEXT PRIMARY KEY,
            member_id TEXT NOT NULL,
            product_id TEXT NOT NULL,
            admin_id TEXT NOT NULL,
            admin_username TEXT NOT NULL,
            reason TEXT NOT NULL,
            reset_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
          );
CREATE TABLE game_comments (
        id TEXT PRIMARY KEY,
        game_slug TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        rating INTEGER,
        content TEXT,
        confirmed_working INTEGER DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        reviewed_by TEXT,
        reviewed_at TEXT,
        rejection_reason TEXT
      );
CREATE TABLE games (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          publisher TEXT,
          category TEXT,
          rating REAL DEFAULT 5,
          icon_url TEXT,
          banner_url TEXT,
          description TEXT,
          instructions TEXT,
          platform TEXT DEFAULT 'Mobile / PC',
          so_giay_phep TEXT,
          ngay_cap_phep TEXT,
          release_date TEXT,
          do_tuoi TEXT,
          trang_thai_gp TEXT,
          website_g1 TEXT,
          link_codemoi TEXT,
          download_android TEXT,
          download_ios TEXT,
          download_pc TEXT,
          google_play_url TEXT,
          app_store_url TEXT,
          android_package_name TEXT,
          redeem_url TEXT,
          is_featured INTEGER DEFAULT 0,
          is_hot INTEGER DEFAULT 0,
          is_new INTEGER DEFAULT 0,
          is_active INTEGER DEFAULT 1,
          status TEXT DEFAULT 'ACTIVE',
          active_codes_count INTEGER DEFAULT 0,
          total_codes_count INTEGER DEFAULT 0,
          last_code_at TEXT,
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        );
CREATE TABLE giveaway_claim_guards (
        claim_id TEXT PRIMARY KEY,
        user_ok INTEGER NOT NULL,
        ip_ok INTEGER NOT NULL,
        stock_ok INTEGER NOT NULL
      );
CREATE TABLE giveaway_claims (
        id TEXT PRIMARY KEY,
        giveaway_id TEXT NOT NULL,
        member_id TEXT NOT NULL,
        client_ip TEXT NOT NULL,
        code_id TEXT NOT NULL UNIQUE,
        claimed_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE giveaway_codes (
        id TEXT PRIMARY KEY,
        giveaway_id TEXT NOT NULL,
        code_content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'AVAILABLE',
        claim_id TEXT,
        claimed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE giveaways (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        game_slug TEXT NOT NULL,
        game_name TEXT,
        description TEXT,
        rewards TEXT,
        total_codes INTEGER NOT NULL DEFAULT 0,
        remaining_codes INTEGER NOT NULL DEFAULT 0,
        claimed_codes INTEGER NOT NULL DEFAULT 0,
        min_account_age_days INTEGER NOT NULL DEFAULT 0,
        max_per_user INTEGER NOT NULL DEFAULT 1 CHECK (max_per_user > 0),
        max_per_ip INTEGER NOT NULL DEFAULT 1 CHECK (max_per_ip > 0),
        cooldown_hours INTEGER NOT NULL DEFAULT 0,
        global_cooldown_seconds INTEGER NOT NULL DEFAULT 0,
        last_global_claim_at TEXT DEFAULT '',
        last_claimer_name TEXT DEFAULT '',
        custom_success_msg TEXT DEFAULT '',
        custom_cooldown_msg TEXT DEFAULT '',
        custom_out_of_stock_msg TEXT DEFAULT '',
        enable_waiting_room INTEGER NOT NULL DEFAULT 1,
        waiting_users_min INTEGER NOT NULL DEFAULT 0,
        waiting_users_max INTEGER NOT NULL DEFAULT 0,
        custom_banner_enabled INTEGER NOT NULL DEFAULT 0,
        custom_banner_text TEXT DEFAULT 'Join our community group here',
        custom_banner_link TEXT DEFAULT '',
        show_claimed_count INTEGER NOT NULL DEFAULT 1,
        virtual_claimed_offset INTEGER NOT NULL DEFAULT 0,
        start_time TEXT,
        end_time TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        cover_image_url TEXT,
        game_icon_url TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      , cooldown_minutes INTEGER DEFAULT NULL, use_template INTEGER NOT NULL DEFAULT 1, updated_at TEXT DEFAULT '', enable_auto_simulation INTEGER NOT NULL DEFAULT 1, simulation_idle_threshold_minutes INTEGER NOT NULL DEFAULT 0, last_real_claim_at TEXT DEFAULT '', last_simulated_claim_at TEXT DEFAULT '', is_last_claim_simulated INTEGER NOT NULL DEFAULT 0, virtual_remaining_addition INTEGER NOT NULL DEFAULT 20, virtual_remaining_current INTEGER NOT NULL DEFAULT 20);
CREATE TABLE homepage_section_images (
            id TEXT PRIMARY KEY,
            file_name TEXT NOT NULL,
            content_type TEXT NOT NULL,
            image_base64 TEXT NOT NULL,
            original_size_bytes INTEGER DEFAULT 0,
            size_bytes INTEGER DEFAULT 0,
            width INTEGER DEFAULT 0,
            height INTEGER DEFAULT 0,
            is_compressed INTEGER DEFAULT 1,
            compression_error TEXT,
            source TEXT DEFAULT 'upload',
            created_at TEXT DEFAULT (datetime('now')),
            updated_at TEXT DEFAULT (datetime('now'))
          , section_id TEXT);
CREATE TABLE inventory_codes (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        code_content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'AVAILABLE',
        order_id TEXT,
        sold_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE ip_copyright_reports (
      id TEXT PRIMARY KEY,
      reporter_member_id TEXT DEFAULT NULL,
      reporter_email TEXT NOT NULL,
      product_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      claim_type TEXT NOT NULL DEFAULT 'IP_COPYRIGHT_REPORT',
      evidence_url TEXT DEFAULT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      resolved_by TEXT DEFAULT NULL,
      resolution_note TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
CREATE TABLE ip_rate_limits (
        ip_address TEXT NOT NULL,
        action_type TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 1,
        locked_until INTEGER DEFAULT 0,
        last_attempt INTEGER NOT NULL,
        PRIMARY KEY (ip_address, action_type)
      );
CREATE TABLE member_passkeys (
      id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL,
      credential_id TEXT NOT NULL,
      public_key_spki_b64 TEXT NOT NULL,
      alg INTEGER NOT NULL DEFAULT -7,
      sign_count INTEGER NOT NULL DEFAULT 0,
      transports_json TEXT NOT NULL DEFAULT '[]',
      label TEXT NOT NULL DEFAULT 'Passkey',
      last_used_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE members (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    phone TEXT,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'customer',
    balance INTEGER NOT NULL DEFAULT 0,
    email_verified INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  , avatar_url TEXT, session_token TEXT, last_login TEXT, recovery_otp TEXT, otp_expires_at INTEGER, otp_attempts INTEGER, registered_ip TEXT, recovery_otp_hash TEXT, username TEXT, display_name TEXT, salt TEXT, total_spent INTEGER DEFAULT 0, telegram_chat_id TEXT, telegram_username TEXT, telegram_linked_at TEXT, email_verify_code_hash TEXT, email_verify_expires_at INTEGER, email_verify_attempts INTEGER, auth_provider TEXT DEFAULT 'local', google_id TEXT, admin_scopes TEXT NOT NULL DEFAULT '', trust_score INTEGER NOT NULL DEFAULT 70, trust_updated_at TEXT NOT NULL DEFAULT '', session_revoked_at INTEGER DEFAULT NULL);
CREATE TABLE mission_ai_api_keys (
        id TEXT PRIMARY KEY,
        key_name TEXT NOT NULL,
        api_key_hash TEXT NOT NULL UNIQUE,
        key_prefix TEXT NOT NULL,
        scope TEXT NOT NULL DEFAULT 'FULL',
        is_active INTEGER NOT NULL DEFAULT 1,
        last_used_at TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      , description TEXT DEFAULT '', expires_at TEXT DEFAULT '', raw_key TEXT DEFAULT '');
CREATE TABLE mission_audit_logs (
        id TEXT PRIMARY KEY,
        mission_id TEXT NOT NULL,
        mission_title TEXT DEFAULT '',
        submission_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        action TEXT NOT NULL,
        actor TEXT NOT NULL,
        details TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE mission_reward_pools (
        id TEXT PRIMARY KEY,
        mission_id TEXT NOT NULL,
        code_content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'AVAILABLE',
        claimed_by_user_id TEXT DEFAULT '',
        claimed_at TEXT DEFAULT '',
        submission_id TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE mission_submissions (
        id TEXT PRIMARY KEY,
        mission_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT DEFAULT '',
        user_email TEXT DEFAULT '',
        proof_link TEXT NOT NULL,
        proof_note TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'PENDING',
        rejection_reason TEXT DEFAULT '',
        resubmission_count INTEGER NOT NULL DEFAULT 0,
        reward_delivered TEXT DEFAULT '',
        reviewed_by TEXT DEFAULT '',
        reviewed_at TEXT DEFAULT '',
        ai_recommendation TEXT DEFAULT '',
        ai_reason TEXT DEFAULT '',
        ai_reviewed_at TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE missions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        task_type TEXT NOT NULL DEFAULT 'POST_SHARE_GROUP_PAGE',
        target_channel_name TEXT DEFAULT '',
        target_channel_url TEXT DEFAULT '',
        guide_steps TEXT DEFAULT '[]',
        content_requirements TEXT DEFAULT '',
        reward_type TEXT NOT NULL DEFAULT 'CODE',
        reward_value REAL NOT NULL DEFAULT 0,
        reward_pool_id TEXT DEFAULT '',
        quota INTEGER NOT NULL DEFAULT 10,
        completed_count INTEGER NOT NULL DEFAULT 0,
        min_account_age_days INTEGER NOT NULL DEFAULT 0,
        max_resubmissions INTEGER NOT NULL DEFAULT 2,
        review_mode TEXT NOT NULL DEFAULT 'AI_ASSISTED',
        ai_prompt_guidelines TEXT DEFAULT '',
        allowed_domains TEXT DEFAULT 'facebook.com,fb.com,fb.watch',
        recurrence_type TEXT NOT NULL DEFAULT 'ONCE',
        start_time TEXT DEFAULT '',
        end_time TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      , views INTEGER NOT NULL DEFAULT 0, resubmission_cooldown_seconds INTEGER NOT NULL DEFAULT 60);
CREATE TABLE order_purchase_guards (
        order_id TEXT PRIMARY KEY,
        balance_ok INTEGER NOT NULL,
        stock_ok INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE order_risk_acknowledgements (
      id TEXT PRIMARY KEY,
      order_id TEXT DEFAULT NULL,
      parent_order_id TEXT DEFAULT NULL,
      buyer_member_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      risk_tier TEXT NOT NULL,
      risk_score INTEGER NOT NULL DEFAULT 0,
      acknowledged_at TEXT NOT NULL DEFAULT (datetime('now')),
      ip_hash TEXT DEFAULT NULL
    );
CREATE TABLE order_stock_validation (
  order_id TEXT PRIMARY KEY,
  verified INTEGER NOT NULL
);
CREATE TABLE orders (
    id TEXT PRIMARY KEY,
    order_code TEXT UNIQUE NOT NULL,
    user_id TEXT,
    product_id TEXT NOT NULL,
    variant_id TEXT,
    product_title TEXT NOT NULL,
    product_type TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_price INTEGER NOT NULL,
    subtotal_amount INTEGER NOT NULL,
    shipping_fee INTEGER NOT NULL DEFAULT 0,
    discount_amount INTEGER NOT NULL DEFAULT 0,
    voucher_code TEXT,
    freeship_voucher_code TEXT,
    total_amount INTEGER NOT NULL,
    payment_method TEXT NOT NULL DEFAULT 'vietqr',
    payment_status TEXT NOT NULL DEFAULT 'PENDING',
    shipping_status TEXT NOT NULL DEFAULT 'PENDING',
    shipping_carrier TEXT,
    tracking_code TEXT,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    customer_email TEXT,
    shipping_address TEXT,
    shipping_city TEXT,
    shipping_district TEXT,
    shipping_ward TEXT,
    shipping_notes TEXT,
    delivered_codes_json TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  , original_price INTEGER, price_paid INTEGER, discount_type TEXT, price_rule TEXT, expires_at TEXT, paid_at TEXT, sepay_transaction_id TEXT, idempotency_key TEXT, member_id TEXT, buyer_email TEXT, status TEXT NOT NULL DEFAULT 'PENDING', delivered_codes TEXT NOT NULL DEFAULT '', balance_before INTEGER NOT NULL DEFAULT 0, balance_after INTEGER NOT NULL DEFAULT 0, escrow_status TEXT DEFAULT 'NONE', hold_until TEXT, released_at TEXT, seller_id TEXT, dispute_reason TEXT, dispute_detail TEXT, supplier_seller_id TEXT DEFAULT NULL, is_affiliate_order INTEGER DEFAULT 0, affiliate_breakdown TEXT DEFAULT NULL);
CREATE TABLE peer_listings (
        id TEXT PRIMARY KEY,
        seller_member_id TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        condition_code TEXT NOT NULL DEFAULT 'GOOD',
        price_vnd INTEGER NOT NULL CHECK (price_vnd >= 1000 AND price_vnd <= 500000000),
        area_label TEXT NOT NULL DEFAULT '',
        delivery_options_json TEXT NOT NULL DEFAULT '["MEETUP"]',
        images_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'DRAFT',
        allow_reopen_after_release INTEGER NOT NULL DEFAULT 1,
        active_trade_id TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE peer_media_assets (
        id TEXT PRIMARY KEY,
        owner_member_id TEXT NOT NULL,
        sha256_hash TEXT NOT NULL,
        content_type TEXT NOT NULL DEFAULT 'image/webp',
        size_bytes INTEGER NOT NULL DEFAULT 0,
        width INTEGER DEFAULT NULL,
        height INTEGER DEFAULT NULL,
        image_base64 TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE peer_offers (
        id TEXT PRIMARY KEY,
        listing_id TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        sender_member_id TEXT NOT NULL,
        recipient_member_id TEXT NOT NULL,
        parent_offer_id TEXT DEFAULT NULL,
        offered_price_vnd INTEGER NOT NULL CHECK (offered_price_vnd >= 1000 AND offered_price_vnd <= 500000000),
        shipping_fee_vnd INTEGER DEFAULT NULL CHECK (shipping_fee_vnd IS NULL OR (shipping_fee_vnd >= 0 AND shipping_fee_vnd <= 50000000)),
        shipping_payer TEXT NOT NULL DEFAULT 'MEETUP',
        delivery_method TEXT NOT NULL DEFAULT 'MEETUP',
        hold_hours INTEGER NOT NULL DEFAULT 24 CHECK (hold_hours >= 1 AND hold_hours <= 168),
        note TEXT DEFAULT NULL,
        expires_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE peer_trade_events (
        id TEXT PRIMARY KEY,
        listing_id TEXT NOT NULL,
        offer_id TEXT DEFAULT NULL,
        trade_id TEXT DEFAULT NULL,
        actor_member_id TEXT DEFAULT NULL,
        actor_role TEXT NOT NULL,
        event_type TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE peer_trade_reports (
        id TEXT PRIMARY KEY,
        reporter_member_id TEXT NOT NULL,
        reporter_role TEXT NOT NULL,
        listing_id TEXT NOT NULL,
        offer_id TEXT DEFAULT NULL,
        trade_id TEXT NOT NULL,
        event_id TEXT DEFAULT NULL,
        reason_code TEXT NOT NULL,
        reason_detail TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OPEN',
        admin_resolution TEXT DEFAULT NULL,
        resolved_by TEXT DEFAULT NULL,
        resolved_by_name TEXT DEFAULT NULL,
        resolved_at TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE peer_trades (
        id TEXT PRIMARY KEY,
        trade_code TEXT NOT NULL UNIQUE,
        listing_id TEXT NOT NULL,
        accepted_offer_id TEXT NOT NULL UNIQUE,
        seller_member_id TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        buyer_member_id TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        item_title_snapshot TEXT NOT NULL,
        item_condition_snapshot TEXT NOT NULL DEFAULT 'GOOD',
        item_area_snapshot TEXT NOT NULL DEFAULT '',
        item_image_snapshot TEXT DEFAULT NULL,
        item_price_vnd INTEGER NOT NULL CHECK (item_price_vnd >= 1000 AND item_price_vnd <= 500000000),
        platform_fee_vnd INTEGER NOT NULL DEFAULT 0 CHECK (platform_fee_vnd = 0),
        shipping_fee_vnd INTEGER DEFAULT NULL CHECK (shipping_fee_vnd IS NULL OR (shipping_fee_vnd >= 0 AND shipping_fee_vnd <= 50000000)),
        shipping_payer TEXT NOT NULL DEFAULT 'MEETUP',
        delivery_method TEXT NOT NULL DEFAULT 'MEETUP',
        meeting_details_private TEXT DEFAULT NULL,
        hold_hours INTEGER NOT NULL DEFAULT 24,
        hold_expires_at TEXT NOT NULL,
        locked_at TEXT NOT NULL,
        seller_confirmed_delivered_at TEXT DEFAULT NULL,
        buyer_confirmed_received_at TEXT DEFAULT NULL,
        canceled_by_member_id TEXT DEFAULT NULL,
        cancel_reason TEXT DEFAULT NULL,
        status TEXT NOT NULL DEFAULT 'RESERVED',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE platform_leads (
    id TEXT PRIMARY KEY,
    lead_code TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL,
    package_type TEXT NOT NULL,
    domain_requested TEXT,
    industry_focus TEXT,
    note TEXT,
    status TEXT NOT NULL DEFAULT 'NEW',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE platform_voucher_ledger (
      id TEXT PRIMARY KEY, voucher_id TEXT NOT NULL, voucher_code TEXT NOT NULL, order_id TEXT NOT NULL,
      parent_order_id TEXT DEFAULT NULL, order_table TEXT NOT NULL DEFAULT 'orders',
      buyer_member_id TEXT DEFAULT NULL, seller_id TEXT DEFAULT NULL,
      platform_discount_core INTEGER NOT NULL, gross_amount_core INTEGER NOT NULL, net_amount_core INTEGER NOT NULL,
      note TEXT DEFAULT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE product_reviews (
            id TEXT PRIMARY KEY,
            product_id TEXT NOT NULL,
            user_id TEXT NOT NULL,
            user_name TEXT,
            rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
            comment TEXT,
            status TEXT NOT NULL DEFAULT 'pending',
            admin_note TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(product_id, user_id)
          );
CREATE TABLE product_trial_grants (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      buyer_member_id TEXT NOT NULL,
      trial_mode TEXT NOT NULL,
      trial_token TEXT DEFAULT NULL,
      trial_max_calls INTEGER NOT NULL DEFAULT 3,
      trial_calls_used INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
CREATE TABLE product_variants (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    sku TEXT UNIQUE NOT NULL,
    variant_name TEXT NOT NULL,
    attributes_json TEXT,
    price INTEGER NOT NULL,
    original_price INTEGER,
    stock_quantity INTEGER NOT NULL DEFAULT 0,
    image_url TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
  );
CREATE TABLE products (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    industry_id TEXT NOT NULL,
    category_id TEXT,
    product_type TEXT NOT NULL DEFAULT 'physical',
    original_price INTEGER NOT NULL DEFAULT 0,
    current_price INTEGER NOT NULL DEFAULT 0,
    discount_percent INTEGER NOT NULL DEFAULT 0,
    stock_quantity INTEGER NOT NULL DEFAULT 0,
    thumbnail_url TEXT,
    images_json TEXT,
    description TEXT,
    specifications_json TEXT,
    brand_name TEXT,
    rating_avg REAL NOT NULL DEFAULT 5.0,
    rating_count INTEGER NOT NULL DEFAULT 0,
    sold_count INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  , weight_grams INTEGER, warehouse_address TEXT);
CREATE TABLE reconciliation_exceptions (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        source TEXT NOT NULL,
        reference_id TEXT NOT NULL,
        expected_amount REAL NOT NULL DEFAULT 0,
        actual_amount REAL NOT NULL DEFAULT 0,
        suggested_cause TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OPEN',
        resolved_by TEXT,
        resolved_note TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE reconciliation_runs (
        id TEXT PRIMARY KEY,
        run_date TEXT NOT NULL,
        total_orders INTEGER NOT NULL DEFAULT 0,
        total_sepay_transactions INTEGER NOT NULL DEFAULT 0,
        total_ledger_lines INTEGER NOT NULL DEFAULT 0,
        matched_count INTEGER NOT NULL DEFAULT 0,
        exception_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'COMPLETED',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE risk_admin_overrides (
          shop_id TEXT NOT NULL DEFAULT '*',
          id_hash TEXT NOT NULL,
          id_type TEXT NOT NULL,
          source TEXT NOT NULL DEFAULT '*',
          action TEXT NOT NULL DEFAULT 'CLEARED',
          cleared_report_count INTEGER NOT NULL DEFAULT 0,
          note TEXT DEFAULT NULL,
          admin_id TEXT DEFAULT NULL,
          admin_name TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (shop_id, id_hash, source)
        );
CREATE TABLE risk_decision_logs (
      id TEXT PRIMARY KEY,
      seller_id TEXT DEFAULT NULL,
      actor_id TEXT DEFAULT NULL,
      actor_name TEXT DEFAULT NULL,
      event_type TEXT NOT NULL,
      previous_tier TEXT DEFAULT NULL,
      new_tier TEXT DEFAULT NULL,
      previous_score INTEGER DEFAULT NULL,
      new_score INTEGER DEFAULT NULL,
      hard_block_reason TEXT DEFAULT NULL,
      details_json TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE risk_review_queue (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      risk_tier TEXT NOT NULL,
      risk_score INTEGER NOT NULL DEFAULT 0,
      hard_block_reason TEXT DEFAULT NULL,
      trigger_source TEXT NOT NULL DEFAULT 'REALTIME',
      id_hash TEXT DEFAULT NULL,
      id_type TEXT DEFAULT NULL,
      report_count_snapshot INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      reviewer_id TEXT DEFAULT NULL,
      reviewer_name TEXT DEFAULT NULL,
      review_note TEXT DEFAULT NULL,
      reviewed_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE scam_expire_recompute_jobs (
        id TEXT PRIMARY KEY,
        report_id TEXT NOT NULL UNIQUE,
        id_hash TEXT NOT NULL,
        id_type TEXT NOT NULL,
        source TEXT NOT NULL,
        audit_log_id TEXT NOT NULL,
        actor_id TEXT DEFAULT NULL,
        actor_name TEXT DEFAULT NULL,
        reason TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        phase TEXT NOT NULL DEFAULT 'LINK_LOOKUP',
        target_seller_ids_json TEXT NOT NULL DEFAULT '[]',
        completed_seller_ids_json TEXT NOT NULL DEFAULT '[]',
        failed_sellers_json TEXT NOT NULL DEFAULT '[]',
        attempt_count INTEGER NOT NULL DEFAULT 0,
        last_error TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        completed_at TEXT DEFAULT NULL
      , lease_token TEXT DEFAULT NULL, lease_expires_at TEXT DEFAULT NULL, max_attempts INTEGER NOT NULL DEFAULT 5);
CREATE TABLE scam_identifier_reports (
      id TEXT PRIMARY KEY,
      id_hash TEXT NOT NULL,
      id_type TEXT NOT NULL,
      source TEXT NOT NULL,
      raw_preview TEXT DEFAULT NULL,
      bank_bin TEXT DEFAULT NULL,
      report_count INTEGER NOT NULL DEFAULT 1,
      severity TEXT NOT NULL DEFAULT 'COMMUNITY',
      is_official INTEGER NOT NULL DEFAULT 0,
      hash_version INTEGER NOT NULL DEFAULT 1,
      last_reported_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')), first_seen_at TEXT DEFAULT NULL, last_synced_at TEXT DEFAULT NULL, last_sync_run_id TEXT DEFAULT NULL, status TEXT NOT NULL DEFAULT 'REPORTED', expire_audit_id TEXT DEFAULT NULL, expired_at TEXT DEFAULT NULL, expired_by TEXT DEFAULT NULL, expire_reason TEXT DEFAULT NULL,
      UNIQUE(id_hash, id_type, source)
    );
CREATE TABLE scam_sync_state (
      source_key TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'IDLE',
      last_cursor TEXT DEFAULT NULL,
      last_run_at TEXT DEFAULT NULL,
      last_success_at TEXT DEFAULT NULL,
      last_cycle_date TEXT DEFAULT NULL,
      items_processed INTEGER NOT NULL DEFAULT 0,
      last_error TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    , current_run_id TEXT DEFAULT NULL);
CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));
CREATE TABLE security_logs (
        id TEXT PRIMARY KEY,
        actor_name TEXT,
        actor_email TEXT,
        action TEXT NOT NULL,
        target_id TEXT,
        target_user TEXT,
        ip_address TEXT,
        severity TEXT NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO', 'WARN', 'CRITICAL')),
        details TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE seller_affiliate_call_logs (
            id TEXT PRIMARY KEY,
            partnership_id TEXT,
            caller_seller_id TEXT,
            key_prefix TEXT,
            endpoint TEXT NOT NULL,
            method TEXT NOT NULL,
            ip_address TEXT,
            status_code INTEGER NOT NULL,
            response_time_ms INTEGER DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
CREATE TABLE seller_affiliate_listings (
            id TEXT PRIMARY KEY,
            partnership_id TEXT NOT NULL,
            supplier_seller_id TEXT NOT NULL,
            reseller_seller_id TEXT NOT NULL,
            supplier_product_id TEXT NOT NULL,
            reseller_product_id TEXT NOT NULL,
            markup_type TEXT NOT NULL DEFAULT 'PERCENT',
            markup_value REAL NOT NULL DEFAULT 0,
            price_mode TEXT NOT NULL DEFAULT 'FORMULA',
            locked_price INTEGER,
            show_supplier INTEGER NOT NULL DEFAULT 1,
            status TEXT NOT NULL DEFAULT 'ACTIVE',
            price_warning TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
CREATE TABLE seller_affiliate_partnerships (
            id TEXT PRIMARY KEY,
            supplier_seller_id TEXT NOT NULL,
            reseller_seller_id TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'PENDING',
            api_key_hash TEXT NOT NULL,
            api_key_prefix TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            revoked_at TEXT
          , one_time_raw_key TEXT DEFAULT NULL, settlement_mode TEXT NOT NULL DEFAULT 'SUPPLIER_DIRECT', reseller_credit_limit_vnd INTEGER NOT NULL DEFAULT 0, open_reseller_debt_vnd INTEGER NOT NULL DEFAULT 0, open_supplier_commission_owed_vnd INTEGER NOT NULL DEFAULT 0, settlement_paused INTEGER NOT NULL DEFAULT 0);
CREATE TABLE seller_affiliate_settlements (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL UNIQUE,
      order_code TEXT NOT NULL,
      partnership_id TEXT NOT NULL,
      supplier_seller_id TEXT NOT NULL,
      reseller_seller_id TEXT NOT NULL,
      settlement_mode TEXT NOT NULL,
      debtor_seller_id TEXT NOT NULL,
      creditor_seller_id TEXT NOT NULL,
      gross_amount_vnd INTEGER NOT NULL DEFAULT 0,
      settlement_amount_vnd INTEGER NOT NULL DEFAULT 0,
      payment_channel TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'OWED',
      payment_reference TEXT NOT NULL DEFAULT '',
      payment_note TEXT NOT NULL DEFAULT '',
      marked_paid_at TEXT,
      marked_paid_by TEXT,
      confirmed_at TEXT,
      confirmed_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_affiliate_sync_logs (
            id TEXT PRIMARY KEY,
            supplier_product_id TEXT NOT NULL,
            change_type TEXT NOT NULL,
            old_value TEXT,
            new_value TEXT,
            affected_resellers_count INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
CREATE TABLE seller_alipay_config (
      seller_id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      provider_mode TEXT NOT NULL DEFAULT 'STRIPE_ALIPAY',
      app_id TEXT NOT NULL DEFAULT '',
      merchant_id TEXT NOT NULL DEFAULT '',
      private_key_encrypted TEXT DEFAULT NULL,
      private_key_prefix TEXT DEFAULT NULL,
      public_key_encrypted TEXT DEFAULT NULL,
      public_key_prefix TEXT DEFAULT NULL,
      webhook_secret_encrypted TEXT DEFAULT NULL,
      webhook_secret_prefix TEXT DEFAULT NULL,
      settlement_currency TEXT NOT NULL DEFAULT 'CNY',
      environment TEXT NOT NULL DEFAULT 'sandbox',
      is_active INTEGER NOT NULL DEFAULT 0,
      admin_locked INTEGER NOT NULL DEFAULT 0,
      admin_lock_reason TEXT DEFAULT NULL,
      connection_verified INTEGER NOT NULL DEFAULT 0,
      last_verified_at TEXT DEFAULT NULL,
      last_webhook_at TEXT DEFAULT NULL,
      unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
      unauth_fail_window_started_at TEXT DEFAULT NULL,
      fee_debt_core INTEGER NOT NULL DEFAULT 0,
      total_orders INTEGER NOT NULL DEFAULT 0,
      total_volume_vnd INTEGER NOT NULL DEFAULT 0,
      total_fee_vnd INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_alipay_payment_sessions (
      session_key TEXT PRIMARY KEY,
      parent_order_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      provider_mode TEXT NOT NULL DEFAULT 'STRIPE_ALIPAY',
      order_ref TEXT NOT NULL,
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      currency_foreign TEXT NOT NULL DEFAULT 'CNY',
      amount_minor_units INTEGER NOT NULL DEFAULT 0,
      fx_rate_vnd REAL NOT NULL DEFAULT 3550,
      fx_spread_pct REAL NOT NULL DEFAULT 0.5,
      pay_url TEXT NOT NULL,
      qr_code_url TEXT DEFAULT NULL,
      deeplink TEXT DEFAULT NULL,
      provider_session_id TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_alipay_transactions (
      id TEXT PRIMARY KEY,
      order_id TEXT DEFAULT NULL,
      parent_order_id TEXT DEFAULT NULL,
      shop_id TEXT NOT NULL,
      buyer_member_id TEXT DEFAULT NULL,
      provider_mode TEXT NOT NULL DEFAULT 'STRIPE_ALIPAY',
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      currency_foreign TEXT NOT NULL DEFAULT 'CNY',
      expected_minor_units INTEGER NOT NULL DEFAULT 0,
      paid_minor_units INTEGER NOT NULL DEFAULT 0,
      gateway_trans_id TEXT NOT NULL,
      gateway_fee_vnd INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      exception_code TEXT DEFAULT NULL,
      raw_payload_hash TEXT DEFAULT NULL,
      seller_resolution_note TEXT DEFAULT NULL,
      resolved_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(provider_mode, gateway_trans_id)
    );
CREATE TABLE seller_api_call_logs (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            key_id TEXT,
            auth_type TEXT NOT NULL,
            endpoint TEXT NOT NULL,
            method TEXT NOT NULL,
            status_code INTEGER NOT NULL,
            ip_address TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
CREATE TABLE seller_api_key_devices (
      id TEXT PRIMARY KEY,
      key_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      device_id TEXT NOT NULL DEFAULT '',
      first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      is_blocked INTEGER NOT NULL DEFAULT 0
    );
CREATE TABLE seller_api_keys (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            name TEXT NOT NULL,
            key_hash TEXT NOT NULL UNIQUE,
            key_prefix TEXT NOT NULL,
            scope TEXT NOT NULL DEFAULT 'FULL',
            is_active INTEGER NOT NULL DEFAULT 1,
            call_count INTEGER NOT NULL DEFAULT 0,
            last_used_at TEXT DEFAULT '',
            last_used_endpoint TEXT DEFAULT '',
            last_used_ip TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            revoked_at TEXT
          , max_devices INTEGER NOT NULL DEFAULT 1);
CREATE TABLE seller_app_authorizations (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            app_id TEXT NOT NULL,
            app_name TEXT NOT NULL,
            token_hash TEXT NOT NULL UNIQUE,
            token_prefix TEXT NOT NULL,
            scope TEXT NOT NULL DEFAULT 'FULL',
            status TEXT NOT NULL DEFAULT 'PENDING',
            call_count INTEGER NOT NULL DEFAULT 0,
            last_used_at TEXT DEFAULT '',
            last_used_endpoint TEXT DEFAULT '',
            approved_at TEXT,
            revoked_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
CREATE TABLE seller_billing_alert_logs (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          subscription_id TEXT,
          cycle_id TEXT,
          event_type TEXT NOT NULL,
          channel TEXT NOT NULL,
          delivery_status TEXT NOT NULL,
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          payload_json TEXT,
          error_message TEXT,
          is_read INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
CREATE TABLE seller_billing_alert_settings (
          seller_id TEXT PRIMARY KEY,
          channels_json TEXT NOT NULL DEFAULT '{"inApp":true,"chat":true,"telegram":false,"webhook":true}',
          events_json TEXT NOT NULL DEFAULT '{"payment_verified":true,"payment_mismatch":true,"cycle_expiring_soon":true,"overdue_cut_required":true,"sepay_gateway_issue":true}',
          telegram_chat_id TEXT,
          telegram_bot_token_encrypted TEXT,
          webhook_ids_json TEXT NOT NULL DEFAULT '[]',
          default_grace_minutes INTEGER NOT NULL DEFAULT 60,
          default_remind_before_minutes INTEGER NOT NULL DEFAULT 120,
          postpaid_max_unpaid_cycles INTEGER NOT NULL DEFAULT 1,
          cooldown_minutes INTEGER NOT NULL DEFAULT 30,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
CREATE TABLE seller_billing_cycles (
          id TEXT PRIMARY KEY,
          subscription_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          buyer_member_id TEXT NOT NULL,
          cycle_no INTEGER NOT NULL,
          amount_vnd INTEGER NOT NULL,
          invoice_memo_code TEXT NOT NULL UNIQUE,
          period_start TEXT NOT NULL,
          period_end TEXT NOT NULL,
          due_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          matched_sepay_tx_id TEXT,
          paid_at TEXT,
          reminded_at TEXT,
          cut_alert_sent_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
CREATE TABLE seller_billing_subscriptions (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          buyer_member_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          origin_order_id TEXT,
          origin_order_code TEXT,
          billing_mode TEXT NOT NULL DEFAULT 'PREPAID_CYCLE',
          interval_hours INTEGER NOT NULL DEFAULT 24,
          unit_price_core INTEGER NOT NULL,
          deposit_core INTEGER NOT NULL DEFAULT 0,
          grace_minutes INTEGER NOT NULL DEFAULT 60,
          remind_before_minutes INTEGER NOT NULL DEFAULT 120,
          external_service_ref TEXT,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          current_period_start TEXT NOT NULL,
          current_period_end TEXT NOT NULL,
          next_due_at TEXT NOT NULL,
          last_paid_at TEXT,
          overdue_since TEXT,
          shop_cut_acknowledged_at TEXT,
          shop_note TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
CREATE TABLE seller_code_views (
        id TEXT PRIMARY KEY,
        code_id TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        viewer_member_id TEXT NOT NULL,
        viewer_name TEXT,
        ip_address TEXT,
        viewed_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE seller_codes (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        code_encrypted TEXT NOT NULL,
        code_hash TEXT,
        status TEXT NOT NULL DEFAULT 'IN_STOCK',
        order_id TEXT,
        batch_id TEXT,
        sold_at TEXT,
        reported_at TEXT,
        recalled_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      );
CREATE TABLE seller_core_payment_attempts (
        id TEXT PRIMARY KEY,
        parent_order_id TEXT NOT NULL,
        buyer_member_id TEXT NOT NULL,
        amount_core REAL NOT NULL,
        status TEXT NOT NULL DEFAULT 'LOCKED'
          CHECK (status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'SETTLED', 'COMPENSATING', 'COMPENSATED', 'NEEDS_RECONCILIATION')),
        voucher_code TEXT DEFAULT NULL,
        voucher_id TEXT DEFAULT NULL,
        voucher_discount_core REAL NOT NULL DEFAULT 0,
        debited_at TEXT DEFAULT NULL,
        fulfilled_at TEXT DEFAULT NULL,
        settled_at TEXT DEFAULT NULL,
        compensated_at TEXT DEFAULT NULL,
        lease_expires_at TEXT NOT NULL,
        hold_recorded_order_ids_json TEXT NOT NULL DEFAULT '[]',
        last_error TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      , lease_owner_token TEXT DEFAULT NULL, voucher_released_at TEXT DEFAULT NULL);
CREATE TABLE seller_crypto_config (
      seller_id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'NOWPAYMENTS',
      merchant_id TEXT NOT NULL DEFAULT '',
      api_key_encrypted TEXT DEFAULT NULL,
      api_key_prefix TEXT DEFAULT NULL,
      ipn_secret_encrypted TEXT DEFAULT NULL,
      ipn_secret_prefix TEXT DEFAULT NULL,
      public_key_encrypted TEXT DEFAULT NULL,
      public_key_prefix TEXT DEFAULT NULL,
      accepted_currencies TEXT NOT NULL DEFAULT 'USDTTRC20,USDTBEP20,USDTSOL,USDC,BTC',
      settlement_currency TEXT NOT NULL DEFAULT 'USD',
      min_order_usd REAL NOT NULL DEFAULT 2.0,
      underpaid_tolerance_pct REAL NOT NULL DEFAULT 0.0,
      environment TEXT NOT NULL DEFAULT 'sandbox',
      is_active INTEGER NOT NULL DEFAULT 0,
      admin_locked INTEGER NOT NULL DEFAULT 0,
      admin_lock_reason TEXT DEFAULT NULL,
      connection_verified INTEGER NOT NULL DEFAULT 0,
      last_verified_at TEXT DEFAULT NULL,
      last_webhook_at TEXT DEFAULT NULL,
      unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
      unauth_fail_window_started_at TEXT DEFAULT NULL,
      fee_debt_core INTEGER NOT NULL DEFAULT 0,
      total_orders INTEGER NOT NULL DEFAULT 0,
      total_volume_vnd INTEGER NOT NULL DEFAULT 0,
      total_fee_vnd INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    , x402_wallet_address TEXT DEFAULT NULL, x402_network TEXT DEFAULT NULL);
CREATE TABLE seller_crypto_payment_sessions (
      session_key TEXT PRIMARY KEY,
      parent_order_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'NOWPAYMENTS',
      order_ref TEXT NOT NULL,
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      amount_usd_cents INTEGER NOT NULL DEFAULT 0,
      fx_rate_vnd_per_usd REAL NOT NULL DEFAULT 25500,
      fx_spread_pct REAL NOT NULL DEFAULT 0.5,
      pay_currency TEXT NOT NULL DEFAULT 'USDTTRC20',
      pay_amount_crypto TEXT DEFAULT NULL,
      pay_address TEXT DEFAULT NULL,
      pay_url TEXT NOT NULL,
      qr_code_url TEXT DEFAULT NULL,
      deeplink TEXT DEFAULT NULL,
      provider_payment_id TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_crypto_transactions (
      id TEXT PRIMARY KEY,
      order_id TEXT DEFAULT NULL,
      parent_order_id TEXT DEFAULT NULL,
      shop_id TEXT NOT NULL,
      buyer_member_id TEXT DEFAULT NULL,
      provider TEXT NOT NULL DEFAULT 'NOWPAYMENTS',
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      expected_usd_cents INTEGER NOT NULL DEFAULT 0,
      paid_usd_cents INTEGER NOT NULL DEFAULT 0,
      pay_currency TEXT DEFAULT NULL,
      pay_amount_crypto TEXT DEFAULT NULL,
      tx_hash TEXT DEFAULT NULL,
      gateway_trans_id TEXT NOT NULL,
      gateway_fee_vnd INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      exception_code TEXT DEFAULT NULL,
      raw_payload_hash TEXT DEFAULT NULL,
      seller_resolution_note TEXT DEFAULT NULL,
      resolved_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(provider, gateway_trans_id)
    );
CREATE TABLE seller_deal_hunter_configs (
    seller_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    approval_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
    approved_by TEXT DEFAULT NULL,
    approved_at TEXT DEFAULT NULL,
    admin_locked INTEGER NOT NULL DEFAULT 0,
    lock_reason TEXT DEFAULT NULL,
    credential_mode TEXT NOT NULL DEFAULT 'PLATFORM_POOL' CHECK (credential_mode IN ('PLATFORM_POOL', 'SELLER_CUSTOM')),
    encrypted_credentials_json TEXT NOT NULL DEFAULT '',
    mech_internal_shop_match INTEGER NOT NULL DEFAULT 1,
    mech_cross_platform_compare INTEGER NOT NULL DEFAULT 1,
    mech_core_cashback INTEGER NOT NULL DEFAULT 1,
    mech_hidden_vouchers INTEGER NOT NULL DEFAULT 1,
    mech_video_live_deals INTEGER NOT NULL DEFAULT 1,
    admin_override_json TEXT NOT NULL DEFAULT '{}',
    custom_split_json TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE seller_discord_bot_sessions (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      parent_order_id TEXT NOT NULL,
      order_id TEXT NOT NULL UNIQUE,
      order_code TEXT NOT NULL,
      bot_mode TEXT NOT NULL CHECK (bot_mode IN ('PLATFORM_SHARED', 'BYO_BOT')),
      application_id TEXT NOT NULL,
      discord_user_id TEXT NOT NULL,
      guild_id TEXT DEFAULT NULL,
      channel_id TEXT DEFAULT NULL,
      interaction_token_encrypted TEXT DEFAULT NULL,
      token_expires_at TEXT NOT NULL,
      x402_pending_tx_hash TEXT DEFAULT NULL,
      dispute_id TEXT DEFAULT NULL,
      delivery_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (delivery_status IN ('PENDING', 'DELIVERED_EPHEMERAL', 'DELIVERED_DM', 'EXPIRED_WEB_ONLY', 'CANCELLED_EXPIRED')),
      delivered_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_discord_bot_updates (
      bot_scope_key TEXT NOT NULL,
      interaction_id TEXT NOT NULL,
      received_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (bot_scope_key, interaction_id)
    );
CREATE TABLE seller_discord_bots (
      seller_id TEXT PRIMARY KEY,
      mode TEXT NOT NULL DEFAULT 'PLATFORM_SHARED' CHECK (mode IN ('PLATFORM_SHARED', 'BYO_BOT', 'BOTH')),
      bot_public_id TEXT UNIQUE DEFAULT NULL,
      application_id TEXT UNIQUE DEFAULT NULL,
      public_key TEXT UNIQUE DEFAULT NULL,
      bot_token_encrypted TEXT DEFAULT NULL,
      bot_token_hash TEXT UNIQUE DEFAULT NULL,
      bot_token_prefix TEXT DEFAULT NULL,
      bot_username TEXT DEFAULT NULL,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      approval_status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
      approval_note TEXT DEFAULT NULL,
      approved_by TEXT DEFAULT NULL,
      approved_at TEXT DEFAULT NULL,
      admin_locked INTEGER NOT NULL DEFAULT 0,
      admin_lock_reason TEXT DEFAULT NULL,
      admin_locked_by TEXT DEFAULT NULL,
      admin_locked_at TEXT DEFAULT NULL,
      default_lang TEXT NOT NULL DEFAULT 'vi' CHECK (default_lang IN ('vi', 'en', 'zh', 'th', 'lo', 'ru')),
      welcome_message_vi TEXT DEFAULT NULL,
      welcome_message_en TEXT DEFAULT NULL,
      support_contact TEXT DEFAULT NULL,
      owner_webhook_url_encrypted TEXT DEFAULT NULL,
      owner_webhook_prefix TEXT DEFAULT NULL,
      notify_new_order INTEGER NOT NULL DEFAULT 1,
      notify_low_stock INTEGER NOT NULL DEFAULT 1,
      notify_new_dispute INTEGER NOT NULL DEFAULT 1,
      commands_synced_at TEXT DEFAULT NULL,
      last_interaction_at TEXT DEFAULT NULL,
      last_error TEXT DEFAULT NULL,
      total_bot_orders INTEGER NOT NULL DEFAULT 0,
      total_bot_revenue_vnd REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_discord_guild_links (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      guild_id TEXT NOT NULL UNIQUE,
      guild_name TEXT DEFAULT NULL,
      channel_id TEXT DEFAULT NULL,
      panel_message_id TEXT DEFAULT NULL,
      bot_mode TEXT NOT NULL DEFAULT 'PLATFORM_SHARED' CHECK (bot_mode IN ('PLATFORM_SHARED', 'BYO_BOT')),
      linked_by_discord_user_id TEXT NOT NULL,
      linked_at TEXT NOT NULL DEFAULT (datetime('now')),
      is_active INTEGER NOT NULL DEFAULT 1
    );
CREATE TABLE seller_discord_link_tokens (
      token_hash TEXT PRIMARY KEY,
      token_prefix TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      created_by_member_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT DEFAULT NULL,
      used_guild_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE "seller_disputes" (
            id TEXT PRIMARY KEY,
            order_id TEXT NOT NULL,
            buyer_member_id TEXT NOT NULL,
            seller_id TEXT NOT NULL,
            reason TEXT NOT NULL,
            detail TEXT,
            seller_response TEXT,
            seller_replacement_code TEXT,
            seller_responded_at TEXT,
            status TEXT NOT NULL DEFAULT 'OPEN',
            resolved_by TEXT,
            resolution_note TEXT,
            is_flagged_abusive INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')), seller_sla_deadline_at TEXT DEFAULT NULL, sla_breached_at TEXT DEFAULT NULL, evidence_json TEXT DEFAULT NULL, resolution_action TEXT DEFAULT NULL,
            UNIQUE(order_id, seller_id)
          );
CREATE TABLE seller_disputes_new (
            id TEXT PRIMARY KEY,
            order_id TEXT NOT NULL,
            buyer_member_id TEXT NOT NULL,
            seller_id TEXT NOT NULL,
            reason TEXT NOT NULL,
            detail TEXT,
            seller_response TEXT,
            seller_replacement_code TEXT,
            seller_responded_at TEXT,
            status TEXT NOT NULL DEFAULT 'OPEN',
            resolved_by TEXT,
            resolution_note TEXT,
            is_flagged_abusive INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(order_id, seller_id)
          );
CREATE TABLE seller_event_webhook_logs (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      event_id TEXT NOT NULL,
      http_status INTEGER DEFAULT NULL,
      duration_ms INTEGER DEFAULT NULL,
      outcome TEXT NOT NULL,
      error_summary TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_event_webhooks (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL UNIQUE,
      target_url TEXT NOT NULL,
      events_json TEXT NOT NULL DEFAULT '["order.paid"]',
      signing_secret_enc TEXT NOT NULL,
      signing_secret_prefix TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      circuit_open_until TEXT DEFAULT NULL,
      last_status_code INTEGER DEFAULT NULL,
      last_error TEXT DEFAULT NULL,
      last_delivered_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_ledger (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        order_id TEXT,
        type TEXT NOT NULL,
        amount_core REAL NOT NULL,
        balance_held_after REAL NOT NULL DEFAULT 0,
        balance_available_after REAL NOT NULL DEFAULT 0,
        balance_withdrawn_after REAL NOT NULL DEFAULT 0,
        actor TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE seller_mcp_call_logs (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      order_id TEXT,
      http_status INTEGER,
      duration_ms INTEGER NOT NULL,
      outcome TEXT NOT NULL,
      error_summary TEXT,
      created_at TEXT NOT NULL
    );
CREATE TABLE seller_mcp_endpoints (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      endpoint_url TEXT NOT NULL,
      secret_encrypted TEXT NOT NULL,
      enabled_capabilities TEXT NOT NULL DEFAULT '["INVENTORY","LIVENESS","PROVISION","REVOKE"]',
      status TEXT NOT NULL DEFAULT 'PENDING',
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      circuit_open_until TEXT,
      last_verified_at TEXT,
      last_sync_at TEXT,
      last_error_code TEXT,
      last_error_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
CREATE TABLE seller_media_assets (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          sha256_hash TEXT NOT NULL,
          content_type TEXT NOT NULL DEFAULT 'image/webp',
          size_bytes INTEGER NOT NULL,
          width INTEGER,
          height INTEGER,
          image_base64 TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
CREATE TABLE seller_momo_config (
      seller_id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      partner_code TEXT NOT NULL DEFAULT '',
      access_key_encrypted TEXT DEFAULT NULL,
      access_key_prefix TEXT DEFAULT NULL,
      secret_key_encrypted TEXT DEFAULT NULL,
      secret_key_prefix TEXT DEFAULT NULL,
      webhook_secret_hash TEXT DEFAULT NULL,
      environment TEXT NOT NULL DEFAULT 'sandbox',
      is_active INTEGER NOT NULL DEFAULT 0,
      admin_locked INTEGER NOT NULL DEFAULT 0,
      admin_lock_reason TEXT DEFAULT NULL,
      connection_verified INTEGER NOT NULL DEFAULT 0,
      last_verified_at TEXT DEFAULT NULL,
      last_webhook_at TEXT DEFAULT NULL,
      unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
      unauth_fail_window_started_at TEXT DEFAULT NULL,
      fee_debt_core INTEGER NOT NULL DEFAULT 0,
      total_orders INTEGER NOT NULL DEFAULT 0,
      total_volume_vnd INTEGER NOT NULL DEFAULT 0,
      total_fee_vnd INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_momo_payment_sessions (
      session_key TEXT PRIMARY KEY,
      parent_order_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      order_ref TEXT NOT NULL,
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      pay_url TEXT NOT NULL,
      qr_code_url TEXT DEFAULT NULL,
      deeplink TEXT DEFAULT NULL,
      request_id TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_momo_transactions (
      id TEXT PRIMARY KEY,
      order_id TEXT DEFAULT NULL,
      parent_order_id TEXT DEFAULT NULL,
      shop_id TEXT NOT NULL,
      buyer_member_id TEXT DEFAULT NULL,
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      gateway_trans_id TEXT NOT NULL,
      request_id TEXT DEFAULT NULL,
      pay_type TEXT DEFAULT NULL,
      gateway_fee_vnd INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      exception_code TEXT DEFAULT NULL,
      raw_payload_hash TEXT DEFAULT NULL,
      seller_resolution_note TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    , refund_request_id TEXT DEFAULT NULL);
CREATE TABLE seller_orders (
        id TEXT PRIMARY KEY,
        order_code TEXT NOT NULL UNIQUE,
        buyer_member_id TEXT NOT NULL,
        buyer_name TEXT,
        buyer_email TEXT,
        seller_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        product_name TEXT NOT NULL,
        game_slug TEXT,
        code_id TEXT,
        delivered_code TEXT,
        price_core INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'DELIVERED',
        report_reason TEXT,
        report_note TEXT,
        reported_at TEXT,
        resolution_type TEXT,
        resolution_note TEXT,
        resolved_at TEXT,
        replacement_code_id TEXT,
        replacement_code TEXT,
        expires_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      , parent_order_id TEXT, payment_method TEXT DEFAULT 'CORE', sepay_transaction_id TEXT, hold_until TEXT, released_at TEXT, fee_core REAL DEFAULT 0, refund_core REAL DEFAULT 0, deleted_at TEXT, pending_manual_code INTEGER DEFAULT 0, product_type TEXT DEFAULT 'digital', supplier_seller_id TEXT DEFAULT NULL, is_affiliate_order INTEGER DEFAULT 0, affiliate_breakdown TEXT DEFAULT NULL, payment_channel TEXT DEFAULT 'CORE', shop_qr_group_code TEXT DEFAULT NULL, affiliate_wholesale_reserved_core REAL DEFAULT 0, direct_fee_core REAL DEFAULT 0, selected_variant_json TEXT DEFAULT NULL, buyer_note TEXT DEFAULT NULL, tracking_code TEXT DEFAULT NULL, shipping_carrier TEXT DEFAULT NULL, fulfillment_note TEXT DEFAULT NULL, shipping_address TEXT DEFAULT NULL, voucher_code TEXT DEFAULT NULL, discount_core INTEGER NOT NULL DEFAULT 0, platform_voucher_code TEXT DEFAULT NULL, platform_discount_core INTEGER NOT NULL DEFAULT 0, gateway_fee_core INTEGER NOT NULL DEFAULT 0, gateway_trans_id TEXT DEFAULT NULL, bundle_campaign_id TEXT DEFAULT NULL, bundle_quote_id TEXT DEFAULT NULL, gateway_payee_seller_id TEXT DEFAULT NULL, affiliate_settlement_mode TEXT DEFAULT NULL, affiliate_credit_reserved_vnd INTEGER NOT NULL DEFAULT 0, affiliate_partnership_id TEXT DEFAULT NULL, bounty_id TEXT, bounty_proposal_id TEXT, contract_snapshot_json TEXT DEFAULT NULL);
CREATE TABLE seller_parent_orders (
        id TEXT PRIMARY KEY,
        parent_order_code TEXT UNIQUE,
        buyer_member_id TEXT NOT NULL,
        buyer_email TEXT,
        total_amount INTEGER NOT NULL DEFAULT 0,
        payment_method TEXT NOT NULL DEFAULT 'QR_SEPAY',
        status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      , payment_channel TEXT DEFAULT 'DIRECT_SEPAY', platform_voucher_code TEXT DEFAULT NULL, platform_discount_core INTEGER NOT NULL DEFAULT 0, gateway_fee_core INTEGER NOT NULL DEFAULT 0);
CREATE TABLE seller_product_digital_configs (
            product_id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            delivery_mode TEXT NOT NULL DEFAULT 'INVENTORY',
            webhook_url TEXT,
            warranty_hours INTEGER NOT NULL DEFAULT 24,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          , trial_mode TEXT NOT NULL DEFAULT 'NONE', trial_duration_seconds INTEGER NOT NULL DEFAULT 900, trial_max_calls INTEGER NOT NULL DEFAULT 3, trial_daily_shop_quota INTEGER NOT NULL DEFAULT 20, preview_r2_key TEXT DEFAULT NULL, preview_file_name TEXT DEFAULT NULL, preview_size_bytes INTEGER NOT NULL DEFAULT 0);
CREATE TABLE seller_product_physical_configs (
            product_id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            weight_grams INTEGER NOT NULL,
            length_cm INTEGER NOT NULL DEFAULT 10,
            width_cm INTEGER NOT NULL DEFAULT 10,
            height_cm INTEGER NOT NULL DEFAULT 10,
            warehouse_address TEXT NOT NULL,
            variants_json TEXT,
            cod_allowed INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
CREATE TABLE seller_product_releases (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      version TEXT NOT NULL,
      file_name TEXT NOT NULL,
      r2_key TEXT NOT NULL,
      content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      file_size_bytes INTEGER NOT NULL,
      sha256_hex TEXT NOT NULL,
      changelog TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
CREATE TABLE seller_products (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        game_slug TEXT NOT NULL,
        game_name TEXT,
        name TEXT NOT NULL,
        cover_url TEXT NOT NULL,
        description TEXT,
        price_core INTEGER NOT NULL,
        original_price_core INTEGER,
        ceiling_price_core INTEGER,
        warranty_type TEXT NOT NULL DEFAULT '24H',
        warranty_hours INTEGER NOT NULL DEFAULT 24,
        delivery_type TEXT NOT NULL DEFAULT 'AUTO',
        low_stock_threshold INTEGER NOT NULL DEFAULT 2,
        status TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
        reject_reason TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      , product_type TEXT DEFAULT 'digital', weight_grams INTEGER, warehouse_address TEXT, resell_enabled INTEGER DEFAULT 0, resell_discount_pct REAL DEFAULT 0, resell_commission_pct REAL DEFAULT 0, resell_map_price INTEGER DEFAULT 0, is_affiliate INTEGER DEFAULT 0, origin_seller_id TEXT DEFAULT NULL, origin_product_id TEXT DEFAULT NULL, stock_quantity INTEGER NOT NULL DEFAULT 0, industry_id TEXT DEFAULT 'other', category_name TEXT DEFAULT NULL, shop_category TEXT DEFAULT NULL, sku TEXT DEFAULT NULL, images_json TEXT DEFAULT NULL, specs_json TEXT DEFAULT NULL, variants_json TEXT DEFAULT NULL, fulfillment_mode TEXT DEFAULT 'AUTO_VAULT', buyer_note_prompt TEXT DEFAULT NULL, is_paused INTEGER NOT NULL DEFAULT 0, is_featured INTEGER NOT NULL DEFAULT 0, billing_mode TEXT NOT NULL DEFAULT 'ONE_TIME', billing_interval_hours INTEGER NOT NULL DEFAULT 24, billing_unit_price_core INTEGER, billing_deposit_core INTEGER NOT NULL DEFAULT 0, billing_grace_minutes INTEGER NOT NULL DEFAULT 60, external_url TEXT, external_platform TEXT, external_domain TEXT, outbound_click_count INTEGER NOT NULL DEFAULT 0, rfq_enabled INTEGER NOT NULL DEFAULT 0, rfq_floor_price_core INTEGER DEFAULT NULL, rfq_min_qty INTEGER NOT NULL DEFAULT 1, license_type TEXT NOT NULL DEFAULT 'PERSONAL', artifact_format TEXT DEFAULT NULL, refund_policy_code TEXT NOT NULL DEFAULT 'REPLACE_ON_DEFECT', compatibility_tags_json TEXT NOT NULL DEFAULT '[]', warranty_policy_text TEXT DEFAULT NULL, usage_guide_text TEXT DEFAULT NULL);
CREATE TABLE seller_promo_codes (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      expires_at TEXT NOT NULL,
      used_at TEXT DEFAULT NULL,
      submission_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_promo_submissions (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      verification_code TEXT NOT NULL,
      platform TEXT NOT NULL,
      raw_url TEXT NOT NULL,
      canonical_url TEXT NOT NULL,
      normalized_url_hash TEXT NOT NULL,
      fetched_title TEXT DEFAULT '',
      fetched_author TEXT DEFAULT '',
      author_url TEXT DEFAULT '',
      author_key_hash TEXT DEFAULT '',
      fetched_excerpt TEXT DEFAULT '',
      content_length INTEGER NOT NULL DEFAULT 0,
      rule_score INTEGER NOT NULL DEFAULT 0,
      ai_score INTEGER NOT NULL DEFAULT 0,
      final_score INTEGER NOT NULL DEFAULT 0,
      scoring_mode TEXT NOT NULL DEFAULT 'HYBRID_AI',
      awarded_days INTEGER NOT NULL DEFAULT 0,
      effective_days_added REAL NOT NULL DEFAULT 0,
      prev_expires_at TEXT DEFAULT NULL,
      next_expires_at TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'REJECTED',
      reject_code TEXT DEFAULT NULL,
      reject_reason TEXT DEFAULT NULL,
      ai_reasoning TEXT DEFAULT '',
      audit_due_at TEXT DEFAULT NULL,
      audit_status TEXT NOT NULL DEFAULT 'SKIPPED',
      audit_retry_count INTEGER NOT NULL DEFAULT 0,
      audited_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_qr_gateways (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      shop_id TEXT,
      provider_code TEXT NOT NULL,
      preset_code TEXT NOT NULL DEFAULT '',
      engine_type TEXT NOT NULL CHECK (engine_type IN ('LOCAL_EMVCO', 'API_DYNAMIC_QR', 'BALANCE_WEBHOOK', 'SLIP_OCR')),
      display_label TEXT NOT NULL,
      settlement_currency TEXT NOT NULL,
      match_mode TEXT NOT NULL DEFAULT 'MEMO_AND_AMOUNT' CHECK (match_mode IN ('MEMO_AND_AMOUNT', 'EXACT_AMOUNT_ONLY', 'API_ORDER_ID', 'SLIP_OCR_VERIFY', 'MANUAL_CONFIRM')),
      public_account_json TEXT NOT NULL DEFAULT '{}',
      credentials_encrypted TEXT,
      webhook_secret_hash TEXT,
      is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
      admin_locked INTEGER NOT NULL DEFAULT 0 CHECK (admin_locked IN (0, 1)),
      admin_lock_reason TEXT,
      priority_order INTEGER NOT NULL DEFAULT 100,
      last_verified_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      CHECK ((provider_code = 'CUSTOM_WEBHOOK' AND length(preset_code) > 0) OR (provider_code <> 'CUSTOM_WEBHOOK' AND preset_code = '')),
      UNIQUE(seller_id, provider_code, preset_code)
    );
CREATE TABLE seller_qr_payment_intents (
      id TEXT PRIMARY KEY,
      parent_order_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      order_ids_json TEXT NOT NULL,
      gateway_id TEXT NOT NULL,
      provider_code TEXT NOT NULL,
      preset_code TEXT NOT NULL DEFAULT '',
      engine_type TEXT NOT NULL,
      match_mode TEXT NOT NULL,
      amount_core INTEGER NOT NULL CHECK (amount_core > 0),
      settlement_currency TEXT NOT NULL,
      currency_exponent INTEGER NOT NULL CHECK (currency_exponent IN (0, 2)),
      fx_vnd_per_unit_snapshot REAL NOT NULL CHECK (fx_vnd_per_unit_snapshot > 0),
      fx_spread_pct_snapshot REAL NOT NULL DEFAULT 0,
      base_minor_amount INTEGER NOT NULL CHECK (base_minor_amount > 0),
      unique_suffix_minor INTEGER NOT NULL DEFAULT 0 CHECK (unique_suffix_minor >= 0),
      payable_minor_amount INTEGER NOT NULL CHECK (payable_minor_amount > 0),
      paid_minor_amount INTEGER NOT NULL DEFAULT 0,
      payment_memo_code TEXT NOT NULL UNIQUE,
      external_intent_id TEXT,
      qr_payload TEXT,
      qr_image_url TEXT,
      checkout_url TEXT,
      buyer_proof_ref TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'UNDERPAID', 'EXPIRED', 'LATE_PAID_REVIEW', 'CANCELLED', 'MANUAL_REVIEW')),
      expires_at TEXT NOT NULL,
      paid_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
CREATE TABLE seller_qr_webhook_events (
      id TEXT PRIMARY KEY,
      provider_code TEXT NOT NULL,
      external_tx_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      intent_id TEXT,
      received_minor_amount INTEGER NOT NULL,
      currency TEXT NOT NULL,
      process_result TEXT NOT NULL,
      payload_digest_sha256 TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE(provider_code, external_tx_id)
    );
CREATE TABLE seller_ratings (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        order_id TEXT NOT NULL UNIQUE,
        buyer_member_id TEXT NOT NULL,
        stars INTEGER NOT NULL CHECK (stars >= 1 AND stars <= 5),
        comment TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        reject_reason TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        moderated_by TEXT,
        moderated_at TEXT
      );
CREATE TABLE seller_saas_invoices (
      id TEXT PRIMARY KEY,
      invoice_code TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      owner_member_id TEXT NOT NULL,
      plan_tier TEXT NOT NULL DEFAULT 'PRO',
      duration_days INTEGER NOT NULL DEFAULT 30,
      amount_vnd INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      sepay_tx_id TEXT DEFAULT NULL,
      issued_voucher_code TEXT DEFAULT NULL,
      paid_at TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
CREATE TABLE seller_sepay_configs (
        seller_id TEXT PRIMARY KEY,
        is_enabled INTEGER NOT NULL DEFAULT 0,
        admin_locked INTEGER NOT NULL DEFAULT 0,
        admin_lock_reason TEXT DEFAULT NULL,
        bank_name TEXT NOT NULL DEFAULT '',
        account_number TEXT NOT NULL DEFAULT '',
        account_holder TEXT NOT NULL DEFAULT '',
        payment_prefix TEXT NOT NULL DEFAULT 'SHP',
        webhook_key_hash TEXT DEFAULT NULL,
        webhook_key_prefix TEXT DEFAULT NULL,
        api_token_encrypted TEXT DEFAULT NULL,
        api_token_prefix TEXT DEFAULT NULL,
        connection_verified INTEGER NOT NULL DEFAULT 0,
        last_verified_at TEXT DEFAULT NULL,
        last_webhook_at TEXT DEFAULT NULL,
        unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
        fee_debt_core REAL NOT NULL DEFAULT 0,
        total_direct_orders INTEGER NOT NULL DEFAULT 0,
        total_direct_volume_vnd REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      , unauth_fail_window_started_at TEXT DEFAULT NULL);
CREATE TABLE seller_sepay_transactions (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        sepay_tx_id TEXT NOT NULL,
        gateway TEXT NOT NULL DEFAULT '',
        account_number TEXT NOT NULL DEFAULT '',
        amount_in REAL NOT NULL DEFAULT 0,
        transaction_content TEXT NOT NULL DEFAULT '',
        matched_parent_order_id TEXT DEFAULT NULL,
        matched_order_id TEXT DEFAULT NULL,
        buyer_member_id TEXT DEFAULT NULL,
        status TEXT NOT NULL DEFAULT 'SUCCESS',
        exception_code TEXT DEFAULT NULL,
        fee_charged_core REAL NOT NULL DEFAULT 0,
        seller_resolution_note TEXT DEFAULT NULL,
        resolved_at TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(seller_id, sepay_tx_id)
      );
CREATE TABLE seller_sourcing_candidates (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      config_id TEXT NOT NULL,
      external_item_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      cost_core INTEGER NOT NULL CHECK (cost_core >= 0),
      sell_price_core INTEGER NOT NULL CHECK (sell_price_core >= 1000),
      stock_codes_encrypted TEXT DEFAULT NULL,
      stock_count INTEGER NOT NULL DEFAULT 0 CHECK (stock_count >= 0),
      category TEXT NOT NULL DEFAULT 'digital_service',
      delivery_type TEXT NOT NULL DEFAULT 'AUTO_VAULT',
      external_url TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (status IN ('PENDING_APPROVAL', 'APPROVED_PUBLISHED', 'AUTO_PUBLISHED', 'REJECTED', 'FAILED')),
      published_product_id TEXT DEFAULT NULL,
      telegram_chat_id TEXT DEFAULT NULL,
      telegram_message_id TEXT DEFAULT NULL,
      decision_by TEXT DEFAULT NULL,
      decision_at TEXT DEFAULT NULL,
      error_message TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE(seller_id, config_id, external_item_id)
    );
CREATE TABLE seller_sourcing_configs (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL UNIQUE,
      supplier_id TEXT DEFAULT NULL,
      source_api_url TEXT NOT NULL,
      auth_type TEXT NOT NULL DEFAULT 'BEARER' CHECK (auth_type IN ('BEARER', 'API_KEY_HEADER', 'BASIC', 'NONE')),
      auth_header_name TEXT NOT NULL DEFAULT 'Authorization',
      credentials_encrypted TEXT DEFAULT NULL,
      credentials_prefix TEXT DEFAULT NULL,
      publish_mode TEXT NOT NULL DEFAULT 'APPROVAL_REQUIRED' CHECK (publish_mode IN ('APPROVAL_REQUIRED', 'AUTO_PUBLISH')),
      markup_type TEXT NOT NULL DEFAULT 'PERCENT' CHECK (markup_type IN ('PERCENT', 'FIXED')),
      markup_value REAL NOT NULL DEFAULT 15 CHECK (markup_value >= 0),
      min_margin_pct REAL NOT NULL DEFAULT 5 CHECK (min_margin_pct >= 0),
      max_unit_price_core INTEGER NOT NULL DEFAULT 5000000 CHECK (max_unit_price_core >= 1000),
      daily_publish_limit INTEGER NOT NULL DEFAULT 20 CHECK (daily_publish_limit >= 1 AND daily_publish_limit <= 200),
      default_category TEXT NOT NULL DEFAULT 'digital_service',
      default_delivery_type TEXT NOT NULL DEFAULT 'AUTO_VAULT' CHECK (default_delivery_type IN ('AUTO_VAULT', 'MANUAL_SERVICE', 'EXTERNAL_LINK')),
      is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
      admin_locked INTEGER NOT NULL DEFAULT 0 CHECK (admin_locked IN (0, 1)),
      admin_lock_reason TEXT DEFAULT NULL,
      last_synced_at TEXT DEFAULT NULL,
      last_sync_status TEXT DEFAULT NULL,
      last_sync_error TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
CREATE TABLE seller_subaccounts (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        member_id TEXT NOT NULL,
        member_email TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'VIEW_ORDERS',
        invited_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE seller_telegram_bot_orders (
      order_id TEXT PRIMARY KEY,
      parent_order_id TEXT DEFAULT NULL,
      seller_id TEXT NOT NULL,
      bot_public_id TEXT NOT NULL,
      telegram_user_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      delivery_notify_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (delivery_notify_status IN ('PENDING', 'SENDING', 'SENT', 'FAILED')),
      delivery_notified_at TEXT DEFAULT NULL,
      owner_notify_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (owner_notify_status IN ('PENDING', 'SENDING', 'SENT', 'FAILED')),
      owner_notified_at TEXT DEFAULT NULL,
      last_notify_error TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_telegram_bots (
      seller_id TEXT PRIMARY KEY,
      bot_public_id TEXT NOT NULL UNIQUE,
      bot_token_encrypted TEXT NOT NULL,
      bot_token_hash TEXT NOT NULL UNIQUE,
      bot_token_prefix TEXT NOT NULL,
      bot_id TEXT DEFAULT NULL,
      bot_username TEXT NOT NULL,
      bot_display_name TEXT DEFAULT NULL,
      webhook_secret_encrypted TEXT NOT NULL,
      webhook_secret_hash TEXT NOT NULL,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      approval_status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (approval_status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
      approval_note TEXT DEFAULT NULL,
      approved_by TEXT DEFAULT NULL,
      approved_at TEXT DEFAULT NULL,
      admin_locked INTEGER NOT NULL DEFAULT 0,
      admin_lock_reason TEXT DEFAULT NULL,
      admin_locked_by TEXT DEFAULT NULL,
      admin_locked_at TEXT DEFAULT NULL,
      default_lang TEXT NOT NULL DEFAULT 'vi' CHECK (default_lang IN ('vi', 'en')),
      welcome_message_vi TEXT DEFAULT NULL,
      welcome_message_en TEXT DEFAULT NULL,
      support_contact TEXT DEFAULT NULL,
      warranty_note_vi TEXT DEFAULT NULL,
      warranty_note_en TEXT DEFAULT NULL,
      channel_url TEXT DEFAULT NULL,
      owner_notify_chat_id TEXT DEFAULT NULL,
      notify_new_order INTEGER NOT NULL DEFAULT 1,
      notify_low_stock INTEGER NOT NULL DEFAULT 1,
      webhook_synced_at TEXT DEFAULT NULL,
      last_webhook_at TEXT DEFAULT NULL,
      last_webhook_error TEXT DEFAULT NULL,
      unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
      unauth_fail_window_started_at TEXT DEFAULT NULL,
      total_bot_orders INTEGER NOT NULL DEFAULT 0,
      total_bot_revenue_vnd REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    , lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru')), checkout_mode TEXT NOT NULL DEFAULT 'HYBRID_CHAT_FIRST');
CREATE TABLE seller_telegram_checkout_sessions (
      seller_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      telegram_user_id TEXT NOT NULL,
      step TEXT NOT NULL,
      product_id TEXT NOT NULL,
      variant_index INTEGER DEFAULT NULL,
      variant_label TEXT DEFAULT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      buyer_note TEXT DEFAULT NULL,
      shipping_address_json TEXT DEFAULT NULL,
      voucher_code TEXT DEFAULT NULL,
      pending_order_id TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (seller_id, telegram_chat_id)
    );
CREATE TABLE seller_telegram_customers (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      telegram_user_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      telegram_username TEXT DEFAULT NULL,
      telegram_first_name TEXT DEFAULT NULL,
      preferred_lang TEXT NOT NULL DEFAULT 'vi' CHECK (preferred_lang IN ('vi', 'en')),
      linked_member_id TEXT DEFAULT NULL,
      linked_at TEXT DEFAULT NULL,
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')), rate_window_started_at TEXT DEFAULT NULL, rate_window_count INTEGER NOT NULL DEFAULT 0, lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru')), saved_shipping_address_json TEXT DEFAULT NULL,
      UNIQUE(seller_id, telegram_user_id)
    );
CREATE TABLE seller_telegram_link_tokens (
      token TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_telegram_owner_sessions (
      seller_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      action_type TEXT NOT NULL CHECK (action_type IN ('STOCK_LINES', 'STOCK_BLOCK')),
      target_product_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (seller_id, telegram_chat_id)
    );
CREATE TABLE seller_telegram_product_overrides (
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      bot_visible INTEGER NOT NULL DEFAULT 1,
      last_low_stock_alert_at TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (seller_id, product_id)
    );
CREATE TABLE seller_telegram_stock_watches (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      telegram_user_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      lang TEXT NOT NULL DEFAULT 'vi' CHECK (lang IN ('vi', 'en')),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'NOTIFIED', 'CANCELLED')),
      notified_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')), lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru')),
      UNIQUE(seller_id, product_id, telegram_user_id)
    );
CREATE TABLE seller_telegram_webhook_dedup (
      bot_public_id TEXT NOT NULL,
      update_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (bot_public_id, update_id)
    );
CREATE TABLE seller_third_party_apps (
            id TEXT PRIMARY KEY,
            app_name TEXT NOT NULL,
            app_url TEXT DEFAULT '',
            description TEXT DEFAULT '',
            developer_email TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
CREATE TABLE seller_voucher_redemptions (
      id TEXT PRIMARY KEY, voucher_id TEXT NOT NULL, voucher_code TEXT NOT NULL, seller_id TEXT NOT NULL,
      member_id TEXT NOT NULL, order_id TEXT NOT NULL, parent_order_id TEXT DEFAULT NULL,
      discount_core INTEGER NOT NULL DEFAULT 0, slot_no INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'ACTIVE', created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE seller_vouchers (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          code TEXT NOT NULL,
          title TEXT NOT NULL,
          discount_type TEXT NOT NULL DEFAULT 'FIXED',
          discount_value INTEGER NOT NULL,
          max_discount_core INTEGER,
          min_order_core INTEGER NOT NULL DEFAULT 0,
          usage_limit INTEGER NOT NULL DEFAULT 100,
          used_count INTEGER NOT NULL DEFAULT 0,
          expires_at TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')), admin_status TEXT NOT NULL DEFAULT 'PENDING', admin_note TEXT DEFAULT NULL, reviewed_at TEXT DEFAULT NULL, reviewed_by TEXT DEFAULT NULL, is_featured_on_mall INTEGER NOT NULL DEFAULT 0, starts_at TEXT DEFAULT NULL, description TEXT DEFAULT NULL, per_user_limit INTEGER NOT NULL DEFAULT 1, min_qty INTEGER NOT NULL DEFAULT 1, first_shop_order_only INTEGER NOT NULL DEFAULT 0, scope_mode TEXT NOT NULL DEFAULT 'ALL_SHOP', target_product_ids_json TEXT DEFAULT NULL, target_shop_category TEXT DEFAULT NULL, is_public INTEGER NOT NULL DEFAULT 1, updated_at TEXT DEFAULT NULL,
          UNIQUE(seller_id, code)
        );
CREATE TABLE seller_withdrawals (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        amount_core REAL NOT NULL,
        bank_name TEXT NOT NULL,
        bank_account TEXT NOT NULL,
        bank_account_name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        requested_by TEXT NOT NULL,
        reviewed_by TEXT,
        review_note TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      );
CREATE TABLE sellers (
        id TEXT PRIMARY KEY,
        owner_member_id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        contact_phone TEXT,
        bank_name TEXT,
        bank_account TEXT,
        bank_account_name TEXT,
        avatar_url TEXT,
        cover_url TEXT,
        description TEXT,
        support_hours TEXT DEFAULT '08:00 - 22:00',
        warranty_policy TEXT,
        refund_policy TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        reject_reason TEXT,
        request_info_note TEXT,
        is_vacation INTEGER NOT NULL DEFAULT 0,
        trial_product_limit INTEGER NOT NULL DEFAULT 5,
        trial_order_max INTEGER NOT NULL DEFAULT 200,
        reputation_score INTEGER NOT NULL DEFAULT 100,
        pending_balance_core INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      , available_balance_core REAL NOT NULL DEFAULT 0, withdrawn_balance_core REAL NOT NULL DEFAULT 0, banner_preset TEXT DEFAULT 'aurora_indigo', pinned_notice TEXT DEFAULT NULL, shop_categories_json TEXT DEFAULT NULL, reputation_updated_at TEXT NOT NULL DEFAULT '', holiday_opt_in INTEGER NOT NULL DEFAULT 0, holiday_fx_enabled INTEGER NOT NULL DEFAULT 1, holiday_preset TEXT NOT NULL DEFAULT '', fraud_banned INTEGER NOT NULL DEFAULT 0, suspended_from_status TEXT DEFAULT NULL
  CHECK (suspended_from_status IS NULL OR suspended_from_status IN ('ACTIVE', 'TRIAL')), approval_mode TEXT DEFAULT NULL, auto_approved_at TEXT DEFAULT NULL, auto_approved_risk_score INTEGER DEFAULT NULL, is_auto_provisioned INTEGER NOT NULL DEFAULT 0, trial_clock_started_at TEXT DEFAULT NULL, expires_at TEXT DEFAULT NULL, max_products_override INTEGER DEFAULT NULL, max_images_per_product_override INTEGER DEFAULT NULL, promo_abuse_strikes INTEGER NOT NULL DEFAULT 0, promo_extension_banned INTEGER NOT NULL DEFAULT 0, mcp_eligible INTEGER NOT NULL DEFAULT 0, mcp_quarantined_until TEXT, seller_kyc_tier TEXT NOT NULL DEFAULT 'BASIC', saas_plan_tier TEXT NOT NULL DEFAULT 'FREE', saas_plan_expires_at TEXT DEFAULT NULL, r2_quota_bytes INTEGER NOT NULL DEFAULT 209715200, r2_used_bytes INTEGER NOT NULL DEFAULT 0, payment_country_mode TEXT NOT NULL DEFAULT 'AUTO', payment_country_primary TEXT DEFAULT NULL, payment_country_admin_lock INTEGER NOT NULL DEFAULT 0, payment_country_lock_reason TEXT DEFAULT NULL, payment_guarantee_policy TEXT DEFAULT NULL);
CREATE TABLE sepay_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        transaction_id INTEGER NOT NULL UNIQUE,
        gateway TEXT NOT NULL,
        account_number TEXT NOT NULL,
        amount_in INTEGER NOT NULL CHECK (amount_in > 0),
        transaction_content TEXT NOT NULL,
        member_id TEXT,
        status TEXT NOT NULL DEFAULT 'SUCCESS',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      , order_id TEXT, note TEXT);
CREATE TABLE shipping_orders (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL,
    carrier TEXT NOT NULL,
    tracking_code TEXT UNIQUE NOT NULL,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    destination_address TEXT NOT NULL,
    package_weight_grams INTEGER NOT NULL DEFAULT 500,
    shipping_fee INTEGER NOT NULL,
    current_status TEXT NOT NULL DEFAULT 'CREATED',
    timeline_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE shipping_webhook_events (
        id TEXT PRIMARY KEY,
        carrier TEXT NOT NULL,
        tracking_code TEXT NOT NULL,
        event_key TEXT NOT NULL,
        provider_event_id TEXT DEFAULT NULL,
        normalized_status TEXT NOT NULL,
        event_timestamp TEXT DEFAULT NULL,
        sync_status TEXT NOT NULL DEFAULT 'PENDING'
          CHECK (sync_status IN ('PENDING', 'PROCESSED', 'FAILED')),
        last_error TEXT DEFAULT NULL,
        processed_at TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(carrier, tracking_code, event_key)
      );
CREATE TABLE shop_identifier_links (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      id_hash TEXT NOT NULL,
      id_type TEXT NOT NULL,
      bank_bin TEXT DEFAULT NULL,
      masked_value TEXT DEFAULT NULL,
      link_source TEXT NOT NULL DEFAULT 'SELLER_PROFILE',
      hash_version INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      linked_at TEXT NOT NULL DEFAULT (datetime('now')),
      unlinked_at TEXT DEFAULT NULL
    );
CREATE TABLE shop_risk_appeals (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      queue_id TEXT DEFAULT NULL,
      risk_tier_snapshot TEXT NOT NULL,
      risk_score_snapshot INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL,
      evidence_url TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'APPEALED',
      sla_deadline_at TEXT NOT NULL,
      admin_id TEXT DEFAULT NULL,
      admin_name TEXT DEFAULT NULL,
      admin_note TEXT DEFAULT NULL,
      resolved_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE shop_risk_assessments (
      seller_id TEXT PRIMARY KEY,
      risk_score INTEGER NOT NULL DEFAULT 0,
      risk_tier TEXT NOT NULL DEFAULT 'SAFE',
      community_score INTEGER NOT NULL DEFAULT 0,
      internal_score INTEGER NOT NULL DEFAULT 0,
      official_flag INTEGER NOT NULL DEFAULT 0,
      internal_ban_flag INTEGER NOT NULL DEFAULT 0,
      hard_block_reason TEXT DEFAULT NULL,
      matched_signals_json TEXT DEFAULT NULL,
      computed_by TEXT NOT NULL DEFAULT 'REALTIME',
      hash_version INTEGER NOT NULL DEFAULT 1,
      assessed_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    , last_seller_refresh_at TEXT DEFAULT NULL);
CREATE TABLE sponsored_ad_vouchers (
  code TEXT PRIMARY KEY,
  discount_pct INTEGER NOT NULL DEFAULT 10,
  max_discount_core INTEGER NOT NULL DEFAULT 100000,
  min_order_core INTEGER NOT NULL DEFAULT 0,
  max_uses INTEGER NOT NULL DEFAULT 100,
  used_count INTEGER NOT NULL DEFAULT 0,
  allowed_advertiser_type TEXT NOT NULL DEFAULT 'ALL', -- ALL | INTERNAL_SHOP | EXTERNAL_PARTNER
  is_active INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
, target_seller_id TEXT DEFAULT NULL);
CREATE TABLE sponsored_auction_bids (
  id TEXT PRIMARY KEY,
  auction_date TEXT NOT NULL, -- YYYY-MM-DD (Vietnam UTC+7)
  zone_id TEXT NOT NULL,
  target_industry_id TEXT NOT NULL DEFAULT '',
  campaign_id TEXT NOT NULL,
  owner_member_id TEXT NOT NULL,
  seller_id TEXT,
  wallet_source TEXT NOT NULL DEFAULT 'MEMBER_CORE',
  bid_amount_core INTEGER NOT NULL DEFAULT 0,
  hold_status TEXT NOT NULL DEFAULT 'HELD', -- HELD | SETTLED_WIN | REFUNDED_OUTBID | CANCELLED | FORFEITED
  rank_final INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  settled_at TEXT
);
CREATE TABLE sponsored_auction_settlements (
      settlement_key TEXT PRIMARY KEY,
      auction_date TEXT NOT NULL,
      zone_id TEXT NOT NULL,
      target_industry_id TEXT NOT NULL DEFAULT 'all',
      status TEXT NOT NULL DEFAULT 'LOCKED'
        CHECK (status IN ('LOCKED', 'COMPLETED', 'PARTIAL_RETRY')),
      lease_token TEXT NOT NULL,
      lease_expires_at TEXT NOT NULL,
      winners_count INTEGER NOT NULL DEFAULT 0,
      refunded_count INTEGER NOT NULL DEFAULT 0,
      failed_refunds_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE sponsored_campaigns (
  id TEXT PRIMARY KEY,
  advertiser_type TEXT NOT NULL, -- INTERNAL_SHOP | EXTERNAL_PARTNER
  owner_member_id TEXT NOT NULL,
  seller_id TEXT,
  zone_id TEXT NOT NULL,
  target_industry_id TEXT NOT NULL DEFAULT '',
  product_id TEXT,
  ext_title_vi TEXT NOT NULL DEFAULT '',
  ext_title_en TEXT NOT NULL DEFAULT '',
  ext_desc_vi TEXT NOT NULL DEFAULT '',
  ext_desc_en TEXT NOT NULL DEFAULT '',
  ext_image_url TEXT NOT NULL DEFAULT '',
  ext_target_url TEXT NOT NULL DEFAULT '',
  ext_domain TEXT NOT NULL DEFAULT '',
  purchase_mode TEXT NOT NULL DEFAULT 'FIXED', -- FIXED | AUCTION | ADMIN_GRANT
  wallet_source TEXT NOT NULL DEFAULT 'MEMBER_CORE', -- MEMBER_CORE | SELLER_REVENUE | ADMIN_GRANT
  duration_days INTEGER NOT NULL DEFAULT 1,
  daily_rate_core INTEGER NOT NULL DEFAULT 0,
  total_paid_core INTEGER NOT NULL DEFAULT 0,
  voucher_code TEXT NOT NULL DEFAULT '',
  discount_core INTEGER NOT NULL DEFAULT 0,
  moderation_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW', -- PENDING_REVIEW | APPROVED | REJECTED
  ai_safety_score INTEGER NOT NULL DEFAULT 0,
  ai_review_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'SCHEDULED', -- SCHEDULED | ACTIVE | PAUSED_OOS | COMPLETED | CANCELLED_REFUNDED | FORFEITED_VIOLATION
  auto_renew INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT,
  ends_at TEXT,
  impressions_count INTEGER NOT NULL DEFAULT 0,
  clicks_count INTEGER NOT NULL DEFAULT 0,
  attributed_orders_count INTEGER NOT NULL DEFAULT 0,
  attributed_revenue_core INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
, needs_manual_forfeit INTEGER NOT NULL DEFAULT 0, current_term_paid_core INTEGER DEFAULT NULL);
CREATE TABLE sponsored_click_dedup_logs (
  dedup_key TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  event_type TEXT NOT NULL, -- impression | click
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE sponsored_external_domain_allowlist (
  domain TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'ALLOWED', -- ALLOWED | BLOCKED
  approved_by TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE sponsored_financial_ops (
      id TEXT PRIMARY KEY,
      op_type TEXT NOT NULL
        CHECK (op_type IN ('PURCHASE_DEBIT', 'BID_HOLD', 'BID_RAISE_HOLD', 'RENEW_DEBIT', 'OUTBID_REFUND', 'EXPIRED_BID_REFUND', 'CANCEL_REFUND', 'REJECT_REFUND')),
      ref_id TEXT NOT NULL,
      wallet_source TEXT NOT NULL
        CHECK (wallet_source IN ('MEMBER_CORE', 'SELLER_REVENUE', 'ADMIN_GRANT')),
      member_id TEXT NOT NULL,
      seller_id TEXT DEFAULT NULL,
      amount_core INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'COMPLETED', 'NEEDS_RECONCILIATION')),
      ledger_tx_id TEXT NOT NULL DEFAULT '',
      last_error TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE sponsored_order_attributions (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL UNIQUE,
      parent_order_id TEXT DEFAULT NULL,
      campaign_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_id TEXT DEFAULT NULL,
      order_amount_core INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT'
        CHECK (status IN ('PENDING_PAYMENT', 'CREDITED', 'REVERSED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      credited_at TEXT DEFAULT NULL,
      reversed_at TEXT DEFAULT NULL
    );
CREATE TABLE sponsored_zones_config (
  zone_id TEXT PRIMARY KEY,
  name_vi TEXT NOT NULL,
  name_en TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  sale_mode TEXT NOT NULL DEFAULT 'HYBRID_BOTH', -- FIXED_ONLY | AUCTION_ONLY | HYBRID_BOTH
  max_slots INTEGER NOT NULL DEFAULT 4,
  max_slots_per_advertiser INTEGER NOT NULL DEFAULT 2,
  base_daily_core INTEGER NOT NULL DEFAULT 50000,
  auction_floor_core INTEGER NOT NULL DEFAULT 40000,
  min_bid_step_core INTEGER NOT NULL DEFAULT 5000,
  package_discounts_json TEXT NOT NULL DEFAULT '{"1":0,"3":5,"7":12,"30":25}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE store_products (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        game_slug TEXT,
        game_name TEXT,
        original_price INTEGER NOT NULL DEFAULT 0 CHECK (original_price >= 0),
        discount_percent INTEGER NOT NULL DEFAULT 0,
        current_price INTEGER NOT NULL DEFAULT 0 CHECK (current_price >= 0),
        stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
        sold_count INTEGER NOT NULL DEFAULT 0 CHECK (sold_count >= 0),
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      , updated_at TEXT, package_type TEXT DEFAULT 'pack', category TEXT DEFAULT 'pack', category_label TEXT DEFAULT '', cover_image_url TEXT DEFAULT '', game_icon_url TEXT DEFAULT '', description TEXT DEFAULT '', badge TEXT DEFAULT '', virtual_sold_count INTEGER DEFAULT 0, show_sold_count INTEGER DEFAULT 1, sale_mode TEXT DEFAULT 'normal', escalating_base_price INTEGER, escalating_step INTEGER, escalating_max_price INTEGER, first_purchase_enabled INTEGER DEFAULT 1, first_purchase_price INTEGER, first_purchase_max_price INTEGER, seller_id TEXT);
CREATE TABLE supplier_fulfillment_deliveries (
          id TEXT PRIMARY KEY,
          webhook_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          order_id TEXT NOT NULL,
          order_code TEXT,
          event_type TEXT NOT NULL,
          request_payload_json TEXT NOT NULL,
          http_status INTEGER,
          response_snippet TEXT,
          attempts INTEGER NOT NULL DEFAULT 0,
          delivery_status TEXT NOT NULL DEFAULT 'PENDING',
          external_fulfillment_ref TEXT,
          error_message TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          delivered_at TEXT
        );
CREATE TABLE supplier_fulfillment_webhooks (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          name TEXT NOT NULL,
          webhook_url TEXT NOT NULL,
          encrypted_hmac_secret TEXT NOT NULL,
          secret_prefix TEXT NOT NULL,
          events_json TEXT NOT NULL DEFAULT '["order.paid"]',
          is_active INTEGER NOT NULL DEFAULT 1,
          timeout_ms INTEGER NOT NULL DEFAULT 5000,
          retry_max INTEGER NOT NULL DEFAULT 2,
          last_status_code INTEGER,
          last_error TEXT,
          last_triggered_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
CREATE TABLE system_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
CREATE TABLE system_snapshots (id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE telegram_admin_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT,
        caller_identity TEXT,
        payload_summary TEXT,
        success INTEGER NOT NULL DEFAULT 1,
        result_json TEXT,
        error_message TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE telegram_link_tokens (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        expires_at TEXT NOT NULL,
        used_at TEXT
      );
CREATE TABLE telegram_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id INTEGER NOT NULL,
        chat_id TEXT NOT NULL,
        user_id TEXT,
        username TEXT,
        first_name TEXT,
        last_name TEXT,
        text TEXT,
        reply_to_message_id INTEGER,
        message_thread_id INTEGER,
        raw_json TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE telegram_pending_dm (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT,
        chat_id TEXT NOT NULL,
        game_slug TEXT NOT NULL,
        code TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE telegram_posted_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        ref_key TEXT NOT NULL,
        target TEXT NOT NULL,
        thread_id INTEGER,
        content_snippet TEXT,
        posted_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE telegram_subscriptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT,
        chat_id TEXT NOT NULL,
        game_slug TEXT NOT NULL,
        notify_types TEXT NOT NULL DEFAULT 'new_code,expiring,event',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE translations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    object_type TEXT NOT NULL,
    object_id TEXT NOT NULL,
    field TEXT NOT NULL,
    language TEXT NOT NULL,
    content TEXT NOT NULL,
    reviewer TEXT,
    status TEXT NOT NULL DEFAULT 'approved',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(object_type, object_id, field, language)
  );
CREATE TABLE trust_score_logs (
          id TEXT PRIMARY KEY,
          entity_type TEXT NOT NULL CHECK (entity_type IN ('SELLER', 'MEMBER')),
          entity_id TEXT NOT NULL,
          delta INTEGER NOT NULL,
          score_before INTEGER NOT NULL,
          score_after INTEGER NOT NULL,
          reason_code TEXT NOT NULL,
          reason_text TEXT NOT NULL DEFAULT '',
          counterparty_id TEXT NOT NULL DEFAULT '',
          ref_type TEXT,
          ref_id TEXT,
          actor_id TEXT,
          idempotency_key TEXT UNIQUE,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
CREATE TABLE uploaded_game_icons (
          slug TEXT PRIMARY KEY,
          content_type TEXT NOT NULL DEFAULT 'image/webp',
          image_base64 TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          width INTEGER NOT NULL DEFAULT 512,
          height INTEGER NOT NULL DEFAULT 512,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
CREATE TABLE user_addresses (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          recipient_name TEXT NOT NULL,
          phone_number TEXT NOT NULL,
          province_city TEXT NOT NULL,
          district TEXT NOT NULL,
          ward TEXT NOT NULL,
          detail_address TEXT NOT NULL,
          full_address TEXT NOT NULL,
          address_type TEXT DEFAULT 'HOME',
          is_default INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
CREATE TABLE user_ai_api_call_logs (
            id TEXT PRIMARY KEY,
            key_id TEXT NOT NULL,
            member_id TEXT NOT NULL,
            key_prefix TEXT NOT NULL,
            endpoint TEXT NOT NULL,
            method TEXT NOT NULL,
            status_code INTEGER NOT NULL,
            ip_address TEXT DEFAULT '',
            device_id TEXT DEFAULT '',
            error_code TEXT DEFAULT '',
            response_summary TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          , response_time_ms INTEGER DEFAULT 0);
CREATE TABLE user_ai_api_devices (
            id TEXT PRIMARY KEY,
            key_id TEXT NOT NULL,
            member_id TEXT NOT NULL,
            ip_address TEXT NOT NULL,
            device_id TEXT NOT NULL DEFAULT '',
            first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
            last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
            is_blocked INTEGER NOT NULL DEFAULT 0
          );
CREATE TABLE user_ai_api_keys (
            id TEXT PRIMARY KEY,
            member_id TEXT NOT NULL,
            name TEXT NOT NULL,
            key_hash TEXT NOT NULL UNIQUE,
            key_prefix TEXT NOT NULL,
            scopes TEXT NOT NULL,
            wallet_permissions TEXT NOT NULL,
            daily_spend_limit INTEGER NOT NULL DEFAULT 500000,
            daily_spent_today INTEGER NOT NULL DEFAULT 0,
            daily_spent_date TEXT DEFAULT '',
            daily_withdraw_limit INTEGER NOT NULL DEFAULT 1000000,
            daily_withdrawn_today INTEGER NOT NULL DEFAULT 0,
            max_devices INTEGER NOT NULL DEFAULT 3,
            is_active INTEGER NOT NULL DEFAULT 1,
            call_count INTEGER NOT NULL DEFAULT 0,
            expires_at TEXT,
            revoked_at TEXT,
            last_used_at TEXT DEFAULT '',
            last_used_endpoint TEXT DEFAULT '',
            last_used_ip TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          , min_seller_trust_score INTEGER NOT NULL DEFAULT 0, require_confirm_new_seller INTEGER NOT NULL DEFAULT 1);
CREATE TABLE user_ai_api_security_alerts (
            id TEXT PRIMARY KEY,
            key_id TEXT NOT NULL,
            member_id TEXT NOT NULL,
            ip_address TEXT NOT NULL,
            device_id TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'UNACKNOWLEDGED',
            email_sent_count INTEGER NOT NULL DEFAULT 1,
            first_alert_at TEXT NOT NULL DEFAULT (datetime('now')),
            last_email_sent_at TEXT NOT NULL DEFAULT (datetime('now')),
            acknowledged_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
CREATE TABLE user_push_subscriptions (
      id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'WEB_PWA',
      endpoint TEXT NOT NULL,
      p256dh_b64 TEXT NOT NULL,
      auth_b64 TEXT NOT NULL,
      user_agent TEXT DEFAULT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_sent_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
CREATE TABLE user_wishlist (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          item_type TEXT NOT NULL DEFAULT 'game',
          item_id TEXT NOT NULL,
          item_title TEXT,
          item_image TEXT,
          price_core REAL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, item_type, item_id)
        );
CREATE TABLE utilities (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        game_slug TEXT,
        game_name TEXT,
        original_price INTEGER NOT NULL DEFAULT 0 CHECK (original_price >= 0),
        discount_percent INTEGER NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 100),
        current_price INTEGER NOT NULL DEFAULT 0 CHECK (current_price >= 0),
        stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
        sold_count INTEGER NOT NULL DEFAULT 0 CHECK (sold_count >= 0),
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      , updated_at TEXT, guide_url TEXT, guide_text TEXT, guide_links TEXT, show_guide_link INTEGER DEFAULT 1, warranty_text TEXT, show_warranty INTEGER DEFAULT 1, product_images TEXT, category TEXT DEFAULT 'other', category_label TEXT DEFAULT '', cover_image_url TEXT DEFAULT '', icon_url TEXT DEFAULT '', description TEXT DEFAULT '', badge TEXT DEFAULT '', instructions TEXT DEFAULT '', virtual_sold_count INTEGER DEFAULT 0, show_sold_count INTEGER DEFAULT 1, first_purchase_enabled INTEGER DEFAULT 0, first_purchase_price INTEGER, first_purchase_max_price INTEGER);
CREATE TABLE voucher_redemptions (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        code TEXT NOT NULL,
        member_id TEXT,
        discount_amount INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now')), voucher_id TEXT DEFAULT NULL, slot_no INTEGER NOT NULL DEFAULT 1,
        UNIQUE(order_id, code)
      );
CREATE TABLE vouchers (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    voucher_type TEXT NOT NULL,
    discount_type TEXT NOT NULL,
    discount_value INTEGER NOT NULL,
    min_order_amount INTEGER NOT NULL DEFAULT 0,
    max_discount_amount INTEGER,
    usage_limit INTEGER NOT NULL DEFAULT 1000,
    usage_count INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    start_date TEXT,
    end_date TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  , title TEXT DEFAULT NULL, description TEXT DEFAULT NULL, scope_type TEXT NOT NULL DEFAULT 'digital_only', target_category TEXT DEFAULT NULL, per_user_limit INTEGER NOT NULL DEFAULT 1, badge_text TEXT DEFAULT NULL, updated_at TEXT DEFAULT NULL);
CREATE TABLE wallet_transactions (
        id TEXT PRIMARY KEY,
        member_id TEXT NOT NULL,
        member_email TEXT NOT NULL,
        type TEXT NOT NULL,
        amount INTEGER NOT NULL,
        balance_before INTEGER NOT NULL,
        balance_after INTEGER NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'COMPLETED',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      , order_id TEXT);
CREATE TABLE wcg_virtual_aggregates (
        product_id TEXT PRIMARY KEY,
        virtual_sold INTEGER NOT NULL DEFAULT 0,
        virtual_buffer INTEGER NOT NULL DEFAULT 0,
        virtual_claimed INTEGER NOT NULL DEFAULT 0,
        virtual_copy INTEGER NOT NULL DEFAULT 0,
        virtual_restock_count INTEGER NOT NULL DEFAULT 0,
        last_restock_at TEXT,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE wcg_virtual_events (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        product_id TEXT,
        item_name TEXT,
        amount INTEGER DEFAULT 1,
        details TEXT,
        is_simulated INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
CREATE TABLE webauthn_challenges (
      id TEXT PRIMARY KEY,
      challenge TEXT NOT NULL,
      member_id TEXT DEFAULT NULL,
      flow TEXT NOT NULL,
      rp_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
CREATE TABLE zero_result_search_stats (
      query_hash TEXT PRIMARY KEY,
      query_clean TEXT NOT NULL,
      category_hint TEXT DEFAULT NULL,
      hit_count INTEGER NOT NULL DEFAULT 1,
      last_searched_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

-- [2] INDEXES (381)
CREATE INDEX idx_aaa_owner_status ON agent_action_approvals(owner_member_id, status, expires_at DESC);
CREATE INDEX idx_aaa_seller_status ON agent_action_approvals(seller_id, status, expires_at DESC);
CREATE INDEX idx_ai_kb_active_doc ON ai_knowledge_chunks(is_active, source_doc, priority DESC);
CREATE INDEX idx_ai_keys_hash ON mission_ai_api_keys(api_key_hash);
CREATE INDEX idx_ai_logs_module_created ON ai_automation_logs(module, created_at DESC);
CREATE INDEX idx_ai_logs_routing_tier ON ai_automation_logs(routing_tier, created_at DESC);
CREATE INDEX idx_ai_logs_target ON ai_automation_logs(target_id, created_at DESC);
CREATE INDEX idx_ai_logs_trace_id ON ai_automation_logs(trace_id);
CREATE INDEX idx_auto_shop_logs_device_time ON auto_shop_onboarding_logs(device_hash, created_at);
CREATE INDEX idx_auto_shop_logs_ip_time ON auto_shop_onboarding_logs(ip_hash, created_at);
CREATE INDEX idx_bam_bin ON bank_alias_map(bank_bin);
CREATE UNIQUE INDEX idx_buyer_bounty_proposals_seller_unique ON buyer_bounty_proposals(bounty_id, seller_id);
CREATE INDEX idx_buyer_bounty_requests_buyer ON buyer_bounty_requests(buyer_member_id, status);
CREATE INDEX idx_buyer_bounty_requests_status_cat ON buyer_bounty_requests(status, category_id, created_at DESC);
CREATE INDEX idx_cart_items_seller ON cart_items(seller_id);
CREATE INDEX idx_cart_items_user ON cart_items(user_id, updated_at);
CREATE INDEX idx_categories_industry ON categories(industry_id);
CREATE INDEX idx_chat_conv_buyer_channel_time ON chat_conversations(buyer_member_id, channel_type, last_message_at DESC);
CREATE INDEX idx_chat_conv_buyer_time ON chat_conversations(buyer_member_id, last_message_at DESC);
CREATE INDEX idx_chat_conv_channel_time ON chat_conversations(channel_type, last_message_at DESC);
CREATE INDEX idx_chat_conv_seller_channel_time ON chat_conversations(seller_id, channel_type, last_message_at DESC);
CREATE INDEX idx_chat_conv_seller_time ON chat_conversations(seller_id, last_message_at DESC);
CREATE INDEX idx_chat_msg_conv_id ON chat_messages(conversation_id, id ASC);
CREATE UNIQUE INDEX idx_chat_msg_idemp ON chat_messages(conversation_id, client_msg_id) WHERE client_msg_id IS NOT NULL;
CREATE INDEX idx_chat_msg_sender_created ON chat_messages(sender_member_id, created_at, message_type);
CREATE INDEX idx_code_reports_game_code ON code_reports(game_slug, code);
CREATE INDEX idx_code_reports_status ON code_reports(status, created_at);
CREATE INDEX idx_code_reports_user ON code_reports(user_id, created_at);
CREATE INDEX idx_codes_game_slug_expires ON codes(game_slug, expires_at);
CREATE UNIQUE INDEX idx_codes_slug_code ON codes(game_slug, code);
CREATE INDEX idx_codes_status ON codes(status);
CREATE INDEX idx_core_pay_parent_updated ON seller_core_payment_attempts(parent_order_id, updated_at DESC);
CREATE INDEX idx_del_history_restored ON deleted_records_history(restored_at);
CREATE INDEX idx_del_history_type_id ON deleted_records_history(record_type, record_id);
CREATE INDEX idx_del_history_type_slug ON deleted_records_history(record_type, record_slug);
CREATE INDEX idx_del_rec_restored ON deleted_records_history(restored_at);
CREATE INDEX idx_del_rec_type_id ON deleted_records_history(record_type, record_id);
CREATE INDEX idx_del_rec_type_slug ON deleted_records_history(record_type, record_slug);
CREATE INDEX idx_dfg_buyer_status ON digital_file_grants(buyer_member_id, status, created_at DESC);
CREATE UNIQUE INDEX idx_dfg_order_product_unique ON digital_file_grants(order_id, product_id);
CREATE INDEX idx_dh_clicks_buyer ON deal_hunter_clicks(buyer_member_id, created_at DESC);
CREATE INDEX idx_dh_clicks_created ON deal_hunter_clicks(created_at DESC);
CREATE INDEX idx_dh_clicks_seller ON deal_hunter_clicks(context_seller_id, created_at DESC);
CREATE INDEX idx_dh_conv_buyer ON deal_hunter_conversions(buyer_member_id, status, created_at DESC);
CREATE INDEX idx_dh_conv_buyer_created ON deal_hunter_conversions(buyer_member_id, created_at DESC);
CREATE INDEX idx_dh_conv_created ON deal_hunter_conversions(created_at DESC);
CREATE INDEX idx_dh_conv_seller ON deal_hunter_conversions(context_seller_id, status, created_at DESC);
CREATE INDEX idx_dh_conv_status ON deal_hunter_conversions(status, created_at DESC);
CREATE INDEX idx_dh_offers_active_scope_price ON deal_hunter_curated_offers(is_active, scope_seller_id, listed_price_vnd ASC);
CREATE INDEX idx_dh_offers_lookup ON deal_hunter_curated_offers(is_active, platform, external_item_id);
CREATE INDEX idx_dh_offers_scope ON deal_hunter_curated_offers(scope_seller_id, is_active, updated_at DESC);
CREATE INDEX idx_dh_seller_cfg_status ON seller_deal_hunter_configs(approval_status, admin_locked, enabled, updated_at DESC);
CREATE INDEX idx_dh_vouchers_active_scope_discount ON deal_hunter_vouchers(is_active, scope_seller_id, discount_value DESC);
CREATE INDEX idx_dh_vouchers_lookup ON deal_hunter_vouchers(is_active, platform, scope_seller_id);
CREATE INDEX idx_digital_bundle_campaigns_seller ON digital_bundle_campaigns(seller_id, status, updated_at DESC);
CREATE INDEX idx_digital_bundle_items_campaign ON digital_bundle_items(campaign_id, is_active, sort_order ASC);
CREATE INDEX idx_digital_bundle_quotes_buyer ON digital_bundle_quotes(buyer_member_id, status, expires_at DESC);
CREATE INDEX idx_digital_catalog_norm ON digital_catalog_items(industry_id, publisher, platform, region, edition, status);
CREATE INDEX idx_digital_offer_links_catalog ON digital_offer_links(catalog_item_id, approval_status);
CREATE INDEX idx_digital_offer_links_product ON digital_offer_links(product_id, seller_id);
CREATE INDEX idx_digital_watch_notifs_user ON digital_watch_notifications(user_id, created_at DESC);
CREATE INDEX idx_digital_watch_rules_product ON digital_watch_rules(product_id, seller_id, status);
CREATE INDEX idx_digital_watch_rules_user ON digital_watch_rules(user_id, status, updated_at DESC);
CREATE INDEX idx_download_clicks_created ON download_clicks(created_at);
CREATE INDEX idx_download_clicks_game ON download_clicks(game_slug);
CREATE INDEX idx_download_clicks_store ON download_clicks(store);
CREATE INDEX idx_ep_resets_prod ON escalating_price_resets(product_id, reset_at);
CREATE INDEX idx_ext_sup_ledger_order ON external_supplier_ledger(order_id);
CREATE INDEX idx_ext_sup_ledger_supplier ON external_supplier_ledger(supplier_id, created_at);
CREATE INDEX idx_ext_sup_products_local ON external_supplier_products(local_product_id);
CREATE INDEX idx_ext_sup_products_supplier ON external_supplier_products(supplier_id, is_active);
CREATE INDEX idx_ext_suppliers_mode_active ON external_suppliers(mode, is_active);
CREATE INDEX idx_fp_resets_member_prod ON first_purchase_resets(member_id, product_id);
CREATE INDEX idx_game_comments_game_status ON game_comments(game_slug, status, created_at);
CREATE INDEX idx_game_comments_user_game ON game_comments(user_id, game_slug);
CREATE INDEX idx_games_active_category_status ON games(is_active, category, status);
CREATE INDEX idx_games_active_codes ON games(active_codes_count DESC);
CREATE INDEX idx_games_active_last_code_release ON games(is_active, last_code_at DESC, release_date DESC);
CREATE INDEX idx_games_active_rating_codes ON games(is_active, rating DESC, active_codes_count DESC);
CREATE INDEX idx_games_active_release_last_code ON games(is_active, release_date DESC, last_code_at DESC);
CREATE INDEX idx_games_is_active ON games(is_active);
CREATE INDEX idx_games_last_code_at ON games(last_code_at DESC);
CREATE INDEX idx_games_rating ON games(rating DESC);
CREATE INDEX idx_games_search ON games(status, release_date);
CREATE UNIQUE INDEX idx_games_slug ON games(slug);
CREATE INDEX idx_games_status_category ON games(status, category);
CREATE UNIQUE INDEX idx_giveaway_codes_unique_content ON giveaway_codes(giveaway_id, code_content);
CREATE INDEX idx_gw_claim_user ON giveaway_claims(giveaway_id, member_id);
CREATE INDEX idx_gw_claims_ip ON giveaway_claims(giveaway_id, client_ip);
CREATE INDEX idx_gw_codes_status ON giveaway_codes(giveaway_id, status);
CREATE INDEX idx_inv_order_id ON inventory_codes(order_id);
CREATE INDEX idx_inv_product_status ON inventory_codes(product_id, status);
CREATE INDEX idx_inventory_codes_created_at ON inventory_codes(created_at DESC);
CREATE INDEX idx_ip_copyright_reports_status ON ip_copyright_reports(status, created_at DESC);
CREATE INDEX idx_ip_rate_limits_action_locked ON ip_rate_limits(action_type, locked_until);
CREATE INDEX idx_ip_rate_limits_last_attempt ON ip_rate_limits(last_attempt);
CREATE INDEX idx_leads_code ON platform_leads(lead_code);
CREATE UNIQUE INDEX idx_member_passkeys_cred_unique ON member_passkeys(credential_id);
CREATE INDEX idx_member_passkeys_member ON member_passkeys(member_id, created_at DESC);
CREATE INDEX idx_members_email ON members(email);
CREATE INDEX idx_members_email_nocase ON members(email COLLATE NOCASE);
CREATE INDEX idx_members_google_id ON members(google_id);
CREATE INDEX idx_members_id_nocase ON members(id COLLATE NOCASE);
CREATE INDEX idx_members_session_token ON members(session_token);
CREATE UNIQUE INDEX idx_members_username_lower_unique ON members(LOWER(TRIM(username))) WHERE username IS NOT NULL AND TRIM(username) != '';
CREATE INDEX idx_members_username_nocase ON members(username COLLATE NOCASE);
CREATE INDEX idx_mission_audit ON mission_audit_logs(mission_id, created_at);
CREATE INDEX idx_mission_sub_user_mission_created ON mission_submissions(mission_id, user_id, created_at DESC);
CREATE INDEX idx_missions_status ON missions(status);
CREATE INDEX idx_mr_pool_avail ON mission_reward_pools(mission_id, status);
CREATE INDEX idx_ora_buyer_seller ON order_risk_acknowledgements(buyer_member_id, seller_id, acknowledged_at DESC);
CREATE INDEX idx_orders_buyer_email_prod ON orders(buyer_email, product_id);
CREATE INDEX idx_orders_code ON orders(order_code);
CREATE INDEX idx_orders_created_at ON orders(created_at DESC);
CREATE INDEX idx_orders_discount_type ON orders(discount_type);
CREATE INDEX idx_orders_escrow ON orders(escrow_status, hold_until);
CREATE INDEX idx_orders_member_created ON orders(member_id, created_at DESC);
CREATE UNIQUE INDEX idx_orders_member_idempotency ON orders(member_id, idempotency_key);
CREATE INDEX idx_orders_member_prod ON orders(member_id, product_id);
CREATE INDEX idx_orders_payment_method ON orders(payment_method);
CREATE INDEX idx_orders_payment_status ON orders(payment_status);
CREATE INDEX idx_orders_payment_status_method_expires ON orders(payment_status, payment_method, expires_at);
CREATE INDEX idx_orders_pending_expires ON orders(status, payment_method, expires_at);
CREATE INDEX idx_orders_price_rule ON orders(price_rule);
CREATE INDEX idx_orders_prod_status_created ON orders(product_id, status, created_at);
CREATE INDEX idx_orders_tracking ON orders(tracking_code);
CREATE INDEX idx_peer_listings_area_cond ON peer_listings(status, area_label, condition_code);
CREATE INDEX idx_peer_listings_seller_member ON peer_listings(seller_member_id, updated_at DESC);
CREATE INDEX idx_peer_listings_status_updated ON peer_listings(status, updated_at DESC);
CREATE INDEX idx_peer_media_owner_sha ON peer_media_assets(owner_member_id, sha256_hash);
CREATE INDEX idx_peer_offers_conv ON peer_offers(conversation_id, created_at DESC);
CREATE INDEX idx_peer_offers_listing_status ON peer_offers(listing_id, status, created_at DESC);
CREATE INDEX idx_peer_offers_recipient ON peer_offers(recipient_member_id, status, expires_at);
CREATE INDEX idx_peer_trade_events_listing ON peer_trade_events(listing_id, created_at DESC);
CREATE INDEX idx_peer_trade_events_trade ON peer_trade_events(trade_id, created_at ASC);
CREATE INDEX idx_peer_trade_reports_status ON peer_trade_reports(status, created_at DESC);
CREATE INDEX idx_peer_trade_reports_trade ON peer_trade_reports(trade_id, created_at DESC);
CREATE INDEX idx_peer_trades_buyer ON peer_trades(buyer_member_id, updated_at DESC);
CREATE INDEX idx_peer_trades_seller ON peer_trades(seller_member_id, updated_at DESC);
CREATE UNIQUE INDEX idx_peer_trades_single_active_hold ON peer_trades(listing_id) WHERE status IN ('RESERVED', 'DISPUTED');
CREATE INDEX idx_peer_trades_status_hold ON peer_trades(status, hold_expires_at);
CREATE INDEX idx_product_reviews_prod_status ON product_reviews(product_id, status, created_at);
CREATE INDEX idx_product_reviews_user ON product_reviews(user_id);
CREATE INDEX idx_products_active_category_created ON products(is_active, category_id, created_at DESC);
CREATE INDEX idx_products_active_industry_created ON products(is_active, industry_id, created_at DESC);
CREATE INDEX idx_products_industry ON products(industry_id);
CREATE INDEX idx_products_slug ON products(slug);
CREATE UNIQUE INDEX idx_ptg_product_buyer_unique ON product_trial_grants(product_id, buyer_member_id);
CREATE INDEX idx_ptg_seller_created ON product_trial_grants(seller_id, created_at DESC);
CREATE UNIQUE INDEX idx_pvl_order_voucher ON platform_voucher_ledger(order_id, voucher_code);
CREATE INDEX idx_pvl_voucher_time ON platform_voucher_ledger(voucher_id, created_at DESC);
CREATE INDEX idx_qr_intents_expiry ON seller_qr_payment_intents(status, expires_at);
CREATE INDEX idx_qr_intents_external_id ON seller_qr_payment_intents(seller_id, provider_code, external_intent_id);
CREATE INDEX idx_qr_intents_memo_lookup ON seller_qr_payment_intents(seller_id, payment_memo_code, status);
CREATE INDEX idx_qr_intents_parent_payee ON seller_qr_payment_intents(parent_order_id, seller_id, status);
CREATE UNIQUE INDEX idx_qr_intents_pending_exact_amt ON seller_qr_payment_intents(seller_id, settlement_currency, payable_minor_amount) WHERE status = 'PENDING' AND match_mode = 'EXACT_AMOUNT_ONLY';
CREATE INDEX idx_qr_webhook_events_seller ON seller_qr_webhook_events(seller_id, created_at);
CREATE INDEX idx_rao_hash_type ON risk_admin_overrides(id_hash, id_type, action);
CREATE INDEX idx_rdl_event_created ON risk_decision_logs(event_type, created_at DESC);
CREATE INDEX idx_rdl_seller_created ON risk_decision_logs(seller_id, created_at DESC);
CREATE INDEX idx_reconciliation_exceptions_ref ON reconciliation_exceptions(reference_id);
CREATE INDEX idx_reconciliation_exceptions_run ON reconciliation_exceptions(run_id, status);
CREATE INDEX idx_reconciliation_runs_date ON reconciliation_runs(run_date);
CREATE INDEX idx_rrq_seller_status ON risk_review_queue(seller_id, status);
CREATE INDEX idx_rrq_status_created ON risk_review_queue(status, created_at DESC);
CREATE INDEX idx_saa_seller_token ON seller_app_authorizations(seller_id, token_hash);
CREATE INDEX idx_saa_token_hash ON seller_app_authorizations(token_hash);
CREATE INDEX idx_sacl_key_time ON seller_api_call_logs(key_id, created_at);
CREATE INDEX idx_sacl_partner ON seller_affiliate_call_logs(partnership_id, created_at);
CREATE INDEX idx_sacl_seller_time ON seller_api_call_logs(seller_id, created_at);
CREATE INDEX idx_sak_dev_key ON seller_api_key_devices(key_id);
CREATE INDEX idx_sak_dev_key_ip_dev ON seller_api_key_devices(key_id, ip_address, device_id);
CREATE INDEX idx_sak_key_hash ON seller_api_keys(key_hash);
CREATE INDEX idx_sak_seller_hash ON seller_api_keys(seller_id, key_hash);
CREATE INDEX idx_sal_partner ON seller_affiliate_listings(partnership_id);
CREATE INDEX idx_sal_reseller_prod ON seller_affiliate_listings(reseller_product_id, status);
CREATE INDEX idx_sal_supplier_prod ON seller_affiliate_listings(supplier_product_id, status);
CREATE INDEX idx_sap_key_hash ON seller_affiliate_partnerships(api_key_hash);
CREATE INDEX idx_sap_reseller ON seller_affiliate_partnerships(reseller_seller_id, status);
CREATE INDEX idx_sap_supplier ON seller_affiliate_partnerships(supplier_seller_id, status);
CREATE INDEX idx_saps_expires ON seller_alipay_payment_sessions(expires_at);
CREATE INDEX idx_sas_creditor_status ON seller_affiliate_settlements(creditor_seller_id, status, created_at DESC);
CREATE INDEX idx_sas_debtor_status ON seller_affiliate_settlements(debtor_seller_id, status, created_at DESC);
CREATE INDEX idx_sas_partnership ON seller_affiliate_settlements(partnership_id, status, created_at DESC);
CREATE INDEX idx_sasl_supplier_prod ON seller_affiliate_sync_logs(supplier_product_id, created_at);
CREATE INDEX idx_sat_order ON seller_alipay_transactions(order_id);
CREATE INDEX idx_sat_shop_time ON seller_alipay_transactions(shop_id, created_at DESC);
CREATE INDEX idx_sbal_seller_read ON seller_billing_alert_logs(seller_id, is_read, created_at DESC);
CREATE INDEX idx_sbc_sub_cycle ON seller_billing_cycles(subscription_id, cycle_no DESC);
CREATE INDEX idx_sbs_buyer_status ON seller_billing_subscriptions(buyer_member_id, status, updated_at DESC);
CREATE INDEX idx_sbs_seller_status_due ON seller_billing_subscriptions(seller_id, status, next_due_at ASC);
CREATE INDEX idx_scps_expires ON seller_crypto_payment_sessions(expires_at);
CREATE UNIQUE INDEX idx_sct_currency_tx_hash_unique ON seller_crypto_transactions(pay_currency, tx_hash) WHERE tx_hash IS NOT NULL;
CREATE INDEX idx_sct_order ON seller_crypto_transactions(order_id);
CREATE INDEX idx_sct_shop_time ON seller_crypto_transactions(shop_id, created_at DESC);
CREATE INDEX idx_sdbs_delivery_expires ON seller_discord_bot_sessions(delivery_status, token_expires_at);
CREATE INDEX idx_sdbs_order_code ON seller_discord_bot_sessions(order_code);
CREATE INDEX idx_sdbs_parent_order ON seller_discord_bot_sessions(parent_order_id);
CREATE INDEX idx_sdbs_user_created ON seller_discord_bot_sessions(discord_user_id, created_at DESC);
CREATE INDEX idx_sdgl_seller_active ON seller_discord_guild_links(seller_id, is_active);
CREATE INDEX idx_sdlt_seller_expires ON seller_discord_link_tokens(seller_id, expires_at);
CREATE INDEX idx_security_logs_action_created ON security_logs(action, created_at DESC);
CREATE INDEX idx_security_logs_created_at ON security_logs(created_at DESC);
CREATE INDEX idx_security_logs_target_created ON security_logs(target_id, created_at DESC);
CREATE INDEX idx_seller_code_views_code ON seller_code_views(code_id);
CREATE INDEX idx_seller_code_views_seller ON seller_code_views(seller_id, viewed_at);
CREATE INDEX idx_seller_codes_batch ON seller_codes(batch_id);
CREATE INDEX idx_seller_codes_hash ON seller_codes(code_hash);
CREATE INDEX idx_seller_codes_order_status ON seller_codes(order_id, status);
CREATE INDEX idx_seller_codes_prod_status ON seller_codes(product_id, status, deleted_at);
CREATE INDEX idx_seller_codes_seller ON seller_codes(seller_id, status);
CREATE INDEX idx_seller_disputes_buyer ON seller_disputes(buyer_member_id);
CREATE INDEX idx_seller_disputes_order ON seller_disputes(order_id);
CREATE INDEX idx_seller_disputes_seller_status ON seller_disputes(seller_id, status);
CREATE INDEX idx_seller_disputes_sla_open ON seller_disputes(status, seller_sla_deadline_at);
CREATE INDEX idx_seller_disputes_status ON seller_disputes(status, created_at);
CREATE INDEX idx_seller_ledger_order ON seller_ledger(order_id);
CREATE INDEX idx_seller_ledger_seller ON seller_ledger(seller_id, created_at);
CREATE INDEX idx_seller_ledger_type ON seller_ledger(type, created_at);
CREATE INDEX idx_seller_mcp_call_logs_seller_created ON seller_mcp_call_logs(seller_id, created_at DESC);
CREATE INDEX idx_seller_mcp_call_logs_seller_idem ON seller_mcp_call_logs(seller_id, idempotency_key);
CREATE UNIQUE INDEX idx_seller_mcp_endpoints_seller_unique ON seller_mcp_endpoints(seller_id);
CREATE INDEX idx_seller_media_seller_hash ON seller_media_assets(seller_id, sha256_hash);
CREATE INDEX idx_seller_orders_bounty_id ON seller_orders(bounty_id);
CREATE INDEX idx_seller_orders_buyer ON seller_orders(buyer_member_id, created_at);
CREATE INDEX idx_seller_orders_code ON seller_orders(order_code);
CREATE INDEX idx_seller_orders_deleted_created ON seller_orders(deleted_at, created_at DESC);
CREATE INDEX idx_seller_orders_escrow_due ON seller_orders(status, hold_until) WHERE deleted_at IS NULL AND released_at IS NULL;
CREATE INDEX idx_seller_orders_hold ON seller_orders(status, hold_until);
CREATE INDEX idx_seller_orders_parent ON seller_orders(parent_order_id);
CREATE INDEX idx_seller_orders_seller ON seller_orders(seller_id, created_at);
CREATE INDEX idx_seller_orders_supplier_created ON seller_orders(supplier_seller_id, created_at DESC);
CREATE INDEX idx_seller_parent_orders_buyer ON seller_parent_orders(buyer_member_id, created_at);
CREATE INDEX idx_seller_parent_orders_status ON seller_parent_orders(status, expires_at);
CREATE INDEX idx_seller_products_ext_platform_status ON seller_products(external_platform, status);
CREATE INDEX idx_seller_products_game ON seller_products(game_slug, status);
CREATE INDEX idx_seller_products_rfq_active ON seller_products(rfq_enabled, status, deleted_at, is_paused, price_core);
CREATE INDEX idx_seller_products_seller ON seller_products(seller_id, deleted_at);
CREATE INDEX idx_seller_products_seller_status_del_created ON seller_products(seller_id, status, deleted_at, created_at DESC);
CREATE INDEX idx_seller_products_status ON seller_products(status, deleted_at);
CREATE INDEX idx_seller_products_status_del_created ON seller_products(status, deleted_at, created_at DESC);
CREATE INDEX idx_seller_products_storefront_featured_created ON seller_products(seller_id, status, deleted_at, COALESCE(is_featured, 0) DESC, created_at DESC);
CREATE INDEX idx_seller_promo_codes_seller ON seller_promo_codes(seller_id, status, expires_at);
CREATE INDEX idx_seller_promo_sub_audit ON seller_promo_submissions(status, audit_status, audit_due_at);
CREATE INDEX idx_seller_promo_sub_author ON seller_promo_submissions(author_key_hash, status);
CREATE INDEX idx_seller_promo_sub_seller ON seller_promo_submissions(seller_id, created_at DESC);
CREATE UNIQUE INDEX idx_seller_promo_sub_url_unique ON seller_promo_submissions(normalized_url_hash) WHERE status IN ('APPROVED', 'CLAWED_BACK');
CREATE INDEX idx_seller_qr_gateways_active ON seller_qr_gateways(seller_id, is_enabled, admin_locked, priority_order);
CREATE INDEX idx_seller_ratings_buyer ON seller_ratings(buyer_member_id);
CREATE INDEX idx_seller_ratings_order ON seller_ratings(order_id);
CREATE INDEX idx_seller_ratings_seller_status ON seller_ratings(seller_id, status);
CREATE UNIQUE INDEX idx_seller_sepay_bank_acc
          ON seller_sepay_configs(bank_name, account_number)
          WHERE account_number != '';
CREATE INDEX idx_seller_sepay_enabled_seller ON seller_sepay_configs(is_enabled, seller_id);
CREATE INDEX idx_seller_sepay_tx_seller_status
          ON seller_sepay_transactions(seller_id, status, created_at DESC);
CREATE INDEX idx_seller_sourcing_candidates_seller_published_day ON seller_sourcing_candidates(seller_id, status, decision_at);
CREATE INDEX idx_seller_sourcing_candidates_seller_status ON seller_sourcing_candidates(seller_id, status, created_at DESC);
CREATE INDEX idx_seller_sourcing_configs_enabled ON seller_sourcing_configs(is_enabled, admin_locked, updated_at);
CREATE INDEX idx_seller_subaccounts_member ON seller_subaccounts(member_id);
CREATE INDEX idx_seller_subaccounts_seller ON seller_subaccounts(seller_id);
CREATE INDEX idx_seller_withdrawals_seller ON seller_withdrawals(seller_id, created_at);
CREATE INDEX idx_seller_withdrawals_status ON seller_withdrawals(status, created_at);
CREATE INDEX idx_sellers_deleted_created ON sellers(deleted_at, created_at DESC);
CREATE INDEX idx_sellers_mcp_eligible ON sellers(mcp_eligible, status, deleted_at);
CREATE INDEX idx_sellers_owner ON sellers(owner_member_id);
CREATE INDEX idx_sellers_payment_country_mode ON sellers(payment_country_mode);
CREATE INDEX idx_sellers_saas_tier_expires ON sellers(saas_plan_tier, saas_plan_expires_at);
CREATE INDEX idx_sellers_slug ON sellers(slug);
CREATE INDEX idx_sellers_status ON sellers(status, deleted_at);
CREATE INDEX idx_sellers_status_deleted_created ON sellers(status, deleted_at, created_at DESC);
CREATE INDEX idx_sellers_status_expires ON sellers(status, expires_at);
CREATE INDEX idx_sepay_order_id ON sepay_transactions(order_id);
CREATE INDEX idx_sepay_status ON sepay_transactions(status);
CREATE INDEX idx_sepay_tx_id ON sepay_transactions(transaction_id);
CREATE INDEX idx_serj_status_updated ON scam_expire_recompute_jobs(status, updated_at DESC);
CREATE INDEX idx_sewl_seller_created ON seller_event_webhook_logs (seller_id, created_at DESC);
CREATE INDEX idx_shipping_tracking ON shipping_orders(tracking_code);
CREATE INDEX idx_shipping_wh_events_tracking ON shipping_webhook_events(tracking_code, created_at DESC);
CREATE INDEX idx_sil_hash_active ON shop_identifier_links(id_hash, id_type, is_active);
CREATE INDEX idx_sil_seller_active ON shop_identifier_links(seller_id, is_active);
CREATE INDEX idx_sir_hash_type ON scam_identifier_reports(id_hash, id_type);
CREATE INDEX idx_sir_source_reported ON scam_identifier_reports(source, last_reported_at DESC);
CREATE INDEX idx_smps_expires ON seller_momo_payment_sessions(expires_at);
CREATE UNIQUE INDEX idx_smt_gateway_trans_id ON seller_momo_transactions(gateway_trans_id);
CREATE INDEX idx_smt_order ON seller_momo_transactions(order_id);
CREATE INDEX idx_smt_shop_time ON seller_momo_transactions(shop_id, created_at DESC);
CREATE INDEX idx_so_gateway_payee_status ON seller_orders(gateway_payee_seller_id, status, created_at DESC);
CREATE INDEX idx_sponsored_ad_vouchers_target_seller ON sponsored_ad_vouchers(target_seller_id);
CREATE INDEX idx_sponsored_attr_campaign ON sponsored_order_attributions(campaign_id, status);
CREATE INDEX idx_sponsored_attr_parent ON sponsored_order_attributions(parent_order_id, status);
CREATE INDEX idx_sponsored_bids_date_zone
  ON sponsored_auction_bids(auction_date, zone_id, target_industry_id, hold_status, bid_amount_core DESC, created_at ASC);
CREATE INDEX idx_sponsored_bids_owner
  ON sponsored_auction_bids(owner_member_id, auction_date DESC);
CREATE INDEX idx_sponsored_campaigns_domain
  ON sponsored_campaigns(ext_domain, status);
CREATE INDEX idx_sponsored_campaigns_owner
  ON sponsored_campaigns(owner_member_id, created_at DESC);
CREATE INDEX idx_sponsored_campaigns_seller
  ON sponsored_campaigns(seller_id, status);
CREATE INDEX idx_sponsored_campaigns_status_ends ON sponsored_campaigns(status, ends_at);
CREATE INDEX idx_sponsored_campaigns_zone_status
  ON sponsored_campaigns(zone_id, status, moderation_status, daily_rate_core DESC);
CREATE INDEX idx_sponsored_dedup_created
  ON sponsored_click_dedup_logs(created_at);
CREATE INDEX idx_sponsored_fin_ops_ref ON sponsored_financial_ops(ref_id, op_type);
CREATE INDEX idx_sponsored_fin_ops_status ON sponsored_financial_ops(status, updated_at DESC);
CREATE INDEX idx_sponsored_settlements_date ON sponsored_auction_settlements(auction_date, status);
CREATE UNIQUE INDEX idx_spr_product_version_unique ON seller_product_releases(product_id, version) WHERE status != 'DELETED';
CREATE INDEX idx_spr_seller_product ON seller_product_releases(seller_id, product_id, created_at DESC);
CREATE INDEX idx_sra_appeals_seller ON shop_risk_appeals(seller_id, created_at DESC);
CREATE INDEX idx_sra_appeals_status ON shop_risk_appeals(status, sla_deadline_at ASC);
CREATE INDEX idx_sra_tier_assessed ON shop_risk_assessments(risk_tier, assessed_at DESC);
CREATE UNIQUE INDEX idx_ssi_invoice_code_unique ON seller_saas_invoices(invoice_code);
CREATE INDEX idx_ssi_seller_status ON seller_saas_invoices(seller_id, status, created_at DESC);
CREATE INDEX idx_stb_approval_locked ON seller_telegram_bots(approval_status, admin_locked, is_enabled, updated_at DESC);
CREATE INDEX idx_stbo_parent ON seller_telegram_bot_orders(parent_order_id);
CREATE INDEX idx_stbo_seller_user ON seller_telegram_bot_orders(seller_id, telegram_user_id, created_at DESC);
CREATE INDEX idx_stc_seller_member ON seller_telegram_customers(seller_id, linked_member_id);
CREATE INDEX idx_stcs_expires ON seller_telegram_checkout_sessions (expires_at);
CREATE INDEX idx_stlt_seller_member ON seller_telegram_link_tokens(seller_id, member_id, expires_at DESC);
CREATE INDEX idx_store_products_active ON store_products(is_active);
CREATE INDEX idx_store_products_active_created ON store_products(is_active, created_at DESC);
CREATE INDEX idx_store_products_active_sold_created ON store_products(is_active, sold_count DESC, created_at DESC);
CREATE INDEX idx_store_products_search_v2 ON store_products(is_active, current_price, created_at);
CREATE INDEX idx_store_products_seller_v2 ON store_products(seller_id, is_active);
CREATE INDEX idx_stos_expires ON seller_telegram_owner_sessions(expires_at);
CREATE INDEX idx_stsw_seller_product_status ON seller_telegram_stock_watches(seller_id, product_id, status, created_at ASC);
CREATE INDEX idx_stsw_seller_user ON seller_telegram_stock_watches(seller_id, telegram_user_id, status);
CREATE INDEX idx_stwd_created ON seller_telegram_webhook_dedup(created_at);
CREATE INDEX idx_sub_link ON mission_submissions(mission_id, proof_link);
CREATE INDEX idx_sub_mission ON mission_submissions(mission_id, status);
CREATE INDEX idx_sub_user ON mission_submissions(user_id, status);
CREATE INDEX idx_sup_deliveries_order ON supplier_fulfillment_deliveries(order_id);
CREATE INDEX idx_sup_deliveries_status ON supplier_fulfillment_deliveries(delivery_status, created_at);
CREATE INDEX idx_sup_deliveries_webhook ON supplier_fulfillment_deliveries(webhook_id, created_at);
CREATE INDEX idx_sup_webhooks_seller ON supplier_fulfillment_webhooks(seller_id, is_active);
CREATE INDEX idx_svr_order ON seller_voucher_redemptions(order_id);
CREATE UNIQUE INDEX idx_svr_voucher_member_slot ON seller_voucher_redemptions(voucher_id, member_id, slot_no) WHERE status = 'ACTIVE';
CREATE INDEX idx_tg_admin_log_action ON telegram_admin_log(action);
CREATE INDEX idx_tg_admin_log_created_at ON telegram_admin_log(created_at);
CREATE INDEX idx_tg_msg_chat_user ON telegram_messages(chat_id, user_id);
CREATE INDEX idx_tg_msg_created_at ON telegram_messages(created_at);
CREATE INDEX idx_tg_msg_msg_id ON telegram_messages(chat_id, message_id);
CREATE INDEX idx_tg_pending_chat ON telegram_pending_dm(chat_id);
CREATE INDEX idx_tg_pending_created ON telegram_pending_dm(created_at);
CREATE INDEX idx_tg_posted_posted_at ON telegram_posted_log(posted_at);
CREATE INDEX idx_tg_posted_ref_key ON telegram_posted_log(ref_key);
CREATE UNIQUE INDEX idx_tg_sub_chat_slug ON telegram_subscriptions(chat_id, game_slug);
CREATE INDEX idx_tg_sub_slug ON telegram_subscriptions(game_slug);
CREATE INDEX idx_tg_sub_user ON telegram_subscriptions(user_id);
CREATE INDEX idx_tg_tokens_expires ON telegram_link_tokens(expires_at);
CREATE INDEX idx_tg_tokens_user ON telegram_link_tokens(user_id);
CREATE INDEX idx_translations_lookup ON translations(object_type, object_id, language);
CREATE INDEX idx_tsl_entity_time ON trust_score_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX idx_tsl_pair_cap ON trust_score_logs(entity_type, entity_id, counterparty_id, reason_code, created_at DESC);
CREATE INDEX idx_uai_dev_ip_dev ON user_ai_api_devices(key_id, ip_address, device_id);
CREATE INDEX idx_uai_dev_key ON user_ai_api_devices(key_id);
CREATE INDEX idx_uak_active ON user_ai_api_keys(is_active);
CREATE INDEX idx_uak_hash ON user_ai_api_keys(key_hash);
CREATE INDEX idx_uak_member ON user_ai_api_keys(member_id);
CREATE INDEX idx_uasa_key ON user_ai_api_security_alerts(key_id);
CREATE INDEX idx_uasa_member_status ON user_ai_api_security_alerts(member_id, status);
CREATE INDEX idx_ucl_key_time ON user_ai_api_call_logs(key_id, created_at);
CREATE INDEX idx_ucl_member_time ON user_ai_api_call_logs(member_id, created_at);
CREATE INDEX idx_ups_member_active ON user_push_subscriptions(member_id, is_active);
CREATE UNIQUE INDEX idx_ups_member_endpoint_unique ON user_push_subscriptions(member_id, endpoint);
CREATE INDEX idx_user_addresses_user ON user_addresses(user_id, is_default);
CREATE INDEX idx_variants_product ON product_variants(product_id);
CREATE INDEX idx_voucher_redemptions_code ON voucher_redemptions(code);
CREATE INDEX idx_voucher_redemptions_member_code ON voucher_redemptions(member_id, code);
CREATE INDEX idx_voucher_redemptions_order ON voucher_redemptions(order_id);
CREATE INDEX idx_vouchers_code ON vouchers(code);
CREATE UNIQUE INDEX idx_vr_voucher_member_slot ON voucher_redemptions(voucher_id, member_id, slot_no) WHERE voucher_id IS NOT NULL AND member_id IS NOT NULL;
CREATE INDEX idx_wallet_tx_created_at ON wallet_transactions(created_at DESC);
CREATE INDEX idx_wallet_tx_email_created ON wallet_transactions(member_email, created_at DESC);
CREATE INDEX idx_wallet_tx_member_created ON wallet_transactions(member_id, created_at DESC);
CREATE INDEX idx_wallet_tx_order_id ON wallet_transactions(order_id);
CREATE INDEX idx_wallet_tx_type_status_created ON wallet_transactions(type, status, created_at DESC);
CREATE INDEX idx_wcg_virtual_events_created ON wcg_virtual_events(created_at DESC);
CREATE INDEX idx_webauthn_challenges_expires ON webauthn_challenges(expires_at);
CREATE UNIQUE INDEX idx_webauthn_challenges_value ON webauthn_challenges(challenge);
CREATE INDEX idx_wishlist_item ON user_wishlist(item_type, item_id);
CREATE INDEX idx_wishlist_user ON user_wishlist(user_id, created_at);
CREATE INDEX idx_zrss_hits_recent ON zero_result_search_stats(hit_count DESC, last_searched_at DESC);
CREATE UNIQUE INDEX uq_core_pay_active_parent ON seller_core_payment_attempts(parent_order_id) WHERE status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'COMPENSATING');
CREATE UNIQUE INDEX uq_sbc_matched_tx ON seller_billing_cycles(matched_sepay_tx_id) WHERE matched_sepay_tx_id IS NOT NULL AND matched_sepay_tx_id != '';
CREATE UNIQUE INDEX uq_sbc_sub_cycle_no ON seller_billing_cycles(subscription_id, cycle_no);
CREATE UNIQUE INDEX uq_sbc_sub_one_pending ON seller_billing_cycles(subscription_id) WHERE status = 'PENDING';

-- [3] TRIGGERS & VIEWS (1)
CREATE TRIGGER trg_sellers_clear_suspension_prior_status
AFTER UPDATE OF status ON sellers
FOR EACH ROW WHEN OLD.status = 'SUSPENDED' AND NEW.status <> 'SUSPENDED'
  AND NEW.suspended_from_status IS NOT NULL
BEGIN
  UPDATE sellers SET suspended_from_status = NULL WHERE id = NEW.id;
END;

PRAGMA foreign_keys = ON;
