import { secureRandomFloat } from './secure_random';
export interface ProductReviewRecord {
  id: string;
  product_id: string;
  user_id: string;
  user_name: string | null;
  rating: number;
  comment: string | null;
  status: 'pending' | 'approved' | 'rejected';
  admin_note?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReviewSummary {
  averageRating: number | null; // null if no reviews exist yet
  totalReviews: number;
  starDistribution: Record<1 | 2 | 3 | 4 | 5, number>;
  reviews: ProductReviewRecord[];
  canReview?: boolean;
  hasPurchased?: boolean;
  hasReviewed?: boolean;
}

async function hasVerifiedProductPurchase(db: D1Database, userId: string, productId: string): Promise<boolean> {
  const orderCheck = await db
    .prepare(`
      SELECT id FROM orders
      WHERE member_id = ?
        AND product_id = ?
        AND UPPER(COALESCE(status, '')) IN ('COMPLETED', 'HOLDING', 'PAID', 'DELIVERED')
        AND UPPER(COALESCE(payment_status, '')) = 'PAID'
        AND UPPER(COALESCE(escrow_status, 'NONE')) NOT IN ('REFUNDED', 'DISPUTED')
      LIMIT 1
    `)
    .bind(userId, productId)
    .first<any>();
  if (orderCheck) return true;

  const sellerOrderCheck = await db
    .prepare(`
      SELECT id FROM seller_orders
      WHERE buyer_member_id = ?
        AND product_id = ?
        AND UPPER(COALESCE(status, '')) IN ('PAID', 'DELIVERED', 'COMPLETED')
        AND deleted_at IS NULL
      LIMIT 1
    `)
    .bind(userId, productId)
    .first<any>();
  return Boolean(sellerOrderCheck);
}

function buildSyncProductRatingStmt(db: D1Database, productId: string): D1PreparedStatement {
  return db
    .prepare(`
      UPDATE products
      SET rating_count = (SELECT COUNT(*) FROM product_reviews WHERE product_id = ? AND status = 'approved'),
          rating_avg = COALESCE(
            (SELECT ROUND(AVG(rating), 1) FROM product_reviews WHERE product_id = ? AND status = 'approved'),
            5.0
          ),
          updated_at = datetime('now')
      WHERE id = ?
    `)
    .bind(productId, productId, productId);
}

/**
 * Fetch approved product reviews and rating summary statistics
 */
export async function getProductReviews(
  db: D1Database,
  productId: string,
  currentUserId?: string
): Promise<ReviewSummary> {
  const [reviewsRes, aggRow] = await Promise.all([
    db
      .prepare(`
        SELECT * FROM product_reviews
        WHERE product_id = ? AND status = 'approved'
        ORDER BY created_at DESC
        LIMIT 100
      `)
      .bind(productId)
      .all<ProductReviewRecord>(),
    db
      .prepare(`
        SELECT COUNT(*) AS total_cnt,
               AVG(rating) AS avg_rating,
               SUM(CASE WHEN rating = 5 THEN 1 ELSE 0 END) AS s5,
               SUM(CASE WHEN rating = 4 THEN 1 ELSE 0 END) AS s4,
               SUM(CASE WHEN rating = 3 THEN 1 ELSE 0 END) AS s3,
               SUM(CASE WHEN rating = 2 THEN 1 ELSE 0 END) AS s2,
               SUM(CASE WHEN rating = 1 THEN 1 ELSE 0 END) AS s1
        FROM product_reviews
        WHERE product_id = ? AND status = 'approved'
      `)
      .bind(productId)
      .first<any>(),
  ]);

  const reviews = reviewsRes?.results || [];
  const totalReviews = Number(aggRow?.total_cnt ?? 0);

  const starDistribution: Record<1 | 2 | 3 | 4 | 5, number> = {
    5: Number(aggRow?.s5 || 0),
    4: Number(aggRow?.s4 || 0),
    3: Number(aggRow?.s3 || 0),
    2: Number(aggRow?.s2 || 0),
    1: Number(aggRow?.s1 || 0),
  };

  const averageRating =
    totalReviews > 0 && aggRow?.avg_rating !== null && aggRow?.avg_rating !== undefined
      ? Math.round(Number(aggRow.avg_rating) * 10) / 10
      : null;

  let canReview = false;
  let hasPurchased = false;
  let hasReviewed = false;

  if (currentUserId) {
    // 1. Check whether user has already submitted a review
    const existing = await db
      .prepare("SELECT id FROM product_reviews WHERE product_id = ? AND user_id = ? LIMIT 1")
      .bind(productId, currentUserId)
      .first<any>();

    hasReviewed = !!existing;

    // 2. Check whether user has purchased the product (excluding REFUNDED / DISPUTED orders)
    hasPurchased = await hasVerifiedProductPurchase(db, currentUserId, productId);
    canReview = hasPurchased && !hasReviewed;
  }

  return {
    averageRating,
    totalReviews,
    starDistribution,
    reviews,
    canReview,
    hasPurchased,
    hasReviewed,
  };
}

/**
 * Submit a product review (verified buyers only)
 */
export async function createProductReview(
  db: D1Database,
  params: {
    productId: string;
    userId: string;
    userName?: string;
    rating: number;
    comment: string;
  }
): Promise<{ success: boolean; message: string; review?: any; code?: string }> {
  try {
    const { productId, userId, userName, rating, comment } = params;

    // 1. Validate rating strictly (1..5 integer, no NaN/0 -> 5 fallback)
    const numRating = Number(rating);
    if (!Number.isFinite(numRating) || !Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
      return { success: false, message: 'Rating must be an integer between 1 and 5.', code: 'INVALID_RATING' };
    }

    // 2. Check whether this account has already reviewed this product
    const existing = await db
      .prepare("SELECT id FROM product_reviews WHERE product_id = ? AND user_id = ? LIMIT 1")
      .bind(productId, userId)
      .first<any>();

    if (existing) {
      return { success: false, message: 'You have already reviewed this product. Each account may submit one review.', code: 'ALREADY_REVIEWED' };
    }

    // 3. Verify purchase history for this product (excluding REFUNDED/DISPUTED orders)
    const hasBought = await hasVerifiedProductPurchase(db, userId, productId);

    if (!hasBought) {
      return {
        success: false,
        message: 'You can only review this product after purchasing it.',
        code: 'NOT_PURCHASED',
      };
    }

    // 4. Save review in pending moderation state
    const reviewId = `rev_${Date.now().toString(36)}_${secureRandomFloat().toString(36).substring(2, 6)}`;
    const nowIso = new Date().toISOString();

    await db
      .prepare(`
        INSERT INTO product_reviews (
          id, product_id, user_id, user_name, rating, comment, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)
      `)
      .bind(
        reviewId,
        productId,
        userId,
        userName || 'Customer',
        numRating,
        (comment || '').trim(),
        nowIso,
        nowIso
      )
      .run();

    return {
      success: true,
      message: 'Review submitted! It is pending administrator approval before appearing publicly.',
      review: {
        id: reviewId,
        productId,
        rating: numRating,
        comment,
        status: 'pending',
        createdAt: nowIso,
      },
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to save review.' };
  }
}

/**
 * Admin approves a review (syncs products.rating_avg & rating_count)
 */
export async function approveReview(
  db: D1Database,
  reviewId: string
): Promise<{ success: boolean; message: string }> {
  try {
    const row = await db
      .prepare('SELECT product_id FROM product_reviews WHERE id = ? LIMIT 1')
      .bind(reviewId)
      .first<{ product_id?: string }>();
    if (!row?.product_id) {
      return { success: false, message: 'Review not found for approval.' };
    }

    await db.batch([
      db.prepare("UPDATE product_reviews SET status = 'approved', updated_at = datetime('now') WHERE id = ?").bind(reviewId),
      buildSyncProductRatingStmt(db, String(row.product_id)),
    ]);

    return { success: true, message: 'Review approved successfully!' };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to approve review.' };
  }
}

/**
 * Admin rejects a review (syncs products.rating_avg & rating_count)
 */
export async function rejectReview(
  db: D1Database,
  reviewId: string,
  adminNote?: string
): Promise<{ success: boolean; message: string }> {
  try {
    const row = await db
      .prepare('SELECT product_id FROM product_reviews WHERE id = ? LIMIT 1')
      .bind(reviewId)
      .first<{ product_id?: string }>();
    if (!row?.product_id) {
      return { success: false, message: 'Review not found for rejection.' };
    }

    await db.batch([
      db
        .prepare("UPDATE product_reviews SET status = 'rejected', admin_note = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(adminNote || 'Inappropriate content', reviewId),
      buildSyncProductRatingStmt(db, String(row.product_id)),
    ]);

    return { success: true, message: 'Review rejected.' };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to reject review.' };
  }
}

/**
 * Admin permanently deletes a review (syncs products.rating_avg & rating_count)
 */
export async function deleteReview(
  db: D1Database,
  reviewId: string
): Promise<{ success: boolean; message: string }> {
  try {
    const row = await db
      .prepare('SELECT product_id FROM product_reviews WHERE id = ? LIMIT 1')
      .bind(reviewId)
      .first<{ product_id?: string }>();
    if (!row?.product_id) {
      return { success: false, message: 'Review not found for deletion.' };
    }

    await db.batch([
      db.prepare('DELETE FROM product_reviews WHERE id = ?').bind(reviewId),
      buildSyncProductRatingStmt(db, String(row.product_id)),
    ]);

    return { success: true, message: 'Review deleted successfully.' };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to delete review.' };
  }
}

/**
 * Admin fetches all reviews (optionally filtered by status)
 */
export async function listAdminReviews(
  db: D1Database,
  status?: string
): Promise<{ success: boolean; reviews: ProductReviewRecord[] }> {
  try {
    let query = "SELECT * FROM product_reviews";
    const params: any[] = [];
    if (status && ['pending', 'approved', 'rejected'].includes(status)) {
      query += " WHERE status = ?";
      params.push(status);
    }
    query += " ORDER BY created_at DESC LIMIT 200";
    const res = await (params.length > 0 ? db.prepare(query).bind(...params).all<ProductReviewRecord>() : db.prepare(query).all<ProductReviewRecord>());
    return { success: true, reviews: res?.results || [] };
  } catch (err: any) {
    return { success: false, reviews: [] };
  }
}
