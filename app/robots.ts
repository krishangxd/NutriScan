import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/api/'],
      },
    ],
    sitemap: 'https://nutriscan.brainsmiths.in/sitemap.xml',
    host: 'https://nutriscan.brainsmiths.in',
  };
}
