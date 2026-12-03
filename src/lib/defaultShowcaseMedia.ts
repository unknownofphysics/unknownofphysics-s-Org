import slidePhysicsStudio from '../assets/images/footer_slide_physics_studio_1796039842641.jpg';
import slideOpticsWave from '../assets/images/footer_slide_optics_wave_1796039842376.jpg';
import slideMechanicsHall from '../assets/images/footer_slide_mechanics_hall_1796039842911.jpg';
import type { FooterSlideItem, GalleryImageItem } from './catalogSync';

export const DEFAULT_FOOTER_CAROUSEL_SLIDES: FooterSlideItem[] = [
  {
    id: 'default-footer-studio',
    imageUrl: slidePhysicsStudio,
    title: 'Unknown Of Physics · Live Science Studio & Visual Lab',
    subtitle: 'কনসেপ্ট-ফার্স্ট ক্লাস, লেকচার নোট ও ভিজ্যুয়াল এক্সপেরিমেন্ট',
    linkUrl: '/courses',
  },
  {
    id: 'default-footer-optics',
    imageUrl: slideOpticsWave,
    title: 'Precision Science & Mathematical Problem Solving',
    subtitle: 'SSC ও HSC বিজ্ঞান বিভাগের প্রতিটি অধ্যায়ের গভীর বিশ্লেষণ',
    linkUrl: '/courses',
  },
  {
    id: 'default-footer-hall',
    imageUrl: slideMechanicsHall,
    title: 'Dedicated Study Room & Live Merit Examinations',
    subtitle: 'ডেইলি রুটিন টাইমার, ক্লাস নোট PDF এবং ২০০+ MCQ লাইভ পরীক্ষা',
    linkUrl: '/study-room',
  },
];

export const DEFAULT_GALLERY_FALLBACK_SLIDES: GalleryImageItem[] = [
  {
    id: 'default-gal-1',
    url: slidePhysicsStudio,
    caption: 'Science Concept Studio & Visual Lab Demonstration',
  },
  {
    id: 'default-gal-2',
    url: slideOpticsWave,
    caption: 'Analytical Science & Problem Solving Session',
  },
  {
    id: 'default-gal-3',
    url: slideMechanicsHall,
    caption: 'Focused Academic Study Hall & Mentorship',
  },
];
