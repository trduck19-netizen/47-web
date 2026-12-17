import type { UserProfile } from '../types/game';
import {
  generateSessionToken,
  generateAvatarUrl,
  isValidUsername,
  isValidEmail,
} from '../utils/cryptoUtils';
import { dataService } from './dataService';
import { growthService } from './growthService';
import { broadcastCrossTabEvent } from '../utils/crossTabSync';

export interface RegisterPayload {
  username: string;
  email: string;
  password: string;
  displayName?: string;
  phone?: string;
  turnstileToken?: string;
}

export interface LoginPayload {
  identifier: string;
  password?: string;
  rememberMe?: boolean;
  turnstileToken?: string;
  isAdminLogin?: boolean;
}

export interface AuthResponse {
  success: boolean;
  message?: string;
  user?: UserProfile;
  member?: any;
  token?: string;
  otpPreview?: string;
}

class AuthService {
  private readonly TOKEN_KEY = 'pine_auth_token';
  private readonly REMEMBER_KEY = 'pine_remember_login';

  /**
   * Real-time Broadcast & Synchronization to Admin Console
   */
  public notifyAdminRealtime(member: any, user?: any): void {
    if (typeof window === 'undefined') return;
    try {
      // 1. Update localStorage wcg_admin_members_v4
      const membersRaw = localStorage.getItem('pine_admin_members_v4');
      const members: any[] = membersRaw ? JSON.parse(membersRaw) : [];
      const cleanMember = {
        id: member.id,
        displayName: member.displayName || member.username || 'Thành viên mới',
        email: member.email || '',
        phone: member.phone || '',
        role: member.role || 'MEMBER',
        balance: Number(member.balance || member.wallet_balance) || 0,
        totalSpent: Number(member.totalSpent) || 0,
        status: member.status || 'ACTIVE',
        avatar: member.avatar || member.avatar_url || generateAvatarUrl(member.displayName || member.username || member.id),
        passwordHash: member.passwordHash || '',
        salt: member.salt || '',
        createdAt: member.createdAt || member.created_at || new Date().toISOString(),
        lastLogin: new Date().toISOString(),
      };

      const existingIdx = members.findIndex(
        (m) => m.id === cleanMember.id || (cleanMember.email && m.email === cleanMember.email)
      );

      if (existingIdx >= 0) {
        members[existingIdx] = { ...members[existingIdx], ...cleanMember };
      } else {
        members.unshift(cleanMember);
      }
      localStorage.setItem('pine_admin_members_v4', JSON.stringify(members));

      // 2. BroadcastChannel to notify all active admin tabs immediately
      if ('BroadcastChannel' in window) {
        const channel = new BroadcastChannel('pine_data_sync');
        channel.postMessage({
          type: 'MEMBER_REGISTERED',
          payload: cleanMember,
          user: user || cleanMember,
          timestamp: Date.now(),
        });
      }

      // 3. Dispatch window events for same-page / embedded views
      window.dispatchEvent(
        new CustomEvent('pine_admin_data_updated', {
          detail: { type: 'MEMBERS_UPDATED', payload: cleanMember },
        })
      );
      window.dispatchEvent(
        new CustomEvent('pine_user_registered', {
          detail: { member: cleanMember, user: user || cleanMember },
        })
      );
      // KV storage is already handled server-side by /api/auth/register and /api/auth/login.
    } catch (e) {
      console.error('[AuthService] notifyAdminRealtime error:', e);
    }
  }

  private authMsg(vi: string, en: string): string {
    if (typeof window !== 'undefined') {
      try {
        const path = window.location?.pathname || '';
        if (/^\/vi(?:\/|$)/i.test(path)) return vi;
        if (/^\/(en|zh|th|lo|ru)(?:\/|$)/i.test(path)) return en;
        const stored = localStorage.getItem('pine_language');
        if (stored === 'vi') return vi;
        if (stored && stored !== 'vi') return en;
      } catch {}
    }
    return en;
  }

