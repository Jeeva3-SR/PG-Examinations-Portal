import { useEffect, useState } from 'react';
import api from '../lib/api';
import useAuthStore from '../store/useAuthStore';

// Live roles of the logged-in faculty, from the server (not from the cached login).
let cache = { key: null, value: null, promise: null };

export function fetchMyRoles(force = false) {
  const token = useAuthStore.getState().token || localStorage.getItem('token');
  if (!force && cache.key === token && cache.value) return Promise.resolve(cache.value);
  if (!force && cache.key === token && cache.promise) return cache.promise;
  cache.key = token;
  cache.promise = api.get('/api/faculty/me/roles')
    .then((res) => {
      cache.value = res.data;
      return res.data;
    })
    .catch((err) => {
      cache.promise = null;
      throw err;
    });
  return cache.promise;
}

export function clearMyRolesCache() {
  cache = { key: null, value: null, promise: null };
}

export default function useMyRoles() {
  const [state, setState] = useState({ loading: true, roles: [], coordinatorRank: null, isAdmin: false, error: null });

  useEffect(() => {
    let active = true;
    fetchMyRoles()
      .then((data) => active && setState({ loading: false, roles: data.roles || [], coordinatorRank: data.coordinatorRank || null, isAdmin: !!data.isAdmin, error: null }))
      .catch((error) => active && setState({ loading: false, roles: [], coordinatorRank: null, isAdmin: false, error }));
    return () => { active = false; };
  }, []);

  return {
    ...state,
    isCoordinator: state.roles.includes('coordinator'),
    isHOD: state.roles.includes('hod'),
    isAssistantCoordinator: state.roles.includes('coordinator') && state.coordinatorRank === 'assistant',
  };
}
