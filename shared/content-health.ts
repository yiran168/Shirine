import type { PublicationReport } from "./publication-check";

export interface HealthRow {
  id: number;
  title: string;
  updatedAt: number;
  questions: number;
  duplicate: number | null;
  public: boolean;
}
export interface HealthDetail {
  id: number;
  revision: string;
  check: PublicationReport;
  draft: boolean;
  remote: string[];
  questions: string[];
  excerpt: string;
  origin: string;
  model: string;
  consent: string;
}
export interface HealthProposal {
  notes: string[];
  supplement: string;
}
export const ageChoices = [90, 180, 365] as const;
