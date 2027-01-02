import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { AuthLoadingScreen } from "@/components/layout/AuthLoadingScreen";
import { useAuth } from "@/hooks/useAuth";
import { getDefaultRouteForRole, type UserRole } from "@/lib/supabase";

export function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { session, profile, isActive, isPasswordRecovery, recoveryError, loading } =
    useAuth();
  const { pathname } = useLocation();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if ((isPasswordRecovery || recoveryError) && pathname !== "/reset-password") {
    return <Navigate to="/reset-password" replace />;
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
  const { session, profile, isActive, isPasswordRecovery, recoveryError, loading } =
    useAuth();
  const { pathname } = useLocation();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if ((isPasswordRecovery || recoveryError) && pathname !== "/reset-password") {
    return <Navigate to="/reset-password" replace />;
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
  const { session, isActive, isPasswordRecovery, recoveryError, loading } =
    useAuth();
  const { pathname } = useLocation();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if ((isPasswordRecovery || recoveryError) && pathname !== "/reset-password") {
    return <Navigate to="/reset-password" replace />;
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
  const { profile, isActive, isAdmin, isPasswordRecovery, recoveryError, loading } =
    useAuth();
  const { pathname } = useLocation();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if ((isPasswordRecovery || recoveryError) && pathname !== "/reset-password") {
    return <Navigate to="/reset-password" replace />;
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
  const { profile, isPasswordRecovery, recoveryError, loading } = useAuth();
  const { pathname } = useLocation();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if ((isPasswordRecovery || recoveryError) && pathname !== "/reset-password") {
    return <Navigate to="/reset-password" replace />;
  }

  return <Navigate to={getDefaultRouteForRole(profile?.role)} replace />;
}

export function FallbackRedirect() {
  const { session, isActive, isPasswordRecovery, recoveryError, loading } =
    useAuth();
  const { pathname } = useLocation();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if ((isPasswordRecovery || recoveryError) && pathname !== "/reset-password") {
    return <Navigate to="/reset-password" replace />;
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (!isActive) {
    return <Navigate to="/pending-activation" replace />;
  }

  return <Navigate to="/today" replace />;
}
