// src/App.jsx
import React, { useEffect } from "react";
import { Routes, Route, useLocation } from "react-router-dom";

// Context Providers
import { NotificationProvider } from "./context/NotificationContext";

// Components
import Navbar from "./components/Navbar.jsx";
import Footer from "./components/Footer.jsx";
import SeoManager from "./components/SeoManager.jsx";

// Pages
import Home from "./pages/Home.jsx";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import Waitlist from "./pages/Waitlist.jsx";
import WaitlistWomen from "./pages/WaitlistWomen.jsx";
import WaitlistMen from "./pages/WaitlistMen.jsx";

import EmailVerify from "./pages/VerifyEmail.jsx";
import EmailVerified from "./pages/VerifyEmailSuccess.jsx";

import ForgotPassword from "./pages/ForgotPassword.jsx";
import ResetPassword from "./pages/ResetPassword.jsx";
import ResetPasswordDone from "./pages/ResetSuccess.jsx";

import Dashboard from "./pages/Dashboard.jsx";
import Profile from './pages/Profile';
import ProfileDetail from './pages/ProfileDetail';
import Messages from './pages/Messages';
import Conversation from './pages/Conversation';
import Notifications from './pages/Notifications'; 
import PrivacyPolicy from "./pages/PrivacyPolicy";
import VerifyOtp from "./pages/VerifyOtp";
import Terms from "./pages/Terms";
import LandingNoumatchHaiti from "./pages/LandingNoumatchHaiti.jsx";
import ApplicationMobile from "./pages/ApplicationMobile.jsx";
import AppRelease from "./pages/AppRelease.jsx";
import Guides from "./pages/Guides.jsx";
import GuidePortAuPrince from "./pages/GuidePortAuPrince.jsx";
import GuideSecurite from "./pages/GuideSecurite.jsx";
import GuideApplicationHaiti from "./pages/GuideApplicationHaiti.jsx";
import NotFound from "./pages/NotFound.jsx";
import { captureAttributionFromLocation } from "./lib/attribution";
import { trackGooglePageView } from "./lib/googleAnalytics";
import { trackPageView } from "./lib/metaPixel";

// Admin Pages
import AdminLogin from "./admin/pages/AdminLogin.jsx";
import AdminOverview from "./admin/pages/AdminOverview.jsx";
import AdminMembers from "./admin/pages/AdminMembers.jsx";
import AdminMemberDetail from "./admin/pages/AdminMemberDetail.jsx";
import AdminSafetyQueue from "./admin/pages/AdminSafetyQueue.jsx";
import AdminSettings from "./admin/pages/AdminSettings.jsx";
import AdminComingSoon from "./admin/pages/AdminComingSoon.jsx";
import AdminUsers from "./admin/pages/AdminUsers.jsx";
import AdminUserDetail from "./admin/pages/AdminUserDetail.jsx";
import AdminReports from "./admin/pages/AdminReports.jsx";
import AdminReportCases from "./admin/pages/AdminReportCases.jsx";
import AdminSwipeStats from "./admin/pages/AdminSwipeStats.jsx";
import AdminInteractions from "./admin/pages/AdminInteractions.jsx";
import AdminConversations from "./admin/pages/AdminConversations.jsx";
import AdminMessages from "./admin/pages/AdminMessages.jsx";
import AdminSupportConversationDetail from "./admin/pages/AdminSupportConversationDetail.jsx";
import AdminUserConversationDetail from "./admin/pages/AdminUserConversationDetail.jsx";
import AdminFlaggedMessages from "./admin/pages/AdminFlaggedMessages.jsx";
import AdminWaitlist from "./admin/pages/AdminWaitlist.jsx";  // NEW IMPORT
import AdminEmailNotifications from "./admin/pages/AdminEmailNotifications.jsx";

// Analytics Pages
import AdminAnalyticsImpressions from "./admin/pages/AdminAnalyticsImpressions.jsx";
import AdminAnalyticsRanking from "./admin/pages/AdminAnalyticsRanking.jsx";
import AdminAnalyticsPerformance from "./admin/pages/AdminAnalyticsPerformance.jsx";
import { enforceSessionForCurrentRoute, startSessionExpiryGuard } from "./utils/sessionGuard";

