import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Session } from "@supabase/supabase-js";
import {
  AuthContext,
  type AuthContextValue,
  type AuthRecoveryError,
} from "@/features/auth/authContext";
import { isAdminRole, supabase, type Profile } from "@/lib/supabase";

const RECOVERY_STORAGE_KEY = "ops_password_recovery";

interface InitialRecoverySignals {
  isRecovery: boolean;
  error: AuthRecoveryError | null;
}

function persistRecoveryFlag(): void {
  try {
    window.sessionStorage.setItem(RECOVERY_STORAGE_KEY, "1");
  } catch {
    // Ignore storage access errors (e.g., restricted browser contexts)
  }
}

function removeRecoveryFlag(): void {
  try {
    window.sessionStorage.removeItem(RECOVERY_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

function readStoredRecoveryFlag(): boolean {
  try {
    return window.sessionStorage.getItem(RECOVERY_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function readInitialRecoverySignals(): InitialRecoverySignals {
  if (typeof window === "undefined") {
    return { isRecovery: false, error: null };
  }

  const rawHash = window.location.hash.startsWith("#")
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(rawHash);
  const searchParams = new URLSearchParams(window.location.search);

  const linkType = (
    hashParams.get("type") ??
    searchParams.get("type") ??
    ""
  ).toLowerCase();

  const errorCode =
    hashParams.get("error_code") ?? searchParams.get("error_code");
  const errorTag = hashParams.get("error") ?? searchParams.get("error");
  const rawDescription =
    hashParams.get("error_description") ?? searchParams.get("error_description");
  const description = rawDescription
    ? rawDescription.replace(/\+/g, " ").trim()
    : null;

  const hasError = Boolean(errorCode || errorTag || description);
  const urlIndicatesRecovery = linkType === "recovery" || linkType === "invite";

  if (hasError) {
    removeRecoveryFlag();
    return {
      isRecovery: false,
      error: {
        code: errorCode ?? errorTag ?? null,
        description,
      },
    };
  }

  if (urlIndicatesRecovery) {
    persistRecoveryFlag();
    return {
      isRecovery: true,
      error: null,
    };
  }

  return {
    isRecovery: readStoredRecoveryFlag(),
    error: null,
  };
}

// Capture synchronously at module load before Supabase strips URL hash tokens
const INITIAL_RECOVERY_SIGNALS = readInitialRecoverySignals();

async function fetchProfileById(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    console.error("Failed to load user profile:", error.message);
    return null;
  }

  return data;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(
    () => INITIAL_RECOVERY_SIGNALS.isRecovery
  );
  const [recoveryError, setRecoveryError] = useState<AuthRecoveryError | null>(
    () => INITIAL_RECOVERY_SIGNALS.error
  );

  const requestIdRef = useRef(0);
  const activeUserIdRef = useRef<string | null>(null);
  const hasProfileRef = useRef(false);

  const clearPasswordRecovery = useCallback((): void => {
    removeRecoveryFlag();
    setIsPasswordRecovery(false);
  }, []);

  const clearRecoveryError = useCallback((): void => {
    setRecoveryError(null);
  }, []);

  useEffect(() => {
    activeUserIdRef.current = session?.user.id ?? null;
  }, [session]);

  useEffect(() => {
    hasProfileRef.current = profile !== null;
  }, [profile]);

  useEffect(() => {
    let isMounted = true;

    const loadInitialSession = async () => {
      const requestId = ++requestIdRef.current;

      try {
        const { data, error } = await supabase.auth.getSession();

        if (error) {
          console.error("Failed to read auth session:", error.message);
        }

        const initialSession = data.session ?? null;

        if (!isMounted || requestId !== requestIdRef.current) return;

        if (!initialSession?.user) {
          activeUserIdRef.current = null;
          hasProfileRef.current = false;
          setSession(null);
          setProfile(null);
          setLoading(false);
          return;
        }

        activeUserIdRef.current = initialSession.user.id;
        setSession(initialSession);

        const loadedProfile = await fetchProfileById(initialSession.user.id);

        if (!isMounted || requestId !== requestIdRef.current) return;

        hasProfileRef.current = loadedProfile !== null;
        setProfile(loadedProfile);
        setLoading(false);
      } catch (err) {
        console.error("Unexpected auth initialization error:", err);
        if (!isMounted || requestId !== requestIdRef.current) return;
        setSession(null);
        setProfile(null);
        setLoading(false);
      }
    };

    void loadInitialSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!isMounted) return;

      if (event === "SIGNED_OUT") {
        removeRecoveryFlag();
        setIsPasswordRecovery(false);
        requestIdRef.current += 1;
        activeUserIdRef.current = null;
        hasProfileRef.current = false;
        setSession(null);
        setProfile(null);
        setLoading(false);
        return;
      }

      if (!nextSession?.user) {
        requestIdRef.current += 1;
        activeUserIdRef.current = null;
        hasProfileRef.current = false;
        setSession(null);
        setProfile(null);
        setLoading(false);
        return;
      }

      const nextUserId = nextSession.user.id;

      if (event === "PASSWORD_RECOVERY") {
        persistRecoveryFlag();
        setIsPasswordRecovery(true);
        setRecoveryError(null);
        activeUserIdRef.current = nextUserId;
        setSession(nextSession);

        const requestId = ++requestIdRef.current;
        queueMicrotask(() => {
          void fetchProfileById(nextUserId).then((loadedProfile) => {
            if (!isMounted || requestId !== requestIdRef.current) return;
            hasProfileRef.current = loadedProfile !== null;
            setProfile(loadedProfile);
            setLoading(false);
          });
        });
        return;
      }

      if (event === "TOKEN_REFRESHED") {
        activeUserIdRef.current = nextUserId;
        setSession(nextSession);

        if (!hasProfileRef.current) {
          const requestId = ++requestIdRef.current;
          queueMicrotask(() => {
            void fetchProfileById(nextUserId).then((loadedProfile) => {
              if (!isMounted || requestId !== requestIdRef.current) return;
              hasProfileRef.current = loadedProfile !== null;
              setProfile(loadedProfile);
            });
          });
        }
        return;
      }

      if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        const userChanged = activeUserIdRef.current !== nextUserId;
        const shouldLoadProfile =
          userChanged || !hasProfileRef.current || event === "USER_UPDATED";

        activeUserIdRef.current = nextUserId;
        setSession(nextSession);

        if (shouldLoadProfile) {
          if (userChanged || !hasProfileRef.current) {
            setLoading(true);
          }

          const requestId = ++requestIdRef.current;
          queueMicrotask(() => {
            void fetchProfileById(nextUserId).then((loadedProfile) => {
              if (!isMounted || requestId !== requestIdRef.current) return;
              hasProfileRef.current = loadedProfile !== null;
              setProfile(loadedProfile);
              setLoading(false);
            });
          });
        }
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(
    async (email: string, password: string): Promise<{ error: string | null }> => {
      const requestId = ++requestIdRef.current;
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        return { error: error.message };
      }

      const signedInSession = data.session;
      if (signedInSession?.user) {
        const userChanged = activeUserIdRef.current !== signedInSession.user.id;
        removeRecoveryFlag();
        setIsPasswordRecovery(false);
        setRecoveryError(null);
        activeUserIdRef.current = signedInSession.user.id;
        setSession(signedInSession);
        if (userChanged || !hasProfileRef.current) {
          setLoading(true);
        }

        const loadedProfile = await fetchProfileById(signedInSession.user.id);

        if (requestId === requestIdRef.current) {
          hasProfileRef.current = loadedProfile !== null;
          setProfile(loadedProfile);
          setLoading(false);
        }
      }

      return { error: null };
    },
    []
  );

  const signOut = useCallback(async (): Promise<void> => {
    requestIdRef.current += 1;
    const { error } = await supabase.auth.signOut();
    if (error) {
      console.error("Failed to sign out:", error.message);
      throw error;
    }
    removeRecoveryFlag();
    setIsPasswordRecovery(false);
    setRecoveryError(null);
    activeUserIdRef.current = null;
    hasProfileRef.current = false;
    setSession(null);
    setProfile(null);
    setLoading(false);
  }, []);

  const refreshProfile = useCallback(async (): Promise<Profile | null> => {
    let userId = session?.user.id ?? null;

    if (!userId) {
      const { data } = await supabase.auth.getSession();
      userId = data.session?.user.id ?? null;
      if (data.session) {
        activeUserIdRef.current = data.session.user.id;
        setSession(data.session);
      }
    }

    if (!userId) {
      activeUserIdRef.current = null;
      hasProfileRef.current = false;
      setProfile(null);
      return null;
    }

    const requestId = ++requestIdRef.current;
    const loadedProfile = await fetchProfileById(userId);

    if (requestId === requestIdRef.current) {
      hasProfileRef.current = loadedProfile !== null;
      setProfile(loadedProfile);
    }

    return loadedProfile;
  }, [session]);

  const value = useMemo<AuthContextValue>(() => {
    const isActive = Boolean(profile?.is_active);
    const isAdmin = Boolean(profile?.is_active && isAdminRole(profile.role));

    return {
      session,
      user: session?.user ?? null,
      profile,
      loading,
      isAdmin,
      isActive,
      isPasswordRecovery,
      recoveryError,
      clearPasswordRecovery,
      clearRecoveryError,
      signIn,
      signOut,
      refreshProfile,
    };
  }, [
    session,
    profile,
    loading,
    isPasswordRecovery,
    recoveryError,
    clearPasswordRecovery,
    clearRecoveryError,
    signIn,
    signOut,
    refreshProfile,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
