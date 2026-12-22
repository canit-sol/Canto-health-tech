export interface PageMetaConfig {
  title: string;
  description: string;
  image?: string;
  path?: string;
}

/**
 * Dynamically updates document title and Open Graph / Twitter meta tags.
 */
export function updatePageMeta({
  title,
  description,
  image = '/canto-tab-logo.png',
  path = '',
}: PageMetaConfig) {
  document.title = 'Canto Health';

  const setMeta = (attrName: 'name' | 'property', attrVal: string, content: string) => {
    let el = document.querySelector(`meta[${attrName}="${attrVal}"]`) as HTMLMetaElement | null;
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attrName, attrVal);
      document.head.appendChild(el);
    }
    el.content = content;
  };

  const currentUrl = typeof window !== 'undefined' ? `${window.location.origin}${path || window.location.pathname}` : '';

  // Standard SEO
  setMeta('name', 'description', description);

  // Open Graph
  setMeta('property', 'og:title', title);
  setMeta('property', 'og:description', description);
  setMeta('property', 'og:image', image.startsWith('http') ? image : `${typeof window !== 'undefined' ? window.location.origin : ''}${image}`);
  setMeta('property', 'og:type', 'website');
  if (currentUrl) {
    setMeta('property', 'og:url', currentUrl);
  }

  // Twitter Cards
  setMeta('name', 'twitter:card', 'summary_large_image');
  setMeta('name', 'twitter:title', title);
  setMeta('name', 'twitter:description', description);
  setMeta('name', 'twitter:image', image.startsWith('http') ? image : `${typeof window !== 'undefined' ? window.location.origin : ''}${image}`);
}
