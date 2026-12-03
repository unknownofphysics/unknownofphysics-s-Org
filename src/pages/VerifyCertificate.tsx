import React, { useState } from 'react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import { Search, ShieldCheck, ShieldAlert, Award, Calendar, BookOpen, Loader2 } from 'lucide-react';
import { motion } from 'framer-motion';

interface Certificate {
  user_name: string;
  course_title: string;
  issue_date: any;
  certificate_id: string;
}

export default function VerifyCertificate() {
  const [certId, setCertId] = useState('');
  const [loading, setLoading] = useState(false);
  const [certificate, setCertificate] = useState<Certificate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);

  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault();
    if (!certId.trim()) return;

    setLoading(true);
    setSearched(true);
    setCertificate(null);
    setError(null);

    // Simulate verification by searching localStorage
    setTimeout(() => {
        let found = null;
        
        // Search all possible certificate keys
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && (key.startsWith('certificates_') || key === 'restored_certificates')) {
            const certs = JSON.parse(localStorage.getItem(key) || '[]');
            found = certs.find((c: any) => c.certificate_id === certId.trim() || c.id === certId.trim());
            if (found) break;
          }
        }

        if (found) {
            setCertificate(found);
        } else {
            setError("No matching certificate record found in local storage.");
        }
        setLoading(false);
    }, 1000);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col font-sans transition-colors">
      <Navbar />
      <main className="flex-1 container mx-auto px-4 py-16">
        <div className="max-w-2xl mx-auto text-center mb-12">
           <ShieldCheck size={48} className="text-blue-600 dark:text-blue-400 mx-auto mb-4" />
           <h1 className="text-4xl font-black uppercase italic tracking-tighter text-slate-900 dark:text-slate-50">Verify Credential</h1>
        </div>

        <form onSubmit={handleVerify} className="max-w-xl mx-auto mb-16 relative">
          <input 
            value={certId} 
            onChange={e => setCertId(e.target.value)}
            placeholder="Enter Certificate ID"
            className="w-full px-8 py-6 rounded-[2rem] border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-600 font-bold" 
          />
          <button className="absolute right-2 top-2 bottom-2 bg-slate-900 dark:bg-blue-600 text-white px-6 rounded-[1.5rem] font-black uppercase text-xs hover:bg-blue-600 dark:hover:bg-blue-500 transition-colors">Verify</button>
        </form>

        {searched && !loading && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                {certificate ? (
                    <div className="bg-white dark:bg-slate-900 p-8 rounded-[3rem] border-2 border-green-500 text-center shadow-xl">
                        <Award size={40} className="text-green-500 mx-auto mb-4" />
                        <h2 className="text-2xl font-black uppercase italic text-slate-900 dark:text-slate-50">{certificate.user_name}</h2>
                        <p className="text-slate-500 dark:text-slate-400 font-bold mb-6">{certificate.course_title}</p>
                        <div className="bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 p-4 rounded-xl font-mono text-xs mb-4">ID: {certificate.certificate_id}</div>
                        <p className="text-[10px] font-black text-green-600 dark:text-green-400 uppercase">Verified Authentic</p>
                    </div>
                ) : (
                    <div className="bg-red-50 dark:bg-red-950/40 p-8 rounded-[3rem] border-2 border-red-100 dark:border-red-900/60 text-center">
                        <ShieldAlert size={40} className="text-red-500 mx-auto mb-4" />
                        <p className="font-bold text-red-900 dark:text-red-300">{error}</p>
                    </div>
                )}
            </motion.div>
        )}
      </main>
      <Footer />
    </div>
  );
}