  // Register New Member
  async register(payload: RegisterPayload): Promise<AuthResponse> {
    const { username, email, password, displayName, phone, turnstileToken } = payload;

    // 1. Client-Side Input Validations
    const userCheck = isValidUsername(username);
    if (!userCheck.valid) {
      const cleanUser = (username || '').trim();
      if (cleanUser.length < 3) {
        return {
          success: false,
          message: this.authMsg('Tên đăng nhập phải có ít nhất 3 ký tự.', 'Username must be at least 3 characters.'),
        };
      }
      if (cleanUser.length > 25) {
        return {
          success: false,
          message: this.authMsg('Tên đăng nhập không được vượt quá 25 ký tự.', 'Username must not exceed 25 characters.'),
        };
      }
      return {
        success: false,
        message: this.authMsg(
          'Tên đăng nhập chỉ gồm chữ cái, số, dấu gạch ngang (-) và gạch dưới (_).',
          'Username may only contain letters, numbers, hyphens (-), and underscores (_).'
        ),
      };
    }

    if (!isValidEmail(email)) {
      return {
        success: false,
        message: this.authMsg('Địa chỉ email không đúng định dạng.', 'Please enter a valid email address.'),
      };
    }

    if (!password || password.length < 8) {
      return {
        success: false,
        message: this.authMsg('Mật khẩu phải có độ dài tối thiểu 8 ký tự.', 'Password must be at least 8 characters long.'),
      };
    }

    // 2. Client sends password to server for secure server-side salt generation and PBKDF2 hashing
    const cleanUsername = username.trim().toLowerCase();
    const cleanEmail = email.trim().toLowerCase();

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: cleanUsername,
          email: cleanEmail,
          displayName: displayName || cleanUsername,
          phone,
          password,
          turnstileToken,
        }),
      });

      if (!res.ok) {
        const errData: any = await res.json().catch(() => null);
        if (errData && errData.message) {
          return {
            success: false,
            message: errData.message,
          };
        }
        return {
          success: false,
          message: this.authMsg(
            'Đăng ký thất bại. Máy chủ từ chối yêu cầu (mã lỗi ' + res.status + ').',
            'Registration failed. Server rejected the request (HTTP ' + res.status + ').'
          ),
        };
      }

      const data: AuthResponse = await res.json();
      if (data.success && data.user) {
        this.saveSession(data.user, data.token || '', true);

        // Immediately notify admin in realtime
        const memberRecord = data.member || {
          id: data.user.id,
          displayName: data.user.displayName || data.user.username,
          email: data.user.email,
          phone: data.user.phone || phone,
          role: 'MEMBER',
          balance: data.user.wallet_balance || 0,
          totalSpent: 0,
          status: 'ACTIVE',
          avatar: data.user.avatar_url,
          createdAt: data.user.created_at || new Date().toISOString(),
          lastLogin: new Date().toISOString(),
        };

        this.notifyAdminRealtime(memberRecord, data.user);

        // Tự động kích hoạt ghi nhận mã giới thiệu nếu có
        try {
          const savedRef = typeof localStorage !== 'undefined' ? localStorage.getItem('pine_referrer_id') : null;
          if (savedRef && data.user?.id) {
            growthService.recordReferral(savedRef, data.user.id);
            localStorage.removeItem('pine_referrer_id');
          }
        } catch (refErr) {
          console.warn('[AuthService] referral tracking error:', refErr);
        }

        return data;
      } else if (data.message) {
        return data;
      }
    } catch (e: any) {
      console.error('[AuthService] register network error:', e);
      return {
        success: false,
        message: this.authMsg(
          'Không thể kết nối đến máy chủ xác thực. Vui lòng kiểm tra kết nối mạng và thử lại.',
          'Unable to reach the authentication server. Please check your connection and try again.'
        ),
      };
    }

    return {
      success: false,
      message: this.authMsg(
        'Không thể đăng ký tài khoản lúc này. Vui lòng thử lại sau.',
        'Unable to register an account right now. Please try again later.'
      ),
    };
  }

  // Login Member
  async login(payload: LoginPayload): Promise<AuthResponse> {
    const { identifier, password, rememberMe, turnstileToken, isAdminLogin } = payload;

    if (!identifier || !identifier.trim()) {
      return {
        success: false,
        message: this.authMsg('Vui lòng nhập tên đăng nhập hoặc email.', 'Please enter your username or email.'),
      };
    }

    if (!password) {
      return {
        success: false,
        message: this.authMsg('Vui lòng nhập mật khẩu.', 'Please enter your password.'),
      };
    }

    const cleanIdentifier = identifier.trim().toLowerCase();

    // 1. Chỉ gọi duy nhất endpoint cùng domain (/api/auth/login)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: cleanIdentifier,
          password,
          rememberMe,
          turnstileToken,
          isAdminLogin: Boolean(isAdminLogin),
        }),
      });

      if (res.status === 429) {
        const data: any = await res.json().catch(() => ({}));
        return {
          success: false,
          message:
            data?.message ||
            this.authMsg(
              'Địa chỉ IP của bạn đã bị tạm khóa do thử sai quá nhiều lần. Vui lòng thử lại sau 15 phút.',
              'Your IP has been temporarily locked due to too many failed attempts. Please try again in 15 minutes.'
            ),
        };
      }

      if (res.status === 401 || res.status === 403) {
        const data: any = await res.json().catch(() => ({}));
        return {
          success: false,
          message:
            data?.message ||
            this.authMsg('Tên đăng nhập hoặc mật khẩu không chính xác.', 'Invalid username or password.'),
        };
      }

      if (res.status === 400) {
        const data: any = await res.json().catch(() => ({}));
        return {
          success: false,
          message: data?.message || this.authMsg('Dữ liệu đăng nhập không hợp lệ.', 'Invalid login credentials.'),
        };
      }

      if (res.status === 503) {
        const data: any = await res.json().catch(() => ({}));
        return {
          success: false,
          message:
            data?.message ||
            this.authMsg(
              'Máy chủ chưa cấu hình JWT_SECRET, vui lòng liên hệ quản trị viên.',
              'Authentication service is temporarily unavailable. Please contact the administrator.'
            ),
          error: data?.error,
        };
      }

      if (res.status >= 500) {
        const data: any = await res.json().catch(() => ({}));
        return {
          success: false,
          message:
            data?.message ||
            this.authMsg(
              'Không kết nối được máy chủ quản trị, vui lòng thử lại sau.',
              'Unable to connect to the server. Please try again later.'
            ),
          error: data?.error,
        };
      }

      if (res.ok) {
        const data: AuthResponse = await res.json();
        if (data.success && data.user) {
          if (data.syncKey) {
            localStorage.setItem('pine_admin_sync_key', data.syncKey);
            sessionStorage.setItem('pine_admin_sync_key', data.syncKey);
          }
          this.saveSession(data.user, data.token || '', Boolean(rememberMe));
          return data;
        } else if (data.message) {
          return data;
        }
      }

      const errData: any = await res.json().catch(() => ({}));
      return {
        success: false,
        message:
          errData?.message ||
          this.authMsg(
            'Không kết nối được máy chủ quản trị, vui lòng thử lại sau.',
            'Unable to connect to the server. Please try again later.'
          ),
      };
    } catch (networkErr: any) {
      return {
        success: false,
        message: this.authMsg(
          'Không kết nối được máy chủ quản trị, vui lòng thử lại sau.',
          'Unable to connect to the server. Please try again later.'
        ),
      };
    }
  }

  // Google OAuth2 Login / Register
  async loginWithGoogle(credential: string): Promise<AuthResponse> {
    if (!credential || !credential.trim()) {
      return {
        success: false,
        message: this.authMsg('Thiếu Google Credential Token.', 'Missing Google credential token.'),
      };
    }

    try {
      const res = await fetch('/api/auth/oauth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential }),
      });

      const data: any = await res.json().catch(() => ({}));

      if (res.ok && data.success && data.member) {
        const userObj: UserProfile = {
          id: data.member.id,
          username: data.member.username,
          displayName: data.member.display_name || data.member.username,
          email: data.member.email,
          role: data.member.role || 'MEMBER',
          avatar_url: data.member.avatar_url,
          avatar: data.member.avatar_url,
          wallet_balance: Number(data.member.balance) || 0,
          total_spent: Number(data.member.total_spent) || 0,
          session_token: data.token,
          createdAt: data.member.created_at || new Date().toISOString(),
          lastLogin: new Date().toISOString(),
        };

        this.saveSession(userObj, data.token || '', true);
        this.notifyAdminRealtime(data.member, userObj);

        // Kích hoạt đồng bộ wishlist sau khi đăng nhập Google
        try {
          const { wishlistService } = await import('./wishlistService');
          wishlistService.syncWishlistToServer().catch(() => {});
        } catch {}

        return {
          success: true,
          message: data.message || this.authMsg('Đăng nhập Google thành công!', 'Signed in with Google successfully!'),
          user: userObj,
          token: data.token,
          member: data.member,
        };
      }

      return {
        success: false,
        message:
          data.message ||
          this.authMsg('Đăng nhập bằng Google không thành công. Vui lòng thử lại.', 'Google sign-in failed. Please try again.'),
      };
    } catch (err: any) {
      return {
        success: false,
        message: this.authMsg(
          'Lỗi mạng khi kết nối tới máy chủ đăng nhập Google: ' + (err?.message || ''),
          'Network error while connecting to Google sign-in server: ' + (err?.message || '')
        ),
      };
    }
  }

  // Request Password Reset OTP
  async requestResetOtp(identifier: string): Promise<AuthResponse> {
    if (!identifier || !identifier.trim()) {
      return {
        success: false,
        message: this.authMsg('Vui lòng nhập tên tài khoản hoặc email.', 'Please enter your username or email.'),
      };
    }

    const cleanIdentifier = identifier.trim().toLowerCase();

    // 1. Try Cloudflare Endpoint
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'request_otp', identifier: cleanIdentifier }),
      });
      const data = await res.json().catch(() => null);
      if (data) {
        return data;
      }
    } catch {}

    return {
      success: false,
      message: this.authMsg(
        'Không thể kết nối đến máy chủ xác thực OTP. Vui lòng thử lại sau.',
        'Unable to reach the OTP verification server. Please try again later.'
      ),
    };
  }

  // Confirm Password Reset
  async confirmPasswordReset(identifier: string, otpCode: string, newPass: string): Promise<AuthResponse> {
    if (!otpCode || !newPass) {
      return {
        success: false,
        message: this.authMsg('Vui lòng nhập đầy đủ mã OTP và mật khẩu mới.', 'Please enter both the OTP code and your new password.'),
      };
    }

    if (newPass.length < 8) {
      return {
        success: false,
        message: this.authMsg('Mật khẩu mới phải có ít nhất 8 ký tự.', 'New password must be at least 8 characters long.'),
      };
    }

    const cleanIdentifier = identifier.trim().toLowerCase();

    // Call Cloudflare Endpoint
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reset_password',
          identifier: cleanIdentifier,
          otpCode,
          newPassword: newPass,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        sessionStorage.removeItem(`pine_otp_${cleanIdentifier}`);
        return data;
      }
      return {
        success: false,
        message:
          data.message ||
          this.authMsg(
            'Đặt lại mật khẩu thất bại, vui lòng kiểm tra lại mã OTP hoặc thử lại sau.',
            'Password reset failed. Please verify your OTP code and try again.'
          ),
      };
    } catch {
      return {
        success: false,
        message: this.authMsg(
          'Không thể kết nối đến máy chủ xác thực OTP. Vui lòng thử lại sau.',
          'Unable to reach the OTP verification server. Please try again later.'
        ),
      };
    }
  }

  // Session Management
  saveSession(user: UserProfile, token: string, remember: boolean = true): void {
    // Wipe previous account's session + account-scoped caches cleanly BEFORE saving the new session
    dataService.clearUserMultiTier({ keepExplicitLogout: false });
    if (user && token) {
      user.session_token = token;
    }
    if (token) {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem('pine_explicit_logout');
          localStorage.setItem(this.TOKEN_KEY, token);
          localStorage.setItem(this.REMEMBER_KEY, remember ? 'true' : 'false');
        }
      } catch {}
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(this.TOKEN_KEY, token);
        }
      } catch {}
      try {
        if (typeof document !== 'undefined') {
          const expires = new Date(Date.now() + 365 * 864e5).toUTCString();
          document.cookie = `${this.TOKEN_KEY}=${encodeURIComponent(token)}; expires=${expires}; path=/; SameSite=Lax`;
        }
      } catch {}
    }
    dataService.saveCurrentUser(user);
    if (typeof window !== 'undefined' && token) {
      window.dispatchEvent(new CustomEvent('pine_auth_state_changed', { detail: { loggedIn: true } }));
      broadcastCrossTabEvent('AUTH_UPDATED');
    }
  }

  getToken(): string {
    if (typeof window === 'undefined') return '';
    let token =
      localStorage.getItem(this.TOKEN_KEY) ||
      sessionStorage.getItem(this.TOKEN_KEY) ||
      dataService.getCurrentUser()?.session_token ||
      '';
    if (!token && typeof document !== 'undefined') {
      const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${this.TOKEN_KEY}=([^;]+)`));
      if (match) {
        try {
          token = decodeURIComponent(match[1]);
        } catch {}
      }
    }
    if (token) {
      // Auto-heal storage so other tabs or refreshed pages never lose session
      if (!localStorage.getItem(this.TOKEN_KEY)) {
        localStorage.setItem(this.TOKEN_KEY, token);
      }
      if (!sessionStorage.getItem(this.TOKEN_KEY)) {
        sessionStorage.setItem(this.TOKEN_KEY, token);
      }
    }
    return token;
  }

  // Update Character / User Profile
  async updateProfile(payload: {
    displayName?: string;
    avatar_url?: string;
    phone?: string;
    oldPassword?: string;
    newPassword?: string;
  }): Promise<{ success: boolean; message: string; user?: UserProfile; passwordChanged?: boolean }> {
    const token = this.getToken();
    const currentUser = dataService.getCurrentUser();
    if (!currentUser) {
      return { success: false, message: this.authMsg('Bạn chưa đăng nhập.', 'You are not signed in.') };
    }

    // 1. Try server endpoint
    try {
      const res = await fetch('/api/auth/me', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify(payload),
      });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        if (data.passwordChanged) {
          return {
            success: true,
            passwordChanged: true,
            message:
              data.message ||
              this.authMsg(
                'Đổi mật khẩu thành công! Toàn bộ phiên đăng nhập cũ đã được thu hồi. Vui lòng đăng nhập lại bằng mật khẩu mới.',
                'Password changed successfully! All previous sessions have been revoked. Please sign in again with your new password.'
              ),
          };
        }
        if (data.user) {
          dataService.saveCurrentUser(data.user);
          this.notifyAdminRealtime(data.user, data.user);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('pine_user_updated', { detail: data.user }));
          }
          return {
            success: true,
            message: data.message || this.authMsg('Cập nhật thông tin tài khoản thành công!', 'Account profile updated successfully!'),
            user: data.user,
          };
        }
      }
      return {
        success: false,
        message:
          data?.message ||
          data?.error ||
          this.authMsg(
            `Không thể cập nhật thông tin (HTTP ${res.status}).`,
            `Unable to update profile (HTTP ${res.status}).`
          ),
      };
    } catch (e: any) {
      console.error('[AuthService] updateProfile network error:', e);
      return {
        success: false,
        message: this.authMsg(
          'Không thể kết nối đến máy chủ để cập nhật thông tin. Vui lòng kiểm tra kết nối mạng và thử lại.',
          'Unable to reach the server to update profile. Please check your connection and try again.'
        ),
      };
    }
  }

  logout(): void {
    dataService.saveCurrentUser(null);
    try {
      localStorage.removeItem(this.TOKEN_KEY);
      localStorage.removeItem(this.REMEMBER_KEY);
      localStorage.removeItem('pine_user_wishlist_local');
      sessionStorage.removeItem(this.TOKEN_KEY);
      if (typeof document !== 'undefined') {
        document.cookie = `${this.TOKEN_KEY}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; SameSite=Lax`;
        document.cookie = 'pine_auth_user=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; SameSite=Lax';
      }
      // BẮT BUỘC phát sự kiện SAU KHI đã xóa toàn bộ token để listener kiểm tra getAuthToken() === '' và reset sạch wishlist
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('pine_auth_state_changed', { detail: { loggedIn: false } }));
        broadcastCrossTabEvent('AUTH_LOGOUT');
      }
    } catch {}
  }
}

export const authService = new AuthService();
