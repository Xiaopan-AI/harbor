import type { ReactNode } from 'react';

export type Source = { label: string; url: string };
/** One line of the "at a glance" table. */
export type Row = { label: string; harbor: ReactNode; them: ReactNode };

export type Article = {
  slug: string;
  /** The competitor's name as written in headings and tables. */
  competitor: string;
  /** Page title and H1. */
  title: string;
  /** Meta description and the line under the H1; about 150 characters. */
  description: string;
  /** ISO dates. `checked` is when the competitor's prices and terms were last verified. */
  published: string;
  updated: string;
  checked: string;
  rows: Row[];
  chooseThem: string[];
  chooseHarbor: string[];
  body: ReactNode;
  sources: Source[];
};
