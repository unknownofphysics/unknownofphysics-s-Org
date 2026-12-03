import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../components/auth/AuthProvider';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import { Award, ArrowLeft, Loader2, Printer, Share2, ShieldCheck, FileText } from 'lucide-react';
import { motion } from 'framer-motion';

interface Certificate {
  id: string;
  user_id: string;
  user_name: string;
  course_id: string;
  course_title: string;
  issue_date: string;
  certificate_id: string;
}

export default function CertificatePage() {
  const { certificateId } = useParams<{ certificateId: string }>();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [certificate, setCertificate] = useState<Certificate | null>(null);
  const [loading, setLoading] = useState(true);
  const certificateRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (certificateId) {
      fetchCertificate();
    }
  }, [certificateId]);

  const fetchCertificate = () => {
    setLoading(true);
    
    // Check in all possible enrollment keys or a global certs key if it existed
    // For now, let's check global restored_certificates if it was set by admin, 
    // or search user-specific ones if user is logged in
    
    let foundCert: Certificate | null = null;
    
    // Check global admin-generated certs
    const globalCerts = localStorage.getItem('restored_certificates');
    if (globalCerts) {
      const parsedGlobal = JSON.parse(globalCerts);
      foundCert = parsedGlobal.find((c: any) => c.id === certificateId || c.certificate_id === certificateId);
    }
    
    // If not found, check current user's certs
    if (!foundCert && user) {
      const userCerts = localStorage.getItem(`certificates_${user.id}`);
      if (userCerts) {
        const parsedUser = JSON.parse(userCerts);
        foundCert = parsedUser.find((c: any) => c.id === certificateId || c.certificate_id === certificateId);
      }
    }
    
    // Last resort: search all localStorage keys that look like certificates_
    if (!foundCert) {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('certificates_')) {
          const certs = JSON.parse(localStorage.getItem(key) || '[]');
          foundCert = certs.find((c: any) => c.id === certificateId || c.certificate_id === certificateId);
          if (foundCert) break;
        }
      }
    }

    if (foundCert) {
      setCertificate(foundCert);
    }
    setLoading(false);
  };

  const handlePrint = () => {
    window.print();
  };

  if (loading || authLoading) {
    return <div className="min-h-screen bg-slate-50 flex items-center justify-center"><Loader2 className="w-10 h-10 text-blue-600 animate-spin" /></div>;
  }

  if (!certificate) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <Navbar />
        <main className="flex-1 flex items-center justify-center p-6 text-center">
          <div>
             <Award className="w-20 h-20 text-slate-200 mx-auto mb-6" />
             <h2 className="text-2xl font-black text-slate-900 uppercase italic tracking-tighter mb-4">Certificate Not Found</h2>
             <button onClick={() => navigate('/')} className="bg-slate-900 text-white px-8 py-3 rounded-2xl font-black uppercase tracking-widest hover:bg-slate-800 transition-all">Back Home</button>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Navbar />
      
      <main className="flex-1 container mx-auto px-4 py-12 lg:px-8">
        <div className="flex justify-between items-center mb-8 no-print">
          <button onClick={() => navigate(-1)} className="p-3 bg-white rounded-2xl border border-slate-200 text-slate-400 hover:text-blue-600 transition-all shadow-sm"><ArrowLeft className="w-5 h-5" /></button>
          <div className="flex gap-2">
            <button onClick={handlePrint} className="flex items-center gap-2 bg-white text-slate-700 border border-slate-200 px-6 py-3 rounded-2xl font-black text-xs uppercase tracking-widest"><Printer className="w-5 h-5" /> Print</button>
          </div>
        </div>

        <div className="flex justify-center">
          <motion.div 
            ref={certificateRef}
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="w-full max-w-4xl aspect-[1.4/1] bg-white rounded-[3.5rem] shadow-2xl p-12 lg:p-20 relative overflow-hidden border-[24px] border-slate-50 flex flex-col items-center justify-between text-center"
          >
            <div className="relative z-10 w-full border-4 border-double border-slate-100 p-8 lg:p-12 lg:h-full flex flex-col justify-between">
              <div>
                <Award className="w-16 h-16 text-blue-600 mx-auto mb-6" />
                <h2 className="text-xs font-black text-slate-400 uppercase tracking-[0.5em] mb-4">Certificate of Completion</h2>
                <h3 className="text-3xl lg:text-5xl font-black text-slate-900 uppercase italic tracking-tighter mb-4 leading-none">Unknown Of Physics</h3>
              </div>

              <div className="space-y-6">
                 <p className="text-sm lg:text-lg text-slate-500 font-medium italic">This certifies that</p>
                 <h4 className="text-2xl lg:text-4xl font-black text-blue-600 underline underline-offset-8">{certificate.user_name || 'Student Name'}</h4>
                 <p className="text-sm lg:text-lg text-slate-500 font-medium italic">completed</p>
                 <h5 className="text-xl lg:text-2xl font-black text-slate-900 uppercase tracking-tight italic">{certificate.course_title}</h5>
              </div>

              <div className="w-full flex justify-between items-end mt-8">
                 <div className="text-left font-bold">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Issue Date</p>
                    <p className="text-sm">{new Date(certificate.issue_date).toLocaleDateString()}</p>
                 </div>
                 <div className="text-right font-bold">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Certificate ID</p>
                    <p className="text-xs font-mono">{certificate.certificate_id}</p>
                 </div>
              </div>
            </div>
          </motion.div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
