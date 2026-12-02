/**
 * Supabase database types for the Samsung Wholesale Platform.
 * These mirror the table definitions in supabase/migrations/001_initial_schema.sql.
 */

export type DeviceStatus = 'Active' | 'Low Stock' | 'Out of Stock' | 'Archived'
export type DeviceGrade = 'A' | 'B' | 'C' | 'Refurbished'

export interface Device {
  id: string
  model: string
  storage_capacity: string
  series: string
  grade: DeviceGrade
  batch_id: string | null
  quantity_available: number
  quantity_reserved: number
  price_ngn: number
  image_urls: string[]
  video_url: string | null
  status: DeviceStatus
  created_at: string
  updated_at: string
}

export type ArticleStatus =
  | 'Draft'
  | 'Generating'
  | 'Quality Review'
  | 'Needs Review'
  | 'Scheduled'
  | 'Published'
  | 'Needs Refresh'
  | 'Archived'

export interface Article {
  id: string
  slug: string
  title: string
  category: string
  excerpt: string
  body_md: string
  meta_description: string | null
  estimated_read_time_min: number | null
  featured_image_url: string | null
  author: string
  status: ArticleStatus
  topic_id: string | null
  quality_score: number | null
  quality_checks: Record<string, unknown> | null
  scheduled_at: string | null
  published_at: string | null
  refresh_flagged_at: string | null
  created_at: string
  updated_at: string
}
