import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { ModulePlaceholderPage } from "@/components/layout/ModulePlaceholderPage";
import {
  PendingOnlyRoute,
  PublicOnlyRoute,
  RequireActiveAuth,
  RoleGuard,
  RoleHomeRedirect,
} from "@/components/layout/RouteGuards";
import { Toaster } from "@/components/ui/sonner";
import { APP_ROUTES } from "@/config/navigation";
import { AttendancePage } from "@/features/attendance/AttendancePage";
import { ShiftsPage } from "@/features/attendance/ShiftsPage";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { LoginPage } from "@/features/auth/LoginPage";
import { PendingActivationPage } from "@/features/auth/PendingActivationPage";
import { CatalogAdminPage } from "@/features/pos/CatalogAdminPage";
import { PosPage } from "@/features/pos/PosPage";
import { PromosAdminPage } from "@/features/pos/PromosAdminPage";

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
                  route.path === "/pos" ? (
                    <PosPage />
                  ) : route.path === "/catalog" ? (
                    <CatalogAdminPage />
                  ) : route.path === "/promotions" ? (
                    <PromosAdminPage />
                  ) : route.path === "/attendance" ? (
                    <AttendancePage />
                  ) : route.path === "/shifts" ? (
                    <ShiftsPage />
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
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>

        <Toaster position="top-right" />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
