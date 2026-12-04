import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation, Navigate } from 'react-router-dom';
import { LazyMotion, domAnimation } from 'framer-motion';
import useAuthStore from './store/useAuthStore';

// Admin Imports
import AdminDashboard from './pages/admin/dashboard.jsx';
import UserAssignments from './pages/admin/UserAssignments';
import RoleHistory from './pages/admin/RoleHistory.jsx';
// New structural import for admin user management

// Coordinator Feature Imports
import Dashboard from './pages/coordinator/Dashboard';
import UserManagement from './pages/admin/UserManagement';
import StudentInput from './pages/coordinator/StudentInput';
import Claims from './pages/coordinator/Claims';
import SeatingArrangement from './pages/coordinator/SeatingArrangement';
import AssignQPSetterTopLevel from './pages/coordinator/AssignQPSetter';
import DutyAssignment from './pages/coordinator/DutyAssignment';
import SeatingPlan from './pages/coordinator/SeatingPlan';
import RoomManagement from './pages/coordinator/RoomManagement';
import ExamView from './pages/coordinator/ExamView';
import RoomLayoutPage from './pages/coordinator/RoomLayoutPage';
import CoordinatorResetPassword from './pages/coordinator/CoordinatorResetPassword';
import AnswerSheetRequest from './pages/coordinator/AnswerSheetRequest';
import SubjectAssignment from './pages/coordinator/SubjectAssignment';

// HOD Feature Imports
import ConsolidatedExams from './pages/hod/ConsolidatedExams';
import Letters from './pages/hod/FinalReports';
import SignOff from './pages/hod/SignOff';
import HODDashboard from './pages/hod/HODDashboard';
import ResetPassword from './pages/hod/ResetPassword';

// Core Faculty View Imports
import FacultyDashboard from './pages/faculty/Dashboard';
import AssignedCourses from './pages/faculty/AssignedCourses';
import QPOrders from './pages/faculty/QPOrders';
import FacultyInvigilationDuty from './pages/faculty/InvigilationDuty';
import EvaluatorDetails from './pages/faculty/EvaluatorDetails';
import ReleaseClaim from './pages/faculty/ReleaseClaim';
import FacultyRegister from './pages/faculty/FacultyRegister';
import UpdateProfile from './pages/faculty/UpdateProfile';

// Layout Templates
import FacultyLayout from './components/layouts/Faculty';
import AdminLayout from './components/layouts/admin';

// Shared Components
import SettlementAllPages from './pages/settlement/SettlementAllPages';
import AboutPage from './pages/AboutPage';
import UserManual from './components/UserManual';
import UnifiedLogin from './pages/Login';
import NotFound from './pages/NotFound';
import ForgotPassword from './pages/ForgotPassword';
import ResetPasswordForm from './pages/ResetPasswordForm';
import ProtectedRoute from './components/ProtectedRoute';
import RoleGate from './components/RoleGate';
import SeatMap from './pages/coordinator/SeatMap';
import AcoeLetters from './pages/coordinator/AcoeLetters';
import AllFaculties from './pages/AllFaculties';
import AllSubjects from './pages/AllSubjects';

const publicRoutes = ['/', '/login', '/about', '/forgot-password'];

