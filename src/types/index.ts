export interface Author {
  id: string;
  name: string;
  slug: string;
  role: string;
  bio: string | null;
  avatar_url: string | null;
  social_links: Record<string, string>;
  credentials: string | null;
  created_at: string;
  updated_at: string;
}

export type ArticleCategory = 'NEWS' | 'INTERVIEWS' | 'ANALYSIS';
export type ArticleSection = 'haiti' | 'world' | 'interviews' | 'analysis' | 'history' | 'general';
export type ArticleStatus = 'published' | 'draft';

export interface Source {
  title: string;
  url: string;
  publisher?: string;
}

export interface Article {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: string;
  category: ArticleCategory;
  section: ArticleSection;
  subsection: string | null;
  status: ArticleStatus;
  tags: string[];
  language: string;
  cover_image: string | null;
  image_caption: string | null;
  image_credit: string | null;
  sources: Source[];
  author_id: string;
  is_featured: boolean;
  published_at: string;
  created_at: string;
  updated_at: string;
  author?: Author;
}

export interface Event {
  id: string;
  title: string;
  city: string;
  venue: string;
  event_date: string;
  category: string;
  status: ArticleStatus;
  description: string | null;
  cover_image: string | null;
  external_link: string | null;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  price: number;
  stock: number;
  images: string[];
  category: string;
  status: ArticleStatus;
  is_featured: boolean;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface PressStat {
  id: string;
  label: string;
  value: string;
  subtext: string | null;
  display_order: number;
  created_at: string;
  updated_at: string;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
  created_at: string;
  updated_at: string;
}

export interface ContactSubmission {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  category: string;
  created_at: string;
}

export interface JWTPayload {
  userId: string;
  email: string;
  role: string;
}

export interface PaginationParams {
  page: number;
  limit: number;
  offset: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
