import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { ModulePlaceholderPage } from "@/components/layout/ModulePlaceholderPage";
import {
  FallbackRedirect,
  PendingOnlyRoute,
  PublicOnlyRoute,
  RequireActiveAuth,
  RoleGuard,
  RoleHomeRedirect,
} from "@/components/layout/RouteGuards";
import { RouteLoadingFallback } from "@/components/layout/RouteLoadingFallback";
import { Toaster } from "@/components/ui/sonner";
import { APP_ROUTES } from "@/config/navigation";
import { AttendancePage } from "@/features/attendance/AttendancePage";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { LoginPage } from "@/features/auth/LoginPage";
import { PendingActivationPage } from "@/features/auth/PendingActivationPage";
import { ResetPasswordPage } from "@/features/auth/ResetPasswordPage";
import { KanbanBoardPage } from "@/features/kanban/KanbanBoardPage";
import { PosPage } from "@/features/pos/PosPage";
import { StaffTodayPage } from "@/features/today/StaffTodayPage";

const DashboardPage = lazy(() =>
  import("@/features/dashboard/DashboardPage").then((m) => ({
    default: m.DashboardPage,
  }))
);
const ShiftsPage = lazy(() =>
  import("@/features/attendance/ShiftsPage").then((m) => ({
    default: m.ShiftsPage,
  }))
);
const PayrollPreviewPage = lazy(() =>
  import("@/features/payroll/PayrollPreviewPage").then((m) => ({
    default: m.PayrollPreviewPage,
  }))
);
const MyPayslipsPage = lazy(() =>
  import("@/features/payroll/MyPayslipsPage").then((m) => ({
    default: m.MyPayslipsPage,
  }))
);
const StaffPage = lazy(() =>
  import("@/features/staff/StaffPage").then((m) => ({
    default: m.StaffPage,
  }))
);
const SettingsPage = lazy(() =>
  import("@/features/settings/SettingsPage").then((m) => ({
    default: m.SettingsPage,
  }))
);
const CatalogAdminPage = lazy(() =>
  import("@/features/pos/CatalogAdminPage").then((m) => ({
    default: m.CatalogAdminPage,
  }))
);
const PromosAdminPage = lazy(() =>
  import("@/features/pos/PromosAdminPage").then((m) => ({
    default: m.PromosAdminPage,
  }))
);
const CompletedTasksLogPage = lazy(() =>
  import("@/features/kanban/CompletedTasksLogPage").then((m) => ({
    default: m.CompletedTasksLogPage,
  }))
);
const ProfilePage = lazy(() =>
  import("@/features/profile/ProfilePage").then((m) => ({
    default: m.ProfilePage,
  }))
);

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route
            path="/login"
            element={
              <PublicOnlyRoute>
                <LoginPage />
              </PublicOnlyRoute>
            }
          />

          <Route path="/reset-password" element={<ResetPasswordPage />} />

          <Route
            path="/pending-activation"
            element={
              <PendingOnlyRoute>
                <PendingActivationPage />
              </PendingOnlyRoute>
            }
          />

          <Route element={<RequireActiveAuth />}>
            <Route element={<AppShell />}>
              <Route index element={<RoleHomeRedirect />} />

              {APP_ROUTES.map((route) => {
                const pageElement =
                  route.path === "/dashboard" ? (
                    <Suspense fallback={<RouteLoadingFallback />}>
                      <DashboardPage />
                    </Suspense>
                  ) : route.path === "/pos" ? (
                    <PosPage />
                  ) : route.path === "/catalog" ? (
                    <Suspense fallback={<RouteLoadingFallback />}>
                      <CatalogAdminPage />
                    </Suspense>
                  ) : route.path === "/promotions" ? (
                    <Suspense fallback={<RouteLoadingFallback />}>
                      <PromosAdminPage />
                    </Suspense>
                  ) : route.path === "/attendance" ? (
                    <AttendancePage />
                  ) : route.path === "/shifts" ? (
                    <Suspense fallback={<RouteLoadingFallback />}>
                      <ShiftsPage />
                    </Suspense>
                  ) : route.path === "/payroll" ? (
                    <Suspense fallback={<RouteLoadingFallback />}>
                      <PayrollPreviewPage />
                    </Suspense>
                  ) : route.path === "/payslips" ? (
                    <Suspense fallback={<RouteLoadingFallback />}>
                      <MyPayslipsPage />
                    </Suspense>
                  ) : route.path === "/kanban" ? (
                    <KanbanBoardPage />
                  ) : route.path === "/admin/staff" ? (
                    <Suspense fallback={<RouteLoadingFallback />}>
                      <StaffPage />
                    </Suspense>
                  ) : route.path === "/admin/settings" ? (
                    <Suspense fallback={<RouteLoadingFallback />}>
                      <SettingsPage />
                    </Suspense>
                  ) : route.path === "/today" ? (
                    <StaffTodayPage />
                  ) : (
                    <ModulePlaceholderPage route={route} />
                  );

                return (
                  <Route
                    key={route.path}
                    path={route.path}
                    element={
                      <RoleGuard allowedRoles={route.allowedRoles}>
                        {pageElement}
                      </RoleGuard>
                    }
                  />
                );
              })}

              <Route
                path="/staff"
                element={<Navigate to="/admin/staff" replace />}
              />

              <Route
                path="/settings"
                element={<Navigate to="/admin/settings" replace />}
              />

              <Route
                path="/kanban/completed"
                element={
                  <RoleGuard allowedRoles={["admin", "staff"]}>
                    <Suspense fallback={<RouteLoadingFallback />}>
                      <CompletedTasksLogPage />
                    </Suspense>
                  </RoleGuard>
                }
              />

              <Route
                path="/profile"
                element={
                  <RoleGuard allowedRoles={["admin", "staff"]}>
                    <Suspense fallback={<RouteLoadingFallback />}>
                      <ProfilePage />
                    </Suspense>
                  </RoleGuard>
                }
              />
            </Route>
          </Route>

          <Route path="*" element={<FallbackRedirect />} />
        </Routes>

        <Toaster position="top-right" />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
