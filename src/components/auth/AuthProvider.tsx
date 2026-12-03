import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type AdminRole = 'FULL_ADMIN' | 'QR_SCANNER';

export interface StudentUserMetadata {
  full_name?: string;
  name?: string;
  avatar_url?: string;
  picture?: string;
  studentId?: string;
  userId?: string;
  mobile?: string;
  address?: string;
  fatherName?: string;
  motherName?: string;
  gender?: string;
  bloodGroup?: string;
  parentPhone?: string;
  institute?: string;
  studentClass?: string;
  sscYear?: string;
  hscYear?: string;
  isVerified?: boolean;
  qrToken?: string;
  lockedIdentity?: {
    fullName?: boolean;
    fatherName?: boolean;
    motherName?: boolean;
    parentPhone?: boolean;
  };
}

export interface User {
  id: string;
  email: string;
  user_metadata: StudentUserMetadata;
}

interface AuthContextType {
  user: User | null;
  isAdmin: boolean;
  adminRole: AdminRole | null;
  adminToken: string | null;
  studentToken: string | null;
  loading: boolean;
  setStudentAuthenticated: (token: string, studentUser: User) => void;
  updateStudentProfile: (updates: Partial<StudentUserMetadata> & { email?: string }) => Promise<{
    ok: boolean;
    error?: string;
  }>;
  setAdminAuthenticated: (
    token: string,
    admin: { id?: string; email: string; name?: string; username?: string; role?: AdminRole }
  ) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isAdmin: false,
  adminRole: null,
  adminToken: null,
  studentToken: null,
  loading: true,
  setStudentAuthenticated: () => {},
  updateStudentProfile: async () => ({ ok: false }),
  setAdminAuthenticated: () => {},
  signOut: async () => {},
});

export function getLocalMaxStudentRoll(): number {
  try {
    const users = JSON.parse(localStorage.getItem('restored_users') || '[]');
    if (!Array.isArray(users)) return 0;
    const uopIds = users
      .map((u: any) => u?.user_metadata?.studentId)
      .filter((id: unknown): id is string => typeof id === 'string' && id.startsWith('UOP-'))
      .map((id: string) => parseInt(id.split('-')[1], 10))
      .filter((num: number) => !isNaN(num));
    return uopIds.length > 0 ? Math.max(...uopIds) : 0;
  } catch {
    return 0;
  }
}

