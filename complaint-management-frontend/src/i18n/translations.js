export const TRANSLATIONS = {
  en: {
    appTitle: "Smart Complaint Management",
    appSubtitle: "Intelligent Campus Grievance Redressal & Support Platform",
    submitComplaint: "Submit Complaint",
    trackTicket: "Track Ticket",
    signIn: "Sign In",
    signOut: "Sign Out",
    theme: "Theme",
    languageLabel: "ಕನ್ನಡ",
    scopeAll: "Campus Overview",
    scopeMine: "My Dashboard",
    scopeDept: "Department Queue",
    tabs: {
      records: "Records Table",
      board: "Kanban Board",
      calendar: "Calendar",
      map: "Campus Map",
      analytics: "Analytics & Reports",
      kb: "Knowledge Base",
      ai: "AI Predictions",
      admin: "Admin Console",
    },
    stats: {
      total: "Total Complaints",
      pending: "Pending",
      inProgress: "In Progress",
      escalated: "Escalated",
      resolved: "Resolved",
      overdue: "SLA Overdue",
    },
    status: {
      Pending: "Pending",
      "In Progress": "In Progress",
      Escalated: "Escalated",
      Resolved: "Resolved",
    },
    priority: {
      High: "High",
      Medium: "Medium",
      Low: "Low",
    },
    categories: {
      Hostel: "Hostel",
      Transport: "Transport",
      Library: "Library",
      Canteen: "Canteen",
      Classroom: "Classroom",
      "IT & Wi-Fi": "IT & Wi-Fi",
      Administration: "Administration",
      "Safety & Ethics": "Safety & Ethics",
      Other: "Other",
    },
    roles: {
      Student: "Student",
      Faculty: "Faculty",
      "Department Coordinator": "Department Coordinator",
      HOD: "HOD",
      Administrator: "Administrator",
    },
  },
  kn: {
    appTitle: "ಸ್ಮಾರ್ಟ್ ದೂರು ನಿರ್ವಹಣಾ ವ್ಯವಸ್ಥೆ",
    appSubtitle: "ಬುದ್ಧಿವಂತ ಕ್ಯಾಂಪಸ್ ಕುಂದುಕೊರತೆ ಪರಿಹಾರ ಮತ್ತು ವಿದ್ಯಾರ್ಥಿ ಬೆಂಬಲ ವೇದಿಕೆ",
    submitComplaint: "ದೂರು ಸಲ್ಲಿಸಿ",
    trackTicket: "ಟಿಕೆಟ್ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ",
    signIn: "ಲಾಗಿನ್",
    signOut: "ಲಾಗ್ ಔಟ್",
    theme: "ಥೀಮ್",
    languageLabel: "English",
    scopeAll: "ಕ್ಯಾಂಪಸ್ ಅವಲೋಕನ",
    scopeMine: "ನನ್ನ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್",
    scopeDept: "ವಿಭಾಗದ ಸಾಲು",
    tabs: {
      records: "ದಾಖಲೆಗಳ ಪಟ್ಟಿ",
      board: "ಕಾನ್ಬನ್ ಬೋರ್ಡ್",
      calendar: "ಕ್ಯಾಲೆಂಡರ್",
      map: "ಕ್ಯಾಂಪಸ್ ನಕ್ಷೆ",
      analytics: "ವಿಶ್ಲೇಷಣೆ ಮತ್ತು ವರದಿ",
      kb: "ಜ್ಞಾನ ಕೋಶ (FAQ)",
      ai: "AI ಮುನ್ಸೂಚನೆ",
      admin: "ನಿರ್ವಾಹಕ ಕೇಂದ್ರ",
    },
    stats: {
      total: "ಒಟ್ಟು ದೂರುಗಳು",
      pending: "ಬಾಕಿ ಇರುವವು",
      inProgress: "ಪ್ರಗತಿಯಲ್ಲಿದೆ",
      escalated: "ಉನ್ನತೀಕರಿಸಲಾಗಿದೆ",
      resolved: "ಪರಿಹರಿಸಲಾಗಿದೆ",
      overdue: "SLA ಮೀರಿದೆ",
    },
    status: {
      Pending: "ಬಾಕಿ",
      "In Progress": "ಪ್ರಗತಿಯಲ್ಲಿದೆ",
      Escalated: "ಉನ್ನತೀಕರಿಸಲಾಗಿದೆ",
      Resolved: "ಪರಿಹರಿಸಲಾಗಿದೆ",
    },
    priority: {
      High: "ಹೆಚ್ಚು",
      Medium: "ಮಧ್ಯಮ",
      Low: "ಕಡಿಮೆ",
    },
    categories: {
      Hostel: "ಹಾಸ್ಟೆಲ್",
      Transport: "ಸಾರಿಗೆ",
      Library: "ಗ್ರಂಥಾಲಯ",
      Canteen: "ಕ್ಯಾಂಟೀನ್",
      Classroom: "ತರಗತಿ ಕೊಠಡಿ",
      "IT & Wi-Fi": "ಐಟಿ ಮತ್ತು ವೈ-ಫೈ",
      Administration: "ಆಡಳಿತ",
      "Safety & Ethics": "ಸುರಕ್ಷತೆ ಮತ್ತು ನೀತಿ",
      Other: "ಇತರೆ",
    },
    roles: {
      Student: "ವಿದ್ಯಾರ್ಥಿ",
      Faculty: "ಅಧ್ಯಾಪಕರು",
      "Department Coordinator": "ವಿಭಾಗ ಸಂಯೋಜಕರು",
      HOD: "ವಿಭಾಗದ ಮುಖ್ಯಸ್ಥರು (HOD)",
      Administrator: "ನಿರ್ವಾಹಕರು",
    },
  },
};

export function createTranslator(lang) {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.en;
  return (path, fallback = "") => {
    const parts = path.split(".");
    let cur = dict;
    for (const part of parts) {
      if (cur && Object.hasOwn(cur, part)) {
        cur = cur[part];
      } else {
        return fallback || path;
      }
    }
    return cur;
  };
}
