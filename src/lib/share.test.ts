import { describe, expect, it } from 'vitest';
import { shareOnLinkedInUrl, shareOnXUrl } from './share';

const POST = 'https://dawidrylko.com/ai-w-chrome/';

describe('shareOnXUrl', () => {
  it('targets x.com directly instead of the redirecting twitter.com host', () => {
    const url = new URL(shareOnXUrl('AI w Chrome', POST));
    expect(url.host).toBe('x.com');
    expect(url.pathname).toBe('/intent/tweet');
  });

  it('encodes the title and the post URL as query parameters', () => {
    const url = new URL(shareOnXUrl('Angular 2 - HTTP & @angular/http', POST));
    expect(url.searchParams.get('text')).toBe('Angular 2 - HTTP & @angular/http');
    expect(url.searchParams.get('url')).toBe(POST);
  });
});

describe('shareOnLinkedInUrl', () => {
  it('passes the post URL to the share-offsite endpoint', () => {
    const url = new URL(shareOnLinkedInUrl(POST));
    expect(url.origin + url.pathname).toBe('https://www.linkedin.com/sharing/share-offsite/');
    expect(url.searchParams.get('url')).toBe(POST);
  });
});
