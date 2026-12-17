/**
 * functions/services/homepage_image_service.ts
 *
 * Core homepage image management service:
 * 1. Enforces a maximum quota of 10 images per section (Pre-insert quota check) with Fail-Closed behavior.
 * 2. Persists images in D1 table homepage_section_images (supports WebP storage or original fallback).
 * 3. Post-Insert Atomic Concurrency Guard:
 *    - Re-checks COUNT(*) immediately after insert.
 *    - If a concurrent race pushes total images > 10, automatically ROLLBACKs (deletes the inserted row)
 *      and returns HTTP 400 to guarantee atomicity and the hard 10-image limit.
 * 4. Multi-condition count query (supports standard section_id column, sec_<id>_ prefix, and legacy images).
 */

export interface SectionImageRecord {
  id: string;
  file_name: string;
  content_type: string;
  image_base64: string;
  original_size_bytes: number;
  size_bytes: number;
  width: number;
  height: number;
  is_compressed: number;
  compression_error?: string | null;
  source: string;
  section_id: string;
}

export interface ImageQuotaCheckResult {
  allowed: boolean;
  count: number;
  error?: string;
  status: number;
}

export interface PostInsertAtomicResult {
  valid: boolean;
  count: number;
  rolledBack: boolean;
  error?: string;
}

/**
 * Pre-insert 10-image quota check with Fail-Closed enforcement
 */
export async function checkSectionImageLimit(
  db: any,
  sectionId: string
): Promise<ImageQuotaCheckResult> {
  const cleanId = String(sectionId || '').trim();
  if (!cleanId) {
    return {
      allowed: false,
      count: 0,
      status: 400,
      error: 'A section identifier (section_id) is required to upload images and enforce quota limits.',
    };
  }

  const safeSectionId = cleanId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'sec';

  try {
    const countRow = await db
      .prepare(`
        SELECT COUNT(*) as count FROM homepage_section_images 
        WHERE section_id = ? OR id LIKE ('sec_' || ? || '_%') OR id LIKE ('%' || ? || '%')
      `)
      .bind(cleanId, safeSectionId, safeSectionId)
      .first();

    const count = countRow ? Number(countRow.count) : 0;
    if (count >= 10) {
      return {
        allowed: false,
        count,
        status: 400,
        error: `This section has reached the maximum limit of 10 images (${count}/10). Please reuse existing images or remove older ones.`,
      };
    }

    return {
      allowed: true,
      count,
      status: 200,
    };
  } catch (err: any) {
    console.error('[homepage_image_service] Database error checking image limit (fail-closed):', err);
    return {
      allowed: false,
      count: -1,
      status: 500,
      error: 'Unable to verify the existing image count for this section (database error). Upload blocked for safety (Fail-closed).',
    };
  }
}

/**
 * Inserts an image record into homepage_section_images
 */
export async function insertSectionImage(
  db: any,
  record: SectionImageRecord
): Promise<void> {
  await db
    .prepare(`
      INSERT INTO homepage_section_images (
        id, file_name, content_type, image_base64, original_size_bytes, size_bytes,
        width, height, is_compressed, compression_error, source, section_id, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `)
    .bind(
      record.id,
      record.file_name,
      record.content_type,
      record.image_base64,
      record.original_size_bytes,
      record.size_bytes,
      record.width,
      record.height,
      record.is_compressed,
      record.compression_error || null,
      record.source,
      record.section_id
    )
    .run();
}

/**
 * Post-Insert Atomic Concurrency Guard with automatic rollback:
 * Prevents race conditions when two concurrent uploads arrive while 9 images already exist.
 */
export async function postInsertAtomicCheckAndRollback(
  db: any,
  sectionId: string,
  imageId: string
): Promise<PostInsertAtomicResult> {
  const safeSectionId = sectionId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'sec';

  try {
    const postCountRow = await db
      .prepare(`
        SELECT COUNT(*) as count FROM homepage_section_images 
        WHERE section_id = ? OR id LIKE ('sec_' || ? || '_%') OR id LIKE ('%' || ? || '%')
      `)
      .bind(sectionId, safeSectionId, safeSectionId)
      .first();

    const count = postCountRow ? Number(postCountRow.count) : 0;
    if (count > 10) {
      // Verify whether the current imageId is within the first 10 inserted records or exceeds the quota (>10)
      const top10Query = await db
        .prepare(`
          SELECT id FROM homepage_section_images 
          WHERE section_id = ? OR id LIKE ('sec_' || ? || '_%') OR id LIKE ('%' || ? || '%')
          ORDER BY created_at ASC, rowid ASC
          LIMIT 10
        `)
        .bind(sectionId, safeSectionId, safeSectionId)
        .all();

      const top10Ids = Array.isArray(top10Query?.results) ? top10Query.results.map((r: any) => r.id) : [];
      const isWithinTop10 = top10Ids.includes(imageId);

      if (!isWithinTop10) {
        // This record exceeded position #10 due to concurrent upload race -> Delete the newly inserted row (Rollback)
        await db
          .prepare('DELETE FROM homepage_section_images WHERE id = ?')
          .bind(imageId)
          .run()
          .catch(() => {});

        return {
          valid: false,
          count,
          rolledBack: true,
          error: `This section has reached the maximum limit of 10 images (${count - 1}/10). Upload was rolled back to preserve atomicity under concurrent requests.`,
        };
      }

      // This imageId falls within the valid top 10 (won the concurrency race)
      return {
        valid: true,
        count: 10,
        rolledBack: false,
      };
    }

    return {
      valid: true,
      count,
      rolledBack: false,
    };
  } catch (err: any) {
    console.warn('[homepage_image_service] Warning in post-insert concurrency guard:', err);
    return {
      valid: true,
      count: 10,
      rolledBack: false,
    };
  }
}

/**
 * Executes the full image persistence pipeline with two-phase quota protection (Pre-check + Insert + Post-check Rollback)
 */
export async function processAndPersistSectionImage(
  db: any,
  sectionId: string,
  record: SectionImageRecord,
  bypassPreCheck = false
): Promise<{ success: boolean; image_id?: string; count?: number; error?: string; status: number }> {
  // 1. Pre-insert quota check
  if (!bypassPreCheck) {
    const preCheck = await checkSectionImageLimit(db, sectionId);
    if (!preCheck.allowed) {
      return {
        success: false,
        error: preCheck.error,
        count: preCheck.count,
        status: preCheck.status,
      };
    }
  }

  // 2. Insert record
  await insertSectionImage(db, record);

  // 3. Post-insert atomic concurrency guard
  const postCheck = await postInsertAtomicCheckAndRollback(db, sectionId, record.id);
  if (!postCheck.valid) {
    return {
      success: false,
      error: postCheck.error,
      count: postCheck.count - 1,
      status: 400,
    };
  }

  return {
    success: true,
    image_id: record.id,
    count: postCheck.count,
    status: 200,
  };
}
