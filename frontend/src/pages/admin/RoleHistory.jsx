import React, { useState, useEffect } from 'react';
import { History, Filter, Search, Calendar, ShieldCheck, Clock } from 'lucide-react';

const RoleHistoryPage = () => {
  const [historyLogs, setHistoryLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all'); // 'all' | 'Coordinator' | 'HoD'

  useEffect(() => {
    fetchHistoryLogs();
  }, []);

  const fetchHistoryLogs = () => {
    fetch('/api/role-history')
      .then((res) => res.json())
      .then((resData) => {
        if (resData.success) {
          setHistoryLogs(resData.data);
        }
        setLoading(false);
      })
      .catch((err) => {
        console.error('Error fetching role structural history:', err);
        setLoading(false);
      });
  };

  const filteredLogs = historyLogs.filter((log) => {
    const matchesFilter = roleFilter === 'all' || log.role === roleFilter
      || (roleFilter === 'Coordinator' && log.role === 'Assistant Coordinator');
    
    // Allows searching by either Name or Faculty ID
    const nameMatch = log.facultyName?.toLowerCase().includes(searchQuery.toLowerCase());
    const idMatch = log.facultyId?.toLowerCase().includes(searchQuery.toLowerCase());
    
    return matchesFilter && (nameMatch || idMatch);
  });

  const formatDate = (dateString) => {
    if (!dateString) return null;
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-sm font-bold uppercase tracking-wider text-slate-400 animate-pulse">
          Loading Structural Timeline Logs...
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-fadeIn">
      
      {/* Title Header Section */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-gradient-to-r from-slate-900 to-indigo-950 p-6 rounded-2xl text-white shadow-sm">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-white/10 rounded-xl border border-white/5 text-emerald-400">
            <History className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-black tracking-tight uppercase">Role Assignment History </h1>
            <p className="text-[11px] text-slate-400 font-medium mt-0.5">Track history of role assignments.</p>
          </div>
        </div>
      </div>

      {/* Main Table Interface Grid Card */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
        
        {/* Filter Operations Panel header */}
        <div className="p-6 border-b border-slate-100 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center space-y-3 sm:space-y-0 sm:space-x-6">
            <div className="flex items-center space-x-2 text-slate-400 shrink-0">
              <Filter className="w-3.5 h-3.5" />
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Filters</span>
            </div>
            
            <div className="flex gap-4 items-center">
              {[
                { label: 'All ', value: 'all' },
                { label: 'Coordinators (all)', value: 'Coordinator' },
                { label: 'Assistant Coordinators', value: 'Assistant Coordinator' },
                { label: 'HOD Only', value: 'HoD' }
              ].map((opt) => (
                <label key={opt.value} className="inline-flex items-center space-x-2 cursor-pointer select-none group">
                  <input
                    type="radio"
                    name="historyFilter"
                    value={opt.value}
                    checked={roleFilter === opt.value}
                    onChange={() => setRoleFilter(opt.value)}
                    className="w-4 h-4 border-slate-300 text-emerald-600 focus:ring-emerald-500/30 transition-all cursor-pointer"
                  />
                  <span className="text-xs font-bold text-slate-600 uppercase tracking-wide group-hover:text-slate-900 transition-colors">
                    {opt.label}
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Targeted Search Component */}
          <div className="relative max-w-xs w-full">
            <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
              <Search className="w-3.5 h-3.5" />
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by name or ID..."
              className="w-full text-xs font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-4 py-2.5 focus:bg-white focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none transition-all"
            />
          </div>
        </div>

        {/* Data Presentation Layer */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/30 text-xs font-bold text-slate-400 uppercase tracking-wider">
                <th className="px-6 py-4">Faculty Member</th>
                <th className="px-6 py-4">Designated Position</th>
                <th className="px-6 py-4">Timeline Duration</th>
                <th className="px-6 py-4 text-right">Current Domain Access Status</th>
              </tr>
            </thead>
            <tbody className="text-xs text-slate-600 divide-y divide-slate-100">
              {filteredLogs.map((log) => {
                const isActive = log.endDate === null;

                return (
                  <tr key={log._id} className="hover:bg-slate-50/40 transition-colors">
                    {/* Faculty Identity Column */}
                    <td className="px-6 py-4">
                      <div className="font-bold text-slate-800 text-sm">
                        {log.facultyName || 'Staff Member'}
                      </div>
                      <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wide mt-0.5">
                        ID: {log.facultyId}
                      </div>
                    </td>
                    
                    {/* Position Column */}
                    <td className="px-6 py-4">
                      <span className={`px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider border ${
                        log.role === 'HoD' ? 'bg-purple-50 text-purple-700 border-purple-200' :
                        log.role === 'Coordinator' ? 'bg-blue-50 text-blue-700 border-blue-200' :
                        log.role === 'Assistant Coordinator' ? 'bg-sky-50 text-sky-700 border-sky-200' :
                        'bg-slate-50 text-slate-600 border-slate-200'
                      }`}>
                        {log.role === 'HoD' ? 'HOD' : log.role}
                      </span>
                    </td>
                    
                    {/* Timeline Column */}
                    <td className="px-6 py-4 space-y-1">
                      <div className="flex items-center space-x-1.5 text-slate-700 font-medium">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        <span>{formatDate(log.startDate)}</span>
                        <span className="text-slate-400 text-[10px]">to</span>
                        {isActive ? (
                          <span className="text-emerald-600 font-black tracking-wide uppercase text-[10px]">Present</span>
                        ) : (
                          <span>{formatDate(log.endDate)}</span>
                        )}
                      </div>
                    </td>
                    
                    {/* Access Status Column */}
                    <td className="px-6 py-4 text-right">
                      {isActive ? (
                        <span className="inline-flex items-center space-x-1 text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-md font-bold text-[9px] uppercase tracking-wide">
                          <ShieldCheck className="w-3 h-3" />
                          <span>Active</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center space-x-1 text-slate-400 bg-slate-50 border border-slate-200 px-2 py-0.5 rounded-md font-bold text-[9px] uppercase tracking-wide">
                          <Clock className="w-3 h-3" />
                          <span>Terminated</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}

              {filteredLogs.length === 0 && (
                <tr>
                  <td colSpan="4" className="text-center py-12 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                    No historical registry matching the requested target subset could be loaded.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default RoleHistoryPage;