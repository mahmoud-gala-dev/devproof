import type { ScanResult } from '@devproof/tour-scanner';

/** The part of a scan the generator reads: routes, titles, headings, elements. */
export type ScanEvidence = Pick<ScanResult, 'baseUrl' | 'pages'>;

export interface ReducedElement {
  name: string;
  role: string | null;
  tag: string;
  selector: string;
  stability: string;
}

export interface ReducedPage {
  path: string;
  title: string;
  headings: string[];
  elements: ReducedElement[];
}

export interface ReducedScan {
  baseUrl: string;
  pageCount: number;
  pages: ReducedPage[];
  trimmed: boolean;
}

export const MAX_PAGES = 60;
export const MAX_ELEMENTS_PER_PAGE = 40;

/**
 * What the model is allowed to see: routes, titles, headings, accessible names,
 * roles and the selectors it must reuse. No HTML, no screenshots and no form
 * values, because every one of those is a way to leak what the scan removed.
 */
export function reduceScan(scan: ScanEvidence): ReducedScan {
  let trimmed = scan.pages.length > MAX_PAGES;
  const pages = scan.pages.slice(0, MAX_PAGES).map((page) => {
    const elements = page.elements.slice(0, MAX_ELEMENTS_PER_PAGE);
    if (page.elements.length > MAX_ELEMENTS_PER_PAGE) trimmed = true;
    return {
      path: page.path,
      title: page.title,
      headings: page.headings.slice(0, 6),
      elements: elements.map((element) => ({
        name: element.name,
        role: element.role,
        tag: element.tag,
        selector: element.selector.selector,
        stability: element.stability,
      })),
    };
  });
  return { baseUrl: scan.baseUrl, pageCount: pages.length, pages, trimmed };
}
