import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import * as authApi from "../api/auth";
import type { Me } from "../api/auth";
import { subscribeAccountNotice, type AccountRestrictionNotice } from "../api/client";
import { startAppSession } from "../api/events";
import * as session from "./session";

type Status = "loading" | "signedOut" | "signedIn";

type AuthContextValue = {
  user: Me | null;
  status: Status;
  accountNotice: AccountRestrictionNotice | null;
  clearAccountNotice: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [accountNotice, setAccountNotice] = useState<AccountRestrictionNotice | null>(null);

  const clearAccountNotice = useCallback(() => setAccountNotice(null), []);

  // The API reports restricted/limited accounts with a `code` on the 403 body.
  // Restricted accounts lose access at once; limited accounts stay signed in
  // and see a banner instead.
  useEffect(() => {
    return subscribeAccountNotice((notice) => {
      setAccountNotice(notice);
      if (notice.code === "account_restricted") {
        void session.clearTokens();
        setUser(null);
        setStatus("signedOut");
      }
    });
  }, []);

  const loadProfile = useCallback(async () => {
    const profile = await authApi.me();
    setUser(profile);
    setStatus("signedIn");
    startAppSession();
  }, []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const token = await session.getAccessToken();
        if (!token) {
          if (!cancelled) setStatus("signedOut");
          return;
        }

        try {
          const profile = await authApi.me();
          if (cancelled) return;
          setUser(profile);
          setStatus("signedIn");
          startAppSession();
        } catch {
          await session.clearTokens();
          if (!cancelled) setStatus("signedOut");
        }
      } catch {
        // Never leave the app on the splash screen if the session read fails.
        if (!cancelled) setStatus("signedOut");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      await authApi.login(email, password);
      clearAccountNotice();
      await loadProfile();
    },
    [loadProfile, clearAccountNotice],
  );

  const signOut = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Local state is still cleared below.
    } finally {
      setUser(null);
      setStatus("signedOut");
      setAccountNotice(null);
    }
  }, []);

  const reload = useCallback(async () => {
    try {
      await loadProfile();
    } catch {
      setUser(null);
      setStatus("signedOut");
    }
  }, [loadProfile]);

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, accountNotice, clearAccountNotice, signIn, signOut, reload }),
    [user, status, accountNotice, clearAccountNotice, signIn, signOut, reload],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