function syncStudentToLocalRegistry(studentUser: User): void {
  try {
    const usersRaw = localStorage.getItem('restored_users');
    const users: User[] = usersRaw ? JSON.parse(usersRaw) : [];
    const idx = Array.isArray(users) ? users.findIndex((u) => u.id === studentUser.id) : -1;
    const nextUsers = Array.isArray(users) ? [...users] : [];
    if (idx >= 0) {
      nextUsers[idx] = studentUser;
    } else {
      nextUsers.push(studentUser);
    }
    localStorage.setItem('restored_users', JSON.stringify(nextUsers));
    localStorage.setItem('restored_user', JSON.stringify(studentUser));
    localStorage.setItem(`restored_user_${studentUser.id}`, JSON.stringify(studentUser));
  } catch {
    // ignore storage quota restrictions
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminRole, setAdminRole] = useState<AdminRole | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [studentToken, setStudentToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const setStudentAuthenticated = useCallback((token: string, studentUser: User) => {
    setIsAdmin(false);
    setAdminRole(null);
    setAdminToken(null);
    setStudentToken(token);
    setUser(studentUser);
    syncStudentToLocalRegistry(studentUser);
  }, []);

  const updateStudentProfile = useCallback(
    async (
      updates: Partial<StudentUserMetadata> & { email?: string }
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!user) return { ok: false, error: 'অনুগ্রহ করে প্রথমে লগইন করুন।' };

      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (studentToken) {
          headers['Authorization'] = `Bearer ${studentToken}`;
        }
        const res = await fetch('/api/student/auth/profile', {
          method: 'PUT',
          headers,
          credentials: 'same-origin',
          body: JSON.stringify(updates),
        });
        const data = await res.json().catch(() => ({}));

        if (res.ok && data.user) {
          setUser(data.user);
          syncStudentToLocalRegistry(data.user);
          return { ok: true };
        }

        if (res.status !== 401) {
          return { ok: false, error: data.error || 'প্রোফাইল আপডেট করা যায়নি।' };
        }
      } catch {
        // Fallback below if network temporarily offline for local state
      }

      const nextUser: User = {
        ...user,
        email: updates.email !== undefined ? updates.email : user.email,
        user_metadata: {
          ...user.user_metadata,
          ...updates,
        },
      };
      setUser(nextUser);
      syncStudentToLocalRegistry(nextUser);
      return { ok: true };
    },
    [studentToken, user]
  );

  const setAdminAuthenticated = useCallback(
    (
      token: string,
      admin: { id?: string; email: string; name?: string; username?: string; role?: AdminRole }
    ) => {
      const resolvedRole: AdminRole = admin.role === 'QR_SCANNER' ? 'QR_SCANNER' : 'FULL_ADMIN';
      const adminUser: User = {
        id: admin.id || 'admin-01',
        email: admin.email,
        user_metadata: {
          full_name: admin.name || (resolvedRole === 'QR_SCANNER' ? 'QR Scanner Staff' : 'Admin Panel'),
          avatar_url: `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
            admin.username || 'Admin'
          )}`,
        },
      };
      localStorage.removeItem('admin_session');
      setAdminToken(token);
      setStudentToken(null);
      setUser(adminUser);
      setAdminRole(resolvedRole);
      setIsAdmin(true);
    },
    []
  );

  const signOut = async () => {
    await Promise.allSettled([
      fetch('/api/admin/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : {},
      }),
      fetch('/api/student/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: studentToken ? { Authorization: `Bearer ${studentToken}` } : {},
      }),
    ]);

    setUser(null);
    setIsAdmin(false);
    setAdminRole(null);
    setAdminToken(null);
    setStudentToken(null);
    localStorage.removeItem('restored_user');
    localStorage.removeItem('admin_session');
    window.location.href = '/';
  };

  useEffect(() => {
    let active = true;
    localStorage.removeItem('admin_session');

    const initAuth = async () => {
      // 1. Check server-verified Admin session
      try {
        const res = await fetch('/api/admin/auth/session', {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (res.ok) {
          const data = await res.json();
          if (active && data?.authenticated && data?.token && data?.admin) {
            setAdminAuthenticated(data.token, data.admin);
            setLoading(false);
            return;
          }
        }
      } catch {
        // ignore and check student session
      }

      // 2. Check server-verified Student session
      try {
        const stRes = await fetch('/api/student/auth/session', {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (stRes.ok) {
          const stData = await stRes.json();
          if (active && stData?.authenticated && stData?.user) {
            setStudentAuthenticated(stData.token || '', stData.user);
            setLoading(false);
            return;
          }
        }
      } catch {
        // ignore and inspect local fallback
      }

      if (!active) return;

      // 3. Fallback: Only restore existing verified student session from localStorage if server has no record
      const savedUser = localStorage.getItem('restored_user');
      if (savedUser) {
        try {
          const parsedUser = JSON.parse(savedUser);
          const allUsers = JSON.parse(localStorage.getItem('restored_users') || '[]');
          const latestInfo = Array.isArray(allUsers)
            ? allUsers.find((u: any) => u.id === parsedUser.id || u.email === parsedUser.email)
            : null;
          const finalUser = latestInfo || parsedUser;

          if (finalUser?.user_metadata?.isVerified) {
            setUser(finalUser);
            setIsAdmin(false);
            setAdminToken(null);
            localStorage.setItem('restored_user', JSON.stringify(finalUser));
          } else {
            localStorage.removeItem('restored_user');
          }
        } catch {
          localStorage.removeItem('restored_user');
        }
      }
      if (active) setLoading(false);
    };

    initAuth();
    return () => {
      active = false;
    };
  }, [setAdminAuthenticated, setStudentAuthenticated]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAdmin,
        adminRole,
        adminToken,
        studentToken,
        loading,
        setStudentAuthenticated,
        updateStudentProfile,
        setAdminAuthenticated,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
