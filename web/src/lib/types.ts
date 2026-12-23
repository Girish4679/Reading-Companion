export type Source = {
  id: string;
  title: string;
  author: string | null;
  type: "book" | "paper" | "article";
  created_at: string;
  current_page: number | null;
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
