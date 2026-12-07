import type { AppInstance } from '../../types.js';
import { authRoutes } from './auth.js';
import { userRoutes } from './users.js';
import { clientRoutes } from './clients.js';
import { projectRoutes } from './projects.js';
import { jobRoutes } from './jobs.js';
import { activityRoutes } from './activity.js';
import { overviewRoutes } from './overview.js';
import { settingsRoutes } from './settings.js';
import { notificationRoutes } from './notifications.js';
import { metaRoutes } from './meta.js';
import { agentRoutes } from './agents.js';
import { analysisRoutes } from './analysis.js';
import { testRoutes } from './tests.js';
import { artifactRoutes } from './artifacts.js';
import { documentRoutes } from './documents.js';
import { reportRoutes } from './reports.js';
import { approvalRoutes } from './approvals.js';

export async function v1Routes(app: AppInstance): Promise<void> {
  await app.register(authRoutes);
  await app.register(userRoutes);
  await app.register(clientRoutes);
  await app.register(projectRoutes);
  await app.register(jobRoutes);
  await app.register(activityRoutes);
  await app.register(overviewRoutes);
  await app.register(settingsRoutes);
  await app.register(notificationRoutes);
  await app.register(metaRoutes);
  await app.register(agentRoutes);
  await app.register(analysisRoutes);
  await app.register(testRoutes);
  await app.register(artifactRoutes);
  await app.register(documentRoutes);
  await app.register(reportRoutes);
  await app.register(approvalRoutes);
}
