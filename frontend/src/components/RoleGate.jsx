import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import useMyRoles from '../hooks/useMyRoles';

/**
 * Item 1: only faculty with an assigned role can open the Coordinator / HoD
 * workspaces. Typing the URL is no longer enough — roles are checked live
 * against the server.
 */
const RoleGate = ({ role }) => {
  const { loading, roles, error } = useMyRoles();

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="w-8 h-8 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !roles.includes(role)) {
    return <Navigate to="/faculty" replace state={{ accessDenied: role }} />;
  }

  return <Outlet />;
};

export default RoleGate;
