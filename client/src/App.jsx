import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import Navbar from './components/Navbar.jsx';
import Footer from './components/Footer.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import LandingPage from './pages/LandingPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import { Spinner } from './components/States.jsx';

// Code-split the heavier pages (Markdown rendering lives with the analysis page).
const AnalysisPage = lazy(() => import('./pages/AnalysisPage.jsx'));
const DashboardPage = lazy(() => import('./pages/DashboardPage.jsx'));
const SavedPage = lazy(() => import('./pages/SavedPage.jsx'));
const HistoryPage = lazy(() => import('./pages/HistoryPage.jsx'));
import NotFoundPage from './pages/NotFoundPage.jsx';

export default function App() {
  return (
    <div className="app">
      <a href="#main" className="skip-link">Skip to content</a>
      <Navbar />
      <main id="main">
        <Suspense fallback={<div className="page-center"><Spinner /></div>}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/repo/:owner/:repo" element={<AnalysisPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
          <Route path="/saved" element={<ProtectedRoute><SavedPage /></ProtectedRoute>} />
          <Route path="/history" element={<ProtectedRoute><HistoryPage /></ProtectedRoute>} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}
