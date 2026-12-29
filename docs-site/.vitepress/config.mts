import { defineConfig } from "vitepress";

export default defineConfig({
  title: "Campus CMS v5.0.0",
  description: "Smart Complaint Management System & Campus Governance Platform Documentation",
  lastUpdated: true,
  themeConfig: {
    nav: [
      { text: "Home", link: "/" },
      { text: "User Guides", link: "/guides/student" },
      { text: "Admin Guide", link: "/guides/admin" },
      { text: "API Guide", link: "/api/" },
      { text: "Architecture", link: "/architecture/" },
      { text: "Runbooks", link: "/runbooks/" },
      { text: "FAQ", link: "/faq" },
    ],
    sidebar: [
      {
        text: "Role Guides",
        items: [
          { text: "Student & Faculty Guide", link: "/guides/student" },
          { text: "Coordinator, Warden & HOD Guide", link: "/guides/coordinator-hod" },
          { text: "Administrator & SRE Guide", link: "/guides/admin" },
        ],
      },
      {
        text: "Engineering & Operations",
        items: [
          { text: "REST, SSE, Socket.IO & Public API", link: "/api/" },
          { text: "System Architecture (Mermaid)", link: "/architecture/" },
          { text: "Production SRE Runbooks", link: "/runbooks/" },
          { text: "Frequently Asked Questions", link: "/faq" },
        ],
      },
    ],
    socialLinks: [
      { icon: "github", link: "https://github.com/adithyaNeuralLab/Complaint-Management-System-CMS-" },
    ],
  },
});
