import { createContext } from "react";
import type { Session, User } from "@supabase/supabase-js";
import type { Profile } from "@/lib/supabase";

export interface AuthRecoveryError {
  code: string | null;
  description: string | null;
}

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  isAdmin: boolean;
  isActive: boolean;
  isPasswordRecovery: boolean;
  recoveryError: AuthRecoveryError | null;
  clearPasswordRecovery: () => void;
  clearRecoveryError: () => void;
  signIn: (
    email: string,
    password: string
  ) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<Profile | null>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
