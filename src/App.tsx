import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Home from './pages/Home';
import AdminDashboard from './pages/AdminDashboard';
import InstructorPage from './pages/InstructorPage';
import AboutPage from './pages/AboutPage';
import CoursesPage from './pages/CoursesPage';
import CoursePlayerPage from './pages/CoursePlayerPage';
import ProfilePage from './pages/ProfilePage';
import AdminLoginPage from './pages/AdminLoginPage';
import PaymentSuccessPage from './pages/PaymentSuccessPage';
import PaymentFailPage from './pages/PaymentFailPage';
import StudentCoursesDashboard from './pages/StudentCoursesDashboard';
import StudyRoomPage from './pages/StudyRoomPage';
import RoutinePage from './pages/RoutinePage';
import ShopPage from './pages/ShopPage';
import { AuthProvider, useAuth } from './components/auth/AuthProvider';
import { ThemeProvider } from './components/theme/ThemeProvider';
import DailyIslamicMotivationModal from './components/common/DailyIslamicMotivationModal';
import React from 'react';
import { Loader2 } from 'lucide-react';

function ProtectedRoute({ children, adminOnly = false }: { children: React.ReactNode, adminOnly?: boolean }) {
  const { user, isAdmin, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-slate-50 dark:bg-slate-950">
        <Loader2 className="animate-spin text-blue-600" />
      </div>
    );
  }
  if (!user) return <Navigate to="/" replace />;

  if (adminOnly && !isAdmin) return <Navigate to="/" replace />;

  return <>{children}</>;
}

export default function App() {
  return (
    <ThemeProvider>
      <Router>
        <AuthProvider>
          <DailyIslamicMotivationModal />
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/courses" element={<CoursesPage />} />
            <Route path="/shop" element={<ShopPage />} />
            <Route path="/routine" element={<RoutinePage />} />
            <Route path="/study-room" element={<StudyRoomPage />} />
            <Route path="/instructor" element={<InstructorPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/course/:courseId" element={<CoursePlayerPage />} />
            <Route
              path="/dashboard/courses"
              element={
                <ProtectedRoute>
                  <StudentCoursesDashboard />
                </ProtectedRoute>
              }
            />
            <Route path="/dashboard/courses/:courseId" element={<CoursePlayerPage />} />
            <Route path="/payment/success" element={<PaymentSuccessPage />} />
            <Route path="/payment/fail" element={<PaymentFailPage />} />
            <Route path="/certificate/:certificateId" element={<Navigate to="/" replace />} />
            <Route path="/verify" element={<Navigate to="/" replace />} />
            <Route path="/my-certificates" element={<Navigate to="/" replace />} />
            <Route path="/uop-vault-9x7k" element={<AdminLoginPage />} />
            <Route path="/admin-login" element={<Navigate to="/" replace />} />
            <Route path="/admin" element={
              <ProtectedRoute adminOnly>
                <AdminDashboard />
              </ProtectedRoute>
            } />
            <Route path="/profile" element={
              <ProtectedRoute>
                <ProfilePage />
              </ProtectedRoute>
            } />
          </Routes>
        </AuthProvider>
      </Router>
    </ThemeProvider>
  );
}
