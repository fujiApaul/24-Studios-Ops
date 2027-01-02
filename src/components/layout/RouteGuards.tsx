import type { ReactNode } from "react";
import { Navigate, Outlet } from "react-router-dom";
import { AuthLoadingScreen } from "@/components/layout/AuthLoadingScreen";
import { useAuth } from "@/hooks/useAuth";
import { getDefaultRouteForRole, type UserRole } from "@/lib/supabase";

export function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { session, profile, isActive, loading } = useAuth();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if (session && !isActive) {
    return <Navigate to="/pending-activation" replace />;
  }

  if (session && isActive) {
    return <Navigate to={getDefaultRouteForRole(profile?.role)} replace />;
  }

  return <>{children}</>;
}

export function PendingOnlyRoute({ children }: { children: ReactNode }) {
  const { session, profile, isActive, loading } = useAuth();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (isActive) {
    return <Navigate to={getDefaultRouteForRole(profile?.role)} replace />;
  }

  return <>{children}</>;
}

export function RequireActiveAuth() {
  const { session, isActive, loading } = useAuth();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (!isActive) {
    return <Navigate to="/pending-activation" replace />;
  }

  return <Outlet />;
}

export function RoleGuard({
  allowedRoles,
  children,
}: {
  allowedRoles: readonly UserRole[];
  children: ReactNode;
}) {
  const { profile, isActive, isAdmin, loading } = useAuth();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  const hasAccess =
    (allowedRoles.includes("admin") && isAdmin) ||
    (allowedRoles.includes("staff") && isActive && profile?.role === "staff");

  if (!hasAccess) {
    return <Navigate to={getDefaultRouteForRole(profile?.role)} replace />;
  }

  return <>{children}</>;
}

export function RoleHomeRedirect() {
  const { profile, loading } = useAuth();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  return <Navigate to={getDefaultRouteForRole(profile?.role)} replace />;
}

export function FallbackRedirect() {
  const { session, isActive, loading } = useAuth();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (!isActive) {
    return <Navigate to="/pending-activation" replace />;
  }

  return <Navigate to="/today" replace />;
}
