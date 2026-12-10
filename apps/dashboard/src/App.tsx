import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { InlineSpinner } from './components/ui/states';
import { useSession } from './hooks/useAuth';
import { ActivityPage } from './pages/ActivityPage';
import { AgentsPage } from './pages/Agents';
import { AnalyzerPage } from './pages/Analyzer';
import { JobsPage } from './pages/Jobs';
import { QaPage } from './pages/Qa';
import { DocumentationPage } from './pages/Documentation';
import { ReportsPage } from './pages/Reports';
import { ApprovalsPage } from './pages/Approvals';
import { SynchronizationPage } from './pages/Synchronization';
import { ClientPortalsPage } from './pages/ClientPortals';
import { AiAssistantPage } from './pages/AiAssistant';
import { DemoStudioPage } from './pages/DemoStudio';
import { TourEditorPage } from './pages/TourEditor';
import { ReplayPage } from './pages/Replay';
import { ToursPage } from './pages/Tours';
import { ClientDetailPage } from './pages/ClientDetail';
import { ClientsPage } from './pages/Clients';
import { LoginPage } from './pages/Login';
import { NotFoundPage } from './pages/NotFound';
import { OverviewPage } from './pages/Overview';
import { WorkflowsPage } from './pages/Workflows';
import { ProjectDetailPage } from './pages/ProjectDetail';
import { ProjectsPage } from './pages/Projects';
import { SettingsPage } from './pages/Settings';
import { GuidePage } from './pages/Guide';

function RequireAuth({ children }: { children: JSX.Element }): JSX.Element {
  const { data: session, isLoading } = useSession();
  if (isLoading) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <InlineSpinner className="h-6 w-6" />
      </div>
    );
  }
  if (!session) return <Navigate to="/login" replace />;
  return children;
}

export function App(): JSX.Element {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route path="/" element={<OverviewPage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/projects/:id" element={<ProjectDetailPage />} />
        <Route path="/clients" element={<ClientsPage />} />
        <Route path="/clients/:id" element={<ClientDetailPage />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/guide" element={<GuidePage />} />
        <Route path="/analyzer" element={<AnalyzerPage />} />
        <Route path="/jobs" element={<JobsPage />} />
        <Route path="/qa" element={<QaPage />} />
        <Route path="/demo-studio" element={<DemoStudioPage />} />
        <Route path="/tours" element={<ToursPage />} />
        <Route path="/tours/:tourId" element={<TourEditorPage />} />
        <Route path="/replay/:artifactId" element={<ReplayPage />} />
        <Route path="/agents" element={<AgentsPage />} />
        <Route path="/documentation" element={<DocumentationPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/ai" element={<AiAssistantPage />} />
        <Route path="/approvals" element={<ApprovalsPage />} />
        <Route path="/synchronization" element={<SynchronizationPage />} />
        <Route path="/portals" element={<ClientPortalsPage />} />
        <Route path="/workflows" element={<WorkflowsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
