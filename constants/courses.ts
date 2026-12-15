
export const FACULTY = {
  COMMERCE_MANAGEMENT: 'Faculty of Commerce and Management',
  HOTEL_TOURISM_MANAGEMENT: 'Faculty of Hotel and Tourism Management',
  ALLIED_HEALTH_SCIENCES: 'Faculty of Allied Health Sciences',
  AGRICULTURAL_SCIENCES: 'Faculty of Agricultural Sciences',
  APPLIED_BASIC_SCIENCES: 'Faculty of Applied and Basic Sciences',
  DESIGN: 'Faculty of Design',
  MASS_COMMUNICATIONS_MEDIA: 'Faculty of Mass Communications and Media Technology',
  BEHAVIOURAL_SCIENCES: 'Faculty of Behavioural Sciences',
  LAW: 'Faculty of Law',
  EDUCATION: 'Faculty of Education',
  DENTAL_SCIENCES: 'Faculty of Dental Sciences',
  NATUROPATHY_YOGIC: 'Faculty of Naturopathy and Yogic Sciences',
  INDIAN_MEDICAL_SCIENCES: 'Faculty of Indian Medical Sciences',
  NURSING: 'Faculty of Nursing',
  PHARMACY: 'SGT College Of Pharmacy',
  PHYSIOTHERAPY: 'Faculty of Physiotherapy',
  MEDICAL_HEALTH_SCIENCES: 'Faculty of Medical Health Sciences',
  ENGINEERING_TECHNOLOGY: 'Faculty of Engineering Technology',
  HUMANITIES_LIBERAL_ARTS: 'Faculty of Humanities Social Sciences, and Liberal Arts',
};

/** Stored course values vary (key, FACULTY_OF_key, or full name). */
export function facultyLabel(course?: string | null): string | null {
  if (!course) return null;
  const key = course.replace(/^FACULTY_OF_/, '').toUpperCase();
  if (key in FACULTY) return FACULTY[key as keyof typeof FACULTY];
  const byName = Object.values(FACULTY).find(
    (name) => name.toLowerCase() === course.toLowerCase(),
  );
  if (byName) return byName;
  const words = course.replace(/_/g, ' ').trim().toLowerCase();
  return words ? words.replace(/\b\w/g, (c) => c.toUpperCase()) : null;
}
