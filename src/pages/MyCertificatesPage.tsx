import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../components/auth/AuthProvider';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import { Award, Loader2, Clock, ExternalLink } from 'lucide-react';
import { motion } from 'framer-motion';

interface Certificate {
  id: string;
  course_title: string;
  issue_date: string;
  certificate_id: string;
}

export default function MyCertificatesPage() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate('/');
      return;
    }

    if (user) {
      const savedCerts = localStorage.getItem(`certificates_${user.id}`);
      if (savedCerts) {
        setCertificates(JSON.parse(savedCerts));
      }
      setLoading(false);
    }
  }, [user, authLoading]);

  if (loading || authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col transition-colors">
      <Navbar />
      
      <main className="flex-1 container mx-auto px-4 py-12 lg:px-8">
        <div className="max-w-4xl mx-auto">
          <div className="mb-12">
            <h1 className="text-3xl lg:text-4xl font-black text-slate-900 dark:text-slate-50 uppercase italic tracking-tighter mb-4">My Certificates</h1>
            <p className="text-slate-500 dark:text-slate-400 font-medium">
              Your earned achievements.
            </p>
          </div>

          {certificates.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {certificates.map((cert, index) => (
                <motion.div
                  key={cert.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.1 }}
                  className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 p-8 shadow-sm hover:shadow-xl transition-all"
                >
                  <Award className="w-12 h-12 text-blue-600 dark:text-blue-400 mb-6" />
                  <h3 className="text-xl font-black text-slate-900 dark:text-slate-50 uppercase italic tracking-tight mb-2 leading-tight">
                    {cert.course_title}
                  </h3>
                  <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-6">
                    Issued: {new Date(cert.issue_date).toLocaleDateString()}
                  </div>
                  <button 
                    onClick={() => navigate(`/certificate/${cert.id}`)}
                    className="w-full bg-slate-900 dark:bg-blue-600 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-[10px] flex items-center justify-center gap-2 hover:bg-blue-600 dark:hover:bg-blue-500 transition-colors"
                  >
                    View Certificate
                    <ExternalLink className="w-4 h-4" />
                  </button>
                </motion.div>
              ))}
            </div>
          ) : (
            <div className="text-center py-20 bg-white dark:bg-slate-900 rounded-[3rem] border border-slate-200 dark:border-slate-800 border-dashed">
              <Award className="w-20 h-20 text-slate-200 dark:text-slate-700 mx-auto mb-6" />
              <p className="text-slate-400 font-bold mb-8">No certificates found.</p>
              <button onClick={() => navigate('/courses')} className="bg-blue-600 text-white px-8 py-4 rounded-2xl font-black uppercase tracking-widest text-xs hover:bg-blue-700 transition-colors">Start Learning</button>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