export default function App() {
  const location = useLocation();

  useEffect(() => startSessionExpiryGuard(), []);

  useEffect(() => {
    enforceSessionForCurrentRoute();
  }, [location.pathname]);

  useEffect(() => {
    captureAttributionFromLocation(location.pathname, location.search);
    const pagePath = `${location.pathname}${location.search || ""}`;
    trackPageView(pagePath);
    trackGooglePageView(pagePath);
  }, [location.pathname, location.search]);

  // Routes where public navbar/footer should NOT appear
  const hidePublicLayoutRoutes = [
    "/dashboard",
    "/profile",
    "/profile/",
    "/messages",
    "/messages/",
    "/notifications",
    "/notifications/",
    "/login",
    "/register",
    "/verify-email",
    "/email-verified",
    "/forgot-password",
    "/reset-password",
    "/reset-password-done",
    "/verify-otp",
    "/admin/login",
    "/admin/dashboard",
    "/admin/members",
    "/admin/safety-queue",
    "/admin/discovery",
    "/admin/conversations",
    "/admin/app-health",
    "/admin/communications",
    "/admin/settings",
    "/admin/users",
    "/admin/users/detail/",
    "/admin/reports",
    "/admin/reports/cases",
    "/admin/swipe-stats",
    "/admin/interactions",
    "/admin/messages",
    "/admin/messages/",
    "/admin/flagged-messages",
    "/admin/analytics/impressions",
    "/admin/analytics/ranking",
    "/admin/analytics/performance",
    "/admin/waitlist",  // NEW: hide layout for waitlist admin page
    "/admin/notifications/email",
  ];

  const shouldHideLayout = hidePublicLayoutRoutes.some(route => 
    location.pathname.startsWith(route)
  );

  return (
    <NotificationProvider>
      <SeoManager />
      <div className="App">
        {!shouldHideLayout && <Navbar />}

        <main>
          <Routes>
            {/* Public Routes */}
            <Route path="/" element={<Home />} />
            <Route path="/rencontre-haiti" element={<LandingNoumatchHaiti />} />
            <Route path="/landing/noumatch-haiti" element={<LandingNoumatchHaiti />} />
            <Route path="/application-mobile" element={<ApplicationMobile />} />
            <Route path="/download" element={<AppRelease mode="download" />} />
            <Route path="/telecharger" element={<AppRelease mode="download" />} />
            <Route path="/update" element={<AppRelease mode="update" />} />
            <Route path="/mise-a-jour" element={<AppRelease mode="update" />} />
            <Route path="/guides" element={<Guides />} />
            <Route path="/rencontres-port-au-prince" element={<GuidePortAuPrince />} />
            <Route path="/securite-rencontres-en-ligne" element={<GuideSecurite />} />
            <Route path="/application-rencontre-haiti" element={<GuideApplicationHaiti />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/waitlist" element={<Waitlist />} />
            <Route path="/waitlist/women" element={<WaitlistWomen />} />
            <Route path="/waitlist/men" element={<WaitlistMen />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="/terms" element={<Terms />} />

            {/* Email Verification */}
            <Route path="/verify-email" element={<EmailVerify />} />
            <Route path="/email-verified" element={<EmailVerified />} />

            {/* Password Reset */}
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password/:token" element={<ResetPassword />} />
            <Route path="/reset-password-done" element={<ResetPasswordDone />} />
            <Route path="/verify-otp" element={<VerifyOtp />} />

            {/* Dashboard Routes - Authenticated Users */}
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/profile/:id" element={<ProfileDetail />} />

            {/* Messages Routes */}
            <Route path="/messages" element={<Messages />} />
            <Route path="/messages/:id" element={<Conversation />} />

            {/* Notifications Route */}
            <Route path="/notifications" element={<Notifications />} />

            {/* Admin Routes */}
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route path="/admin/dashboard" element={<AdminOverview />} />
            <Route path="/admin/overview" element={<AdminOverview />} />
            <Route path="/admin/members" element={<AdminMembers />} />
            <Route path="/admin/members/:id" element={<AdminMemberDetail />} />
            <Route path="/admin/safety-queue" element={<AdminSafetyQueue />} />
            <Route path="/admin/settings" element={<AdminSettings />} />
            <Route path="/admin/discovery" element={<AdminComingSoon title="Discovery" kicker="Product intelligence" description="Discover whether 20 initial profiles are enough: views, decisions, unlocks, reaching 40, and exposure balance." legacyLinks={[{ to: '/admin/analytics/impressions', label: 'Legacy impressions' }, { to: '/admin/swipe-stats', label: 'Legacy swipe stats' }]} />} />
            <Route path="/admin/conversations" element={<AdminConversations />} />
            <Route path="/admin/app-health" element={<AdminComingSoon title="App health" kicker="Telemetry" description="Crash-free sessions, API failures, image upload failures, and push outcomes by app version and platform. These wait for mobile error telemetry." />} />
            <Route path="/admin/communications" element={<AdminComingSoon title="Communications" kicker="Support and notifications" description="Support tools and notification outcomes. Push delivery and open rates appear only when delivery receipts exist." legacyLinks={[{ to: '/admin/messages', label: 'Support inbox' }, { to: '/admin/notifications/email', label: 'Email notifications' }]} />} />
            <Route path="/admin/users" element={<AdminUsers />} />
            <Route path="/admin/users/detail/:id" element={<AdminUserDetail />} />
            <Route path="/admin/reports" element={<AdminReports />} />
            <Route path="/admin/reports/cases" element={<AdminReportCases />} />
            <Route path="/admin/swipe-stats" element={<AdminSwipeStats />} />
            <Route path="/admin/interactions" element={<AdminInteractions />} />
            <Route path="/admin/messages" element={<AdminMessages />} />
            <Route path="/admin/messages/support/:id" element={<AdminSupportConversationDetail />} />
            <Route path="/admin/messages/user/:id" element={<AdminUserConversationDetail />} />
            <Route path="/admin/flagged-messages" element={<AdminFlaggedMessages />} />
            
            {/* NEW: Waitlist Admin Route */}
            <Route path="/admin/waitlist" element={<AdminWaitlist />} />
            <Route path="/admin/notifications/email" element={<AdminEmailNotifications />} />

            {/* Analytics Routes */}
            <Route path="/admin/analytics/impressions" element={<AdminAnalyticsImpressions />} />
            <Route path="/admin/analytics/ranking" element={<AdminAnalyticsRanking />} />
            <Route path="/admin/analytics/performance" element={<AdminAnalyticsPerformance />} />

            {/* Catch-all: unknown URLs render a real not-found page */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>

        {!shouldHideLayout && <Footer />}
      </div>
    </NotificationProvider>
  );
}



