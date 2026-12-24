import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import { isAdminRole, supabase, type Profile } from "@/lib/supabase";

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  isAdmin: boolean;
  isActive: boolean;
  signIn: (
    email: string,
    password: string
  ) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<Profile | null>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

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

  const requestIdRef = useRef(0);
  const activeUserIdRef = useRef<string | null>(null);
  const hasProfileRef = useRef(false);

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

      if (event === "SIGNED_OUT" || !nextSession?.user) {
        requestIdRef.current += 1;
        activeUserIdRef.current = null;
        hasProfileRef.current = false;
        setSession(null);
        setProfile(null);
        setLoading(false);
        return;
      }

      const nextUserId = nextSession.user.id;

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
        activeUserIdRef.current = signedInSession.user.id;
        setSession(signedInSession);
        setLoading(true);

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
      signIn,
      signOut,
      refreshProfile,
    };
  }, [session, profile, loading, signIn, signOut, refreshProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
