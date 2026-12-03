import React from 'react';
import { X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import CheckoutCard from './CheckoutCard';

interface PaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  course: {
    id: string;
    title: string;
    price: string;
    accessDurationDays?: number | null;
  };
  onSuccess?: () => void;
}

export default function PaymentModal({
  isOpen,
  onClose,
  course,
  onSuccess,
}: PaymentModalProps) {
  const navigate = useNavigate();

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-start sm:items-center justify-center p-4 py-8 overflow-y-auto">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
        />
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          className="relative w-full max-w-lg my-auto z-10"
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout"
            className="absolute -top-3 -right-3 z-20 w-10 h-10 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white rounded-full shadow-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          <CheckoutCard
            course={course}
            onAlreadyEnrolled={(slug) => {
              onClose();
              navigate(`/dashboard/courses/${slug}`);
            }}
            onEnrolledSuccess={(slug) => {
              onClose();
              if (onSuccess) {
                onSuccess();
              } else {
                navigate(`/dashboard/courses/${slug}`);
              }
            }}
          />
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
