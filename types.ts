export interface CSVRow {
  [key: string]: string | undefined;
}

export enum ProcessingStatus {
  IDLE = 'IDLE',
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}

export interface EnrichedData {
  Division: string;
  District: string;
  CityCorporation: string;
  SubDistrict: string;
  WardUnion: string;
}

export interface ProcessedRow extends CSVRow {
  _status: ProcessingStatus;
  _error?: string;
  // Enriched fields
  "Enriched Division"?: string;
  "Enriched District"?: string;
  "Enriched City Corp"?: string;
  "Enriched Sub-district"?: string;
  "Enriched Ward/Union"?: string;
}

export interface ProcessingStats {
  total: number;
  processed: number;
  successful: number;
  failed: number;
}
