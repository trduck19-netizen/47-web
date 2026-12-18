import { secureRandomFloat } from './secure_random';
/**
 * Cloudflare Edge Wishlist Service (Wishlist Sync API)
 * Manage user wishlists and tracked products in D1 user_wishlist table.
 */

export interface WishlistItem {
  id: string;
  user_id: string;
  item_type: 'game' | 'product';
  item_id: string;
  item_title?: string | null;
  item_image?: string | null;
  price_core?: number | null;
  created_at: string;
}

export interface ToggleWishlistParams {
  item_type?: 'game' | 'product';
  target_type?: 'game' | 'product';
  item_id?: string;
  target_id?: string;
  id?: string;
  item_title?: string;
  title?: string;
  name?: string;
  item_image?: string;
  image_url?: string;
  coverUrl?: string;
  price_core?: number;
  priceCore?: number;
}

/**
 * Get the full wishlist for a user
 */
export async function getWishlistForUser(db: D1Database, userId: string): Promise<WishlistItem[]> {
  const res = await db
    .prepare('SELECT * FROM user_wishlist WHERE user_id = ? ORDER BY created_at DESC')
    .bind(userId)
    .all<WishlistItem>();

  return res?.results || [];
}

/**
 * Add or remove an item from the wishlist (Toggle)
 */
export async function toggleWishlistItem(
  db: D1Database,
  userId: string,
  params: ToggleWishlistParams
): Promise<{ success: boolean; is_bookmarked: boolean; message: string; item?: WishlistItem }> {
  try {
    const item_id = (params.item_id || params.target_id || params.id || '').trim();

    if (!item_id) {
      return { success: false, is_bookmarked: false, message: 'Missing item_id.' };
    }

    const meta = (params as any).metadata || {};
    const rawType = params.item_type || params.target_type || meta.item_type || meta.target_type || 'game';
    const item_type = rawType === 'product' ? 'product' : 'game';
    const item_title = (params.item_title || params.title || params.name || meta.title || meta.name || meta.item_title || '').trim();
    const item_image = (params.item_image || params.image_url || params.coverUrl || meta.image_url || meta.item_image || meta.coverUrl || '').trim();
    const price_core = Number(params.price_core ?? params.priceCore ?? meta.price ?? meta.price_core ?? meta.priceCore ?? 0);

    // Check if item is already in wishlist
    const existing = await db
      .prepare('SELECT id FROM user_wishlist WHERE user_id = ? AND item_type = ? AND item_id = ? LIMIT 1')
      .bind(userId, item_type, item_id)
      .first<{ id: string }>();

    if (existing) {
      // Already present -> Remove
      await db.prepare('DELETE FROM user_wishlist WHERE id = ?').bind(existing.id).run();
      return {
        success: true,
        is_bookmarked: false,
        message: 'Removed from wishlist.',
      };
    } else {
      // Not present -> Insert
      const id = `wl_${Date.now().toString(36)}_${secureRandomFloat().toString(36).substring(2, 7)}`;
      const nowIso = new Date().toISOString();

      await db
        .prepare(`
          INSERT INTO user_wishlist (
            id, user_id, item_type, item_id, item_title, item_image, price_core, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .bind(
          id,
          userId,
          item_type,
          item_id,
          item_title || null,
          item_image || null,
          price_core || 0,
          nowIso
        )
        .run();

      const created = await db.prepare('SELECT * FROM user_wishlist WHERE id = ?').bind(id).first<WishlistItem>();

      return {
        success: true,
        is_bookmarked: true,
        message: 'Added to wishlist.',
        item: created || undefined,
      };
    }
  } catch (err: any) {
    return { success: false, is_bookmarked: false, message: err?.message || 'Wishlist operation failed.' };
  }
}

/**
 * Sync wishlist items from localStorage (array of slugs or IDs) into D1 upon sign-in
 */
export async function syncWishlistForUser(
  db: D1Database,
  userId: string,
  localItems: Array<{ item_id: string; item_type?: 'game' | 'product'; item_title?: string; item_image?: string }>
): Promise<WishlistItem[]> {
  if (Array.isArray(localItems) && localItems.length > 0) {
    const nowIso = new Date().toISOString();

    for (const it of localItems) {
      if (!it.item_id) continue;
      const type = it.item_type || 'game';

      const existing = await db
        .prepare('SELECT id FROM user_wishlist WHERE user_id = ? AND item_type = ? AND item_id = ? LIMIT 1')
        .bind(userId, type, it.item_id)
        .first<any>();

      if (!existing) {
        const id = `wl_${Date.now().toString(36)}_${secureRandomFloat().toString(36).substring(2, 7)}`;
        await db
          .prepare(`
            INSERT OR IGNORE INTO user_wishlist (
              id, user_id, item_type, item_id, item_title, item_image, price_core, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, 0, ?)
          `)
          .bind(id, userId, type, it.item_id, it.item_title || null, it.item_image || null, nowIso)
          .run()
          .catch(() => {});
      }
    }
  }

  return getWishlistForUser(db, userId);
}

/**
 * Clear the entire wishlist
 */
export async function clearWishlist(db: D1Database, userId: string): Promise<{ success: boolean; message: string }> {
  await db.prepare('DELETE FROM user_wishlist WHERE user_id = ?').bind(userId).run();
  return { success: true, message: 'Wishlist cleared.' };
}
