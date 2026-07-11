import React, { useEffect, useState } from 'react';
import api from '../../lib/api';

const ConsolidatedExams = () => {
  const [consolidatedData, setConsolidatedData] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        // Fetch both student inputs and exams
        const [studentInputsRes, examsRes] = await Promise.all([
          api.get('/api/student-inputs'),
          api.get('/api/exams')
        ]);

        const studentInputs = studentInputsRes.data;
        const exams = examsRes.data;

        // Create a map of exams for quick lookup
        const examMap = new Map();
        exams.forEach(exam => {
          const key = `${exam.courseCode}-${exam.specialization}`;
          examMap.set(key, exam);
        });

        // Combine the data
        const consolidated = studentInputs.map(input => {
          const examKey = `${input.courseCode}-${input.specialization}`;
          const exam = examMap.get(examKey);
          
          return {
            id: input._id,
            date: exam ? new Date(exam.date).toLocaleDateString('en-GB') : input.date,
            session: exam ? exam.session : input.session,
            specialization: input.specialization,
            courseCode: input.courseCode,
            courseName: input.courseName,
            totalCEG: input.totalCEG
          };
        });

        // Sort by date and session (FN/AN slot)
        consolidated.sort((a, b) => {
          const dateA = new Date(a.date.split('/').reverse().join('-'));
          const dateB = new Date(b.date.split('/').reverse().join('-'));
          if (dateA === dateB) {
            return a.session.localeCompare(b.session);
          }
          return dateA - dateB;
        });

        setConsolidatedData(consolidated);
      } catch (error) {
        console.error('Error fetching data:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Consolidated Exams</h1>
      <div className="bg-white rounded-lg shadow overflow-hidden">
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
                Specialization
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Course Code
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Course Name
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Total CEG
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {consolidatedData.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-4 text-center text-sm text-gray-500">
                  No consolidated exam records found.
                </td>
              </tr>
            ) : (
              consolidatedData.map((exam) => (
                <tr key={exam.id} className="hover:bg-gray-50">
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {exam.date}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {exam.session}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {exam.specialization}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {exam.courseCode}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {exam.courseName}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {exam.totalCEG}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default ConsolidatedExams;