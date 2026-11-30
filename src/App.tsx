import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { OverviewPage } from "@/features/overview/OverviewPage";
import { DataSourcesPage } from "@/features/data-sources/DataSourcesPage";
import { AnalysisStudioPage } from "@/features/analysis/AnalysisStudioPage";
import { DashboardsPage } from "@/features/dashboards/DashboardsPage";
import { SettingsPage } from "@/features/settings/SettingsPage";

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<OverviewPage />} />
        <Route path="/data" element={<DataSourcesPage />} />
        <Route path="/analysis" element={<AnalysisStudioPage />} />
        <Route path="/dashboards" element={<DashboardsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
