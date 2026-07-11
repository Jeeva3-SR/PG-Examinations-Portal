import React, { useState, useEffect } from 'react';
import api from '../../lib/api';
import { format } from 'date-fns';
import { jsPDF } from 'jspdf';

const generateAdvanceClaimLetter = (duty) => {
  const doc = new jsPDF();

  doc.setFontSize(16);
  doc.text('Anna University', 20, 20);
  doc.setFontSize(12);
  doc.text('Department of Computer Science and Engineering', 20, 30);
  doc.text('Chennai - 600025', 20, 37);

  doc.setFontSize(14);
  doc.text('Advance Claim Requisition', 20, 55);

  doc.setFontSize(10);
  doc.text(`Invigilator Name: ${duty.invigilator.name}`, 20, 70);
  doc.text(`Designation: ${duty.invigilator.designation}`, 20, 80);
  doc.text(`Date: ${format(new Date(duty.date), 'MMM d, yyyy')}`, 20, 90);
  doc.text(`Session: ${duty.session}`, 20, 100);
  doc.text(`Room: ${duty.room}`, 20, 110);
  doc.text(`Course: ${duty.courseCode.courseCode}`, 20, 120);

  doc.setFontSize(10);
  doc.text('Authorized Signature', 20, 150);
  doc.text('Examination Cell', 20, 160);

  doc.save(`Advance_Claim_${duty.invigilator.employeeId}.pdf`);
};

const InvigilationDuty = () => {
  const [duties, setDuties] = useState([]);
  const [exams, setExams] = useState([]);
  const [selectedExam, setSelectedExam] = useState(null);
  const [dateRange, setDateRange] = useState({
    startDate: format(new Date(), 'yyyy-MM-dd'),
    endDate: format(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), 'yyyy-MM-dd'),
  });

  useEffect(() => {
    fetchExams();
  }, []);

  useEffect(() => {
    if (dateRange.startDate && dateRange.endDate) {
      fetchDuties();
    }
  }, [dateRange]);

  const fetchExams = async () => {
    try {
      const response = await api.get('/api/exams');
      setExams(response.data);
    } catch (error) {
      console.error('Error fetching exams:', error);
    }
  };

  const fetchDuties = async () => {
    try {
      const response = await api.get(
        `/api/duties/range?startDate=${dateRange.startDate}&endDate=${dateRange.endDate}`
      );
      setDuties(response.data);
    } catch (error) {
      console.error('Error fetching duties:', error);
    }
  };

  const handleDateChange = (e) => {
    const { name, value } = e.target;
    setDateRange((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleExamChange = (e) => {
    setSelectedExam(e.target.value);
  };

  const handleGenerateDuties = async () => {
    if (!selectedExam) return;

    try {
      await api.post(`/api/duties/generate/${selectedExam}`);
      fetchDuties();
    } catch (error) {
      console.error('Error generating duties:', error);
    }
  };

  const handleStatusChange = async (dutyId, newStatus) => {
    try {
      await api.patch(`/api/duties/${dutyId}`, {
        status: newStatus,
      });
      fetchDuties();
    } catch (error) {
      console.error('Error updating duty status:', error);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold text-gray-900">Invigilation Duty</h1>

      <div className="card">
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700">
                Start Date
              </label>
              <input
                type="date"
                name="startDate"
                value={dateRange.startDate}
                onChange={handleDateChange}
                className="input-field"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">
                End Date
              </label>
              <input
                type="date"
                name="endDate"
                value={dateRange.endDate}
                onChange={handleDateChange}
                className="input-field"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700">
              Select Exam for Duty Generation
            </label>
            <div className="flex space-x-4">
              <select
                value={selectedExam || ''}
                onChange={handleExamChange}
                className="input-field flex-1"
              >
                <option value="">Select an exam</option>
                {exams.map((exam) => (
                  <option key={exam._id} value={exam._id}>
                    {format(new Date(exam.date), 'MMM d, yyyy')} - {exam.session} -{' '}
                    {exam.courseCode}
                  </option>
                ))}
              </select>
              <button
                onClick={handleGenerateDuties}
                className="btn-primary"
                disabled={!selectedExam}
              >
                Generate Duties
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <h2 className="text-xl font-semibold mb-4">Duty List</h2>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Date
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Session
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Room
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Course
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Invigilator
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Status
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {duties.map((duty) => (
                <tr key={duty._id}>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {format(new Date(duty.date), 'MMM d, yyyy')}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {duty.session}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {duty.room}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {duty.courseCode.courseCode}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {duty.invigilator.name}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <select
                      value={duty.status}
                      onChange={(e) => handleStatusChange(duty._id, e.target.value)}
                      className="text-sm text-gray-900 border-0 focus:ring-0"
                    >
                      <option value="Assigned">Assigned</option>
                      <option value="Completed">Completed</option>
                      <option value="Cancelled">Cancelled</option>
                    </select>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                    <button
                      onClick={() => generateAdvanceClaimLetter(duty)}
                      className="text-blue-600 hover:text-blue-900"
                    >
                      Generate Letter
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default InvigilationDuty;