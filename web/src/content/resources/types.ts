import type { ReactNode } from 'react';

export type Source = { label: string; url: string };
/** Monthly storage cost at one size: `gb` is the amount stored, `them` the competitor's price as text. */
export type Cost = { gb: number; them: string };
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
  /** Monthly cost at 100 GB, 500 GB, 1 TB and 2 TB; harbr.one's side is computed. */
  costs: Cost[];
  /** What the competitor's figures include and leave out, in one or two sentences. */
  costNote: string;
  chooseThem: string[];
  chooseHarbor: string[];
  body: ReactNode;
  sources: Source[];
};
