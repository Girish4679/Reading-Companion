export type Source = {
  id: string;
  title: string;
  author: string | null;
  type: "book" | "paper" | "article";
  url: string | null;
  version: string | null;
  created_at: string;
  current_page: number | null;
};

export type Section = {
  key: string;
  parent: string | null;
  title: string;
  start_page: number | null;
  end_page: number | null;
  read: boolean;
};

export type LogEntry = { id: string; source_id: string; page: number; created_at: string };

export type Note = {
  id: string;
  source_id: string;
  page: number | null;
  body: string;
  confusing: boolean;
  created_at: string;
  updated_at: string;
};
