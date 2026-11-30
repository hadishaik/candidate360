export const APP_CONFIG_CATEGORIES = [
  { value: "QUALIFICATION", label: "Qualifications", description: "Highest qualifications and education levels used in candidate forms." },
  { value: "SPECIALIZATION", label: "Specialisations", description: "Education streams and specialisation names." },
  { value: "CERTIFICATION", label: "Additional certificates", description: "Professional certifications candidates may hold." },
  { value: "TARGET_ROLE", label: "Target job roles", description: "Career roles candidates want to pursue." },
  { value: "KEY_SKILL", label: "Key skills", description: "Reusable skills shown in candidate profiles." },
] as const;

export type AppConfigCategory = (typeof APP_CONFIG_CATEGORIES)[number]["value"];

export const DEFAULT_APP_OPTIONS: Record<AppConfigCategory, string[]> = {
  QUALIFICATION: ["SSC", "Intermediate", "Diploma", "B.Com", "BBA", "B.Sc", "BCA", "B.Tech", "BA", "MBA", "M.Com", "MCA", "M.Sc", "M.Tech"],
  SPECIALIZATION: ["Computer Science", "Information Technology", "Electronics", "Mechanical", "Civil", "Commerce", "Finance", "Accounting", "Human Resources", "Marketing", "Data Science"],
  CERTIFICATION: ["AWS Certified Cloud Practitioner", "Microsoft Azure Fundamentals (AZ-900)", "Google IT Support Professional", "Cisco CCNA", "MuleSoft Certified Developer", "Microsoft Office Specialist", "Tally Prime", "Data Analytics Certification"],
  TARGET_ROLE: ["Frontend Developer", "React Developer", "Next.js Developer", "Full Stack Developer", "Java Developer", "Python Developer", "MuleSoft Developer", "Data Analyst", "Business Analyst", "QA Engineer", "US Tax Associate", "AML Analyst", "HR Recruiter", "Technical Support Engineer", "Customer Support Executive"],
  KEY_SKILL: ["React.js", "Next.js", "TypeScript", "JavaScript", "HTML5", "CSS3", "Tailwind CSS", "Ant Design", "Node.js", "Java", "Spring Boot", "Python", "SQL", "MongoDB", "REST APIs", "MuleSoft", "Data Analysis", "Advanced Excel", "AML / KYC", "US Taxation", "Communication"],
};

export function isAppConfigCategory(value: string): value is AppConfigCategory {
  return APP_CONFIG_CATEGORIES.some((item) => item.value === value);
}

export function optionKey(value: string) {
  return value.normalize("NFKD").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100);
}
