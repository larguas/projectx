import { lazy } from 'react'
import { createBrowserRouter, type RouteObject } from 'react-router'

import { DesignDemoPage } from '@/features/design-demo/DesignDemoPage'
import { DevStatusPage } from '@/features/dev-status/DevStatusPage'
import { RedirectIfAuth } from '@/features/authentication/RedirectIfAuth'
import { RequireAuth } from '@/features/authentication/RequireAuth'
import { RequireCoach } from '@/features/coaches/RequireCoach'
import { AppLayout } from '@/layouts/AppLayout'
import { AuthLayout } from '@/layouts/AuthLayout'
import { MarketingLayout } from '@/layouts/MarketingLayout'
import { HomePage } from '@/pages/HomePage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { ConfidentialitePage } from '@/pages/marketing/ConfidentialitePage'
import { CguPage } from '@/pages/marketing/CguPage'
import { MentionsLegalesPage } from '@/pages/marketing/MentionsLegalesPage'

/**
 * Chargement différé par route (F05) : les pages sont des exports nommés,
 * l'adaptation `.then` fournit l'export par défaut attendu par `lazy`.
 */
const LoginPage = lazy(() =>
  import('@/pages/auth/LoginPage').then((m) => ({ default: m.LoginPage })),
)
const RegisterPage = lazy(() =>
  import('@/pages/auth/RegisterPage').then((m) => ({ default: m.RegisterPage })),
)
const ForgotPasswordPage = lazy(() =>
  import('@/pages/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })),
)
const ResetPasswordPage = lazy(() =>
  import('@/pages/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
)
const VerifyEmailPage = lazy(() =>
  import('@/pages/auth/VerifyEmailPage').then((m) => ({ default: m.VerifyEmailPage })),
)
const DashboardPage = lazy(() =>
  import('@/pages/app/DashboardPage').then((m) => ({ default: m.DashboardPage })),
)
const SettingsLayoutPage = lazy(() =>
  import('@/features/account-settings/SettingsLayout').then((m) => ({ default: m.SettingsLayout })),
)
const ProfilePage = lazy(() =>
  import('@/pages/app/settings/ProfilePage').then((m) => ({ default: m.ProfilePage })),
)
const SecurityPage = lazy(() =>
  import('@/pages/app/settings/SecurityPage').then((m) => ({ default: m.SecurityPage })),
)
const PreferencesPage = lazy(() =>
  import('@/pages/app/settings/PreferencesPage').then((m) => ({ default: m.PreferencesPage })),
)
const ClientsPage = lazy(() =>
  import('@/pages/app/settings/ClientsPage').then((m) => ({ default: m.ClientsPage })),
)
const BillingPage = lazy(() =>
  import('@/pages/app/settings/BillingPage').then((m) => ({ default: m.BillingPage })),
)
const PricingPage = lazy(() =>
  import('@/pages/marketing/PricingPage').then((m) => ({ default: m.PricingPage })),
)
const BillingSuccessPage = lazy(() =>
  import('@/pages/marketing/BillingReturnPage').then((m) => ({ default: m.BillingSuccessPage })),
)
const BillingCancelPage = lazy(() =>
  import('@/pages/marketing/BillingReturnPage').then((m) => ({ default: m.BillingCancelPage })),
)
const AthletesLayoutPage = lazy(() =>
  import('@/features/athletes/AthletesLayout').then((m) => ({ default: m.AthletesLayout })),
)
const AthleteProfilePage = lazy(() =>
  import('@/pages/app/athletes/AthleteProfilePage').then((m) => ({
    default: m.AthleteProfilePage,
  })),
)
const CoachProfilePage = lazy(() =>
  import('@/pages/app/athletes/CoachProfilePage').then((m) => ({
    default: m.CoachProfilePage,
  })),
)
const SharingPage = lazy(() =>
  import('@/pages/app/athletes/SharingPage').then((m) => ({ default: m.SharingPage })),
)
const InvitationsPage = lazy(() =>
  import('@/pages/app/athletes/InvitationsPage').then((m) => ({ default: m.InvitationsPage })),
)
const MyAthletesPage = lazy(() =>
  import('@/pages/app/athletes/MyAthletesPage').then((m) => ({ default: m.MyAthletesPage })),
)
const TeamsPage = lazy(() =>
  import('@/pages/app/athletes/TeamsPage').then((m) => ({ default: m.TeamsPage })),
)
// Espace coach (F16) : coque + sections en différé, derrière la garde de rôle.
const CoachLayoutPage = lazy(() =>
  import('@/features/coach-space/CoachLayout').then((m) => ({ default: m.CoachLayout })),
)
const CoachDashboardPage = lazy(() =>
  import('@/pages/app/coach/CoachDashboardPage').then((m) => ({ default: m.CoachDashboardPage })),
)
const CoachAthleteDetailPage = lazy(() =>
  import('@/pages/app/coach/CoachAthleteDetailPage').then((m) => ({
    default: m.CoachAthleteDetailPage,
  })),
)
const CoachComparisonPage = lazy(() =>
  import('@/pages/app/coach/CoachComparisonPage').then((m) => ({ default: m.CoachComparisonPage })),
)
const CoachTeamsPage = lazy(() =>
  import('@/pages/app/coach/CoachTeamsPage').then((m) => ({ default: m.CoachTeamsPage })),
)
const PcModuleGuidePage = lazy(() =>
  import('@/pages/app/coach/PcModuleGuidePage').then((m) => ({ default: m.PcModuleGuidePage })),
)
const ReportsPage = lazy(() =>
  import('@/pages/app/ReportsPage').then((m) => ({ default: m.ReportsPage })),
)
const ReportDetailPage = lazy(() =>
  import('@/pages/app/ReportDetailPage').then((m) => ({ default: m.ReportDetailPage })),
)
const ImportsPage = lazy(() =>
  import('@/pages/app/ImportsPage').then((m) => ({ default: m.ImportsPage })),
)
const ActivationPage = lazy(() =>
  import('@/pages/activate/ActivationPage').then((m) => ({ default: m.ActivationPage })),
)
const DevicesPage = lazy(() =>
  import('@/pages/app/DevicesPage').then((m) => ({ default: m.DevicesPage })),
)
const ExercisesPage = lazy(() =>
  import('@/pages/app/ExercisesPage').then((m) => ({ default: m.ExercisesPage })),
)
const WorkoutsPage = lazy(() =>
  import('@/pages/app/WorkoutsPage').then((m) => ({ default: m.WorkoutsPage })),
)
const SetupsPage = lazy(() =>
  import('@/pages/app/SetupsPage').then((m) => ({ default: m.SetupsPage })),
)
const SessionsPage = lazy(() =>
  import('@/pages/app/SessionsPage').then((m) => ({ default: m.SessionsPage })),
)
const SessionsDetailPage = lazy(() =>
  import('@/pages/app/SessionsDetailPage').then((m) => ({ default: m.SessionsDetailPage })),
)
const ComparisonsPage = lazy(() =>
  import('@/pages/app/ComparisonsPage').then((m) => ({ default: m.ComparisonsPage })),
)
const NotificationsPage = lazy(() =>
  import('@/pages/app/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
)
const PrivacyLayoutPage = lazy(() =>
  import('@/features/privacy/PrivacyLayout').then((m) => ({ default: m.PrivacyLayout })),
)
const PrivacySharingPage = lazy(() =>
  import('@/pages/app/privacy/SharingSummaryPage').then((m) => ({ default: m.SharingSummaryPage })),
)
const PrivacyHistoryPage = lazy(() =>
  import('@/pages/app/privacy/AccessHistoryPage').then((m) => ({ default: m.AccessHistoryPage })),
)
const PrivacyExportPage = lazy(() =>
  import('@/pages/app/privacy/ExportPage').then((m) => ({ default: m.ExportPage })),
)
const PrivacyDeletePage = lazy(() =>
  import('@/pages/app/privacy/DeleteAccountPage').then((m) => ({ default: m.DeleteAccountPage })),
)
const PrivacyConsentsPage = lazy(() =>
  import('@/pages/app/privacy/ConsentsPage').then((m) => ({ default: m.ConsentsPage })),
)

/** Routes publiques du site vitrine (F04) : en-tête et pied de page partagés. */
const marketingRoutes: RouteObject[] = [
  { path: '/', element: <HomePage /> },
  { path: '/pricing', element: <PricingPage /> },
  { path: '/billing/success', element: <BillingSuccessPage /> },
  { path: '/billing/cancel', element: <BillingCancelPage /> },
  { path: '/legal/mentions', element: <MentionsLegalesPage /> },
  { path: '/legal/confidentialite', element: <ConfidentialitePage /> },
  { path: '/legal/cgu', element: <CguPage /> },
]

/**
 * Pages d'authentification (F05) : cartes centrées sous `AuthLayout`.
 * Les routes pilotées par un jeton de lien (`reset`, `verify`) restent
 * accessibles même avec une session active : le lien doit toujours fonctionner.
 */
const authRoutes: RouteObject[] = [
  {
    path: '/login',
    element: (
      <RedirectIfAuth>
        <LoginPage />
      </RedirectIfAuth>
    ),
  },
  {
    path: '/register',
    element: (
      <RedirectIfAuth>
        <RegisterPage />
      </RedirectIfAuth>
    ),
  },
  {
    path: '/forgot-password',
    element: (
      <RedirectIfAuth>
        <ForgotPasswordPage />
      </RedirectIfAuth>
    ),
  },
  // Alias de la spec, montés sur les mêmes pages que les liens réels.
  { path: '/reset-password', element: <ResetPasswordPage /> },
  { path: '/verify-email', element: <VerifyEmailPage /> },
  // Liens envoyés par le backend (services.py).
  { path: '/auth/password/reset', element: <ResetPasswordPage /> },
  { path: '/auth/email/verify', element: <VerifyEmailPage /> },
  // Approbation du module PC (F06) : publique mais session requise ; sans
  // session, retour à la connexion en conservant `?code=…` (safeNext).
  {
    path: '/activate',
    element: (
      <RequireAuth>
        <ActivationPage />
      </RequireAuth>
    ),
  },
]

/** Application (F05) : session requise, coque partagée, pages en différé. */
const appRoutes: RouteObject[] = [
  {
    path: '/app',
    element: (
      <RequireAuth>
        <AppLayout />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <DashboardPage /> },
      // Sportifs (F07) : coque partagée + sections en différé.
      {
        path: 'athletes',
        element: <AthletesLayoutPage />,
        children: [
          { index: true, element: <AthleteProfilePage /> },
          { path: 'profile', element: <AthleteProfilePage /> },
          { path: 'coach', element: <CoachProfilePage /> },
          { path: 'sharing', element: <SharingPage /> },
          { path: 'invitations', element: <InvitationsPage /> },
          { path: 'my-athletes', element: <MyAthletesPage /> },
          { path: 'teams', element: <TeamsPage /> },
        ],
      },
      // Capteurs, exercices et entraînements (F08).
      { path: 'devices', element: <DevicesPage /> },
      { path: 'exercises', element: <ExercisesPage /> },
      { path: 'workouts', element: <WorkoutsPage /> },
      // Placements de capteurs et calibrations (F09).
      { path: 'setups', element: <SetupsPage /> },
      // Séances : liste filtrable + détail à onglets (F10).
      { path: 'sessions', element: <SessionsPage /> },
      { path: 'sessions/:id', element: <SessionsDetailPage /> },
      // Comparaison, progression et équilibre G/D (F14).
      { path: 'comparisons', element: <ComparisonsPage /> },
      // Espace coach (F16) : garde de rôle + coque partagée + sections en différé.
      {
        path: 'coach',
        element: (
          <RequireCoach>
            <CoachLayoutPage />
          </RequireCoach>
        ),
        children: [
          { index: true, element: <CoachDashboardPage /> },
          { path: 'athletes/:athleteId', element: <CoachAthleteDetailPage /> },
          { path: 'compare', element: <CoachComparisonPage /> },
          { path: 'teams', element: <CoachTeamsPage /> },
          { path: 'module', element: <PcModuleGuidePage /> },
        ],
      },
      // Rapports (F17) : liste des rapports de l'athlète actif + détail (suivi et téléchargement).
      { path: 'reports', element: <ReportsPage /> },
      { path: 'reports/:reportId', element: <ReportDetailPage /> },
      // Centre de notifications (F18).
      { path: 'notifications', element: <NotificationsPage /> },
      // Import CSV sans capteur (F17).
      { path: 'imports', element: <ImportsPage /> },
      // Paramètres du compte (F06) : coque partagée + sections en différé.
      {
        path: 'settings',
        element: <SettingsLayoutPage />,
        children: [
          { index: true, element: <ProfilePage /> },
          { path: 'security', element: <SecurityPage /> },
          { path: 'preferences', element: <PreferencesPage /> },
          { path: 'clients', element: <ClientsPage /> },
          { path: 'billing', element: <BillingPage /> },
        ],
      },
      // Confidentialité (F20) : coque partagée + sections en différé.
      {
        path: 'privacy',
        element: <PrivacyLayoutPage />,
        children: [
          { index: true, element: <PrivacySharingPage /> },
          { path: 'history', element: <PrivacyHistoryPage /> },
          { path: 'export', element: <PrivacyExportPage /> },
          { path: 'delete', element: <PrivacyDeletePage /> },
          { path: 'consents', element: <PrivacyConsentsPage /> },
        ],
      },
    ],
  },
]

/** Routes de l'application. */
export const routes: RouteObject[] = [
  { element: <MarketingLayout />, children: marketingRoutes },
  { element: <AuthLayout />, children: authRoutes },
  ...appRoutes,
  // Pages de dev : montées uniquement en environnement de développement ;
  // en production les routes n'existent pas et retombent sur la page 404.
  ...(import.meta.env.DEV
    ? [
        { path: '/_dev/status', element: <DevStatusPage /> },
        { path: '/_dev/design', element: <DesignDemoPage /> },
      ]
    : []),
  { path: '*', element: <NotFoundPage /> },
]

export function createAppRouter() {
  return createBrowserRouter(routes)
}
