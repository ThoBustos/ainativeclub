import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/portal", "/auth", "/not-a-member", "/login", "/admin", "/api/"],
    },
    sitemap: "https://www.ainativeclub.com/sitemap.xml",
  };
}
