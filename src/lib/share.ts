// Share intent URLs point at the final host: twitter.com/intent answers 301 to x.com,
// and a link that redirects is flagged by site audits on every post that carries it.
export const shareOnXUrl = (title: string, url: string): string =>
  `https://x.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`;

export const shareOnLinkedInUrl = (url: string): string =>
  `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`;
