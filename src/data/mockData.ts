import mechanicsImg from '../assets/images/course_physics_mechanics_1795857876264.jpg';
import opticsImg from '../assets/images/course_physics_optics_1795857876283.jpg';
import medicalImg from '../assets/images/course_medical_physics_1795857876443.jpg';

export const MOCK_COURSES = [
  {
    id: 'ct-1',
    title: 'HSC Science - First Paper',
    category: 'SCIENCE',
    duration: '৪৫ ঘণ্টা',
    price: '৪০০০',
    color: 'blue',
    imageUrl: mechanicsImg,
    description: 'Complete conceptual & mathematical mastery of HSC Science First Paper with real-world problem solving.'
  },
  {
    id: 'ct-2',
    title: 'HSC Science - Second Paper',
    category: 'SCIENCE',
    duration: '৫০ ঘণ্টা',
    price: '৪৫০০',
    color: 'purple',
    imageUrl: opticsImg,
    description: 'Master core scientific principles, analytical theory, and numerical problem solving with structured board & admission lectures.'
  },
  {
    id: 'ct-3',
    title: 'Medical Science Special',
    category: 'ADMISSION',
    duration: '২৫ ঘণ্টা',
    price: '৩০০০',
    color: 'green',
    imageUrl: medicalImg,
    description: 'High-yield concepts, shortcuts, and MCQ strategies tailored for medical admission aspirants.'
  }
];

export const MOCK_CHAPTERS = [
  { id: 'ch-1', course_id: 'ct-1', title: 'অধ্যায় ১: মৌলিক ধারণা', order_index: 0 },
  { id: 'ch-2', course_id: 'ct-1', title: 'অধ্যায় ২: গাণিতিক বিশ্লেষণ', order_index: 1 },
  { id: 'ch-3', course_id: 'ct-1', title: 'অধ্যায় ৩: প্রয়োগ ও অনুশীলন', order_index: 2 }
];

export const MOCK_LESSONS = [
  { id: 'ls-1', chapter_id: 'ch-1', course_id: 'ct-1', title: 'পরিচয় ও গুরুত্ব', video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', duration: '১০:০০', order_index: 0 },
  { id: 'ls-2', chapter_id: 'ch-2', course_id: 'ct-1', title: 'মৌলিক সূত্র ও ব্যাখ্যা', video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', duration: '১৫:৩০', order_index: 0 },
  { id: 'ls-3', chapter_id: 'ch-2', course_id: 'ct-1', title: 'সৃজনশীল ও MCQ সমাধান', video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', duration: '২০:০০', order_index: 1 }
];

export const MOCK_MENTORS = [
  {
    id: 'm-1',
    name: 'Lead Science Instructor',
    role: 'Academic Lead & Science Mentor',
    bio: 'Passionate about unveiling the mysteries of science through intuitive, visual education.',
    imageUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=ScienceMentor',
    specialties: ['Academic Science', 'Analytical Problem Solving', 'Admission Prep'],
    affiliation: 'Unknown Of Physics'
  }
];