const AppContent = () => {
  const location = useLocation();
  const hydrate = useAuthStore((s) => s.hydrate);

  useEffect(() => { hydrate(); }, [hydrate]);

  const isFullWidthPage =
    publicRoutes.includes(location.pathname) ||
    location.pathname === '/faculty/register' ||
    location.pathname.startsWith('/reset-password/');

  return (
    <>
      <div className={isFullWidthPage ? 'w-full min-h-screen' : 'w-full min-h-screen'}>
        <Routes>
          {/* Public Routes */}
          <Route path="/" element={<UnifiedLogin />} />
          <Route path="/login" element={<UnifiedLogin />} />
          <Route path="/faculty/register" element={<FacultyRegister />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password/:token" element={<ResetPasswordForm />} />

          {/* Admin Paradigm */}
          <Route element={<ProtectedRoute allowedRoles={['Admin']} />}>
            <Route path="/admin/*" element={<AdminLayout />}>
              <Route index element={<AdminDashboard />} />
              <Route path="dashboard" element={<AdminDashboard />} />
              <Route path="users" element={<UserManagement />} />
              <Route path="assignments" element={<UserAssignments />} />
              <Route path="role-history" element={<RoleHistory />} />
            </Route>
          </Route>

          {/* UNIFIED FACULTY PARADIGM CONTAINER */}
          <Route element={<ProtectedRoute allowedRoles={['Faculty']} />}>
            <Route path="/faculty/*" element={<FacultyLayout />}>
              {/* Core Operations */}
              <Route index element={<FacultyDashboard />} />
              <Route path="assigned-courses" element={<AssignedCourses />} />
              <Route path="qp-orders" element={<QPOrders />} />
              <Route path="invigilation-duty" element={<FacultyInvigilationDuty />} />
              <Route path="evaluator-details" element={<EvaluatorDetails />} />
              <Route path="release-claim" element={<ReleaseClaim />} />
              <Route path="update-profile" element={<UpdateProfile />} />
              <Route path="all-faculties" element={<AllFaculties />} />
              <Route path="all-subjects" element={<AllSubjects />} />

              {/* Coordinator Operations Namespace — only faculty with the coordinator role (item 1) */}
              <Route element={<RoleGate role="coordinator" />}>
                <Route path="coordinator/dashboard" element={<Dashboard />} />
                <Route path="coordinator/student-input" element={<StudentInput />} />
                <Route path="coordinator/exams" element={<ExamView />} />
                <Route path="coordinator/duties" element={<DutyAssignment />} />
                <Route path="coordinator/claims" element={<Claims />} />
                {/* User accounts are managed by the admin (single login); old link goes to the dashboard */}
                <Route path="coordinator/users" element={<Navigate to="/faculty/coordinator/dashboard" replace />} />
                <Route path="coordinator/seating-arrangement" element={<SeatingArrangement />} />
                <Route path="coordinator/seating-plan" element={<SeatingPlan />} />
                <Route path="coordinator/seat-map" element={<SeatMap />} />
                <Route path="coordinator/rooms" element={<RoomManagement />} />
                <Route path="coordinator/rooms/:roomId/layout" element={<RoomLayoutPage />} />

                <Route path="coordinator/assign-qpsetter" element={<AssignQPSetterTopLevel />} />
                <Route path="coordinator/letters" element={<AnswerSheetRequest />} />
                <Route path="coordinator/acoe-letters" element={<AcoeLetters />} />
                <Route path="coordinator/settlement" element={<SettlementAllPages />} />
                <Route path="coordinator/subject-assignments" element={<SubjectAssignment />} />
                <Route path="coordinator/reset-password" element={<CoordinatorResetPassword />} />
              </Route>

              {/* HOD Operations Namespace — only faculty with the HoD role (item 1) */}
              <Route element={<RoleGate role="hod" />}>
                <Route path="hod/dashboard" element={<HODDashboard />} />
                <Route path="hod/consolidated-exams" element={<ConsolidatedExams />} />
                {/* Item 14: HoD approval of QP orders was removed */}
                <Route path="hod/approve-qporders" element={<Navigate to="/faculty/hod/dashboard" replace />} />
                <Route path="hod/letters" element={<Letters />} />
                <Route path="hod/acoe-letters" element={<AcoeLetters readOnly />} />
                <Route path="hod/signoff" element={<SignOff />} />
                <Route path="hod/reset-password" element={<ResetPassword />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </div>
      <UserManual />
    </>
  );
};

const App = () => (
  <LazyMotion features={domAnimation}>
    <Router>
      <AppContent />
    </Router>
  </LazyMotion>
);

export default App;
