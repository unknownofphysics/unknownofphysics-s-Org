import slidePhysicsStudio from '../assets/images/footer_slide_physics_studio_1796039842641.jpg';
import slideOpticsWave from '../assets/images/footer_slide_optics_wave_1796039842376.jpg';
import slideMechanicsHall from '../assets/images/footer_slide_mechanics_hall_1796039842911.jpg';
import type { GalleryImageItem } from './catalogSync';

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
