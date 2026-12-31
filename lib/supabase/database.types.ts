export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      allowed_emails: {
        Row: {
          added_at: string
          email: string
          note: string | null
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          email: string
          note?: string | null
        }
        Update: {
          added_at?: string
          email?: string
          note?: string | null
        }
        Relationships: []
      }
      barcode_cache: {
        Row: {
          authors: string | null
          barcode: string
          cover_checked_at: string | null
          cover_url: string | null
          created_by: string | null
          issue_number: string | null
          page_count: number | null
          published_date: string | null
          publisher: string | null
          resolved_at: string
          series_external_id: string | null
          series_external_source: string | null
          series_name: string | null
          source: Database["public"]["Enums"]["metadata_source"]
          source_id: string | null
          title: string | null
        }
        ComputedFields: never
        Insert: {
          authors?: string | null
          barcode: string
          cover_checked_at?: string | null
          cover_url?: string | null
          created_by?: string | null
          issue_number?: string | null
          page_count?: number | null
          published_date?: string | null
          publisher?: string | null
          resolved_at?: string
          series_external_id?: string | null
          series_external_source?: string | null
          series_name?: string | null
          source: Database["public"]["Enums"]["metadata_source"]
          source_id?: string | null
          title?: string | null
        }
        Update: {
          authors?: string | null
          barcode?: string
          cover_checked_at?: string | null
          cover_url?: string | null
          created_by?: string | null
          issue_number?: string | null
          page_count?: number | null
          published_date?: string | null
          publisher?: string | null
          resolved_at?: string
          series_external_id?: string | null
          series_external_source?: string | null
          series_name?: string | null
          source?: Database["public"]["Enums"]["metadata_source"]
          source_id?: string | null
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "barcode_cache_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      barcode_misses: {
        Row: {
          barcode: string
          cover_url: string | null
          last_checked_at: string
        }
        ComputedFields: never
        Insert: {
          barcode: string
          cover_url?: string | null
          last_checked_at?: string
        }
        Update: {
          barcode?: string
          cover_url?: string | null
          last_checked_at?: string
        }
        Relationships: []
      }
      books: {
        Row: {
          authors: string | null
          barcode_prefix: string | null
          barcode_raw: string | null
          barcode_type: Database["public"]["Enums"]["barcode_type"] | null
          category: Database["public"]["Enums"]["book_category"]
          cover_chosen_at: string | null
          cover_repair_attempted_at: string | null
          cover_url: string | null
          created_at: string
          deleted_at: string | null
          id: string
          isbn: string | null
          issue_number: string | null
          metadata_source: Database["public"]["Enums"]["metadata_source"]
          metadata_source_id: string | null
          page_count: number | null
          published_date: string | null
          publisher: string | null
          series_id: string | null
          series_name: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          authors?: string | null
          barcode_prefix?: string | null
          barcode_raw?: string | null
          barcode_type?: Database["public"]["Enums"]["barcode_type"] | null
          category: Database["public"]["Enums"]["book_category"]
          cover_chosen_at?: string | null
          cover_repair_attempted_at?: string | null
          cover_url?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          isbn?: string | null
          issue_number?: string | null
          metadata_source?: Database["public"]["Enums"]["metadata_source"]
          metadata_source_id?: string | null
          page_count?: number | null
          published_date?: string | null
          publisher?: string | null
          series_id?: string | null
          series_name?: string | null
          title: string
          user_id: string
        }
        Update: {
          authors?: string | null
          barcode_prefix?: string | null
          barcode_raw?: string | null
          barcode_type?: Database["public"]["Enums"]["barcode_type"] | null
          category?: Database["public"]["Enums"]["book_category"]
          cover_chosen_at?: string | null
          cover_repair_attempted_at?: string | null
          cover_url?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          isbn?: string | null
          issue_number?: string | null
          metadata_source?: Database["public"]["Enums"]["metadata_source"]
          metadata_source_id?: string | null
          page_count?: number | null
          published_date?: string | null
          publisher?: string | null
          series_id?: string | null
          series_name?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "books_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "series"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "books_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      cover_contributions: {
        Row: {
          barcode: string
          cover_url: string
          created_at: string
          deleted_at: string | null
          id: string
          source_cover_url: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          barcode: string
          cover_url: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          source_cover_url: string
          user_id: string
        }
        Update: {
          barcode?: string
          cover_url?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          source_cover_url?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cover_contributions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      friendships: {
        Row: {
          accepted_at: string | null
          created_at: string
          id: string
          requester_id: string
          status: string
          user_high: string
          user_low: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          id?: string
          requester_id: string
          status?: string
          user_high: string
          user_low: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          id?: string
          requester_id?: string
          status?: string
          user_high?: string
          user_low?: string
        }
        Relationships: [
          {
            foreignKeyName: "friendships_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "friendships_user_high_fkey"
            columns: ["user_high"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "friendships_user_low_fkey"
            columns: ["user_low"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      gcd_imports: {
        Row: {
          dump_date: string
          id: number
          issue_count: number
          loaded_at: string
          max_gcd_id: number
          series_count: number
        }
        ComputedFields: never
        Insert: {
          dump_date: string
          id?: never
          issue_count: number
          loaded_at?: string
          max_gcd_id: number
          series_count: number
        }
        Update: {
          dump_date?: string
          id?: never
          issue_count?: number
          loaded_at?: string
          max_gcd_id?: number
          series_count?: number
        }
        Relationships: []
      }
      gcd_issues: {
        Row: {
          barcode: string | null
          barcode_prefix: string | null
          gcd_id: number
          id: number
          isbn: string | null
          key_date: string | null
          number: string | null
          on_sale_date: string | null
          page_count: number | null
          series_id: number | null
          title: string | null
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          barcode_prefix?: string | null
          gcd_id: number
          id?: never
          isbn?: string | null
          key_date?: string | null
          number?: string | null
          on_sale_date?: string | null
          page_count?: number | null
          series_id?: number | null
          title?: string | null
        }
        Update: {
          barcode?: string | null
          barcode_prefix?: string | null
          gcd_id?: number
          id?: never
          isbn?: string | null
          key_date?: string | null
          number?: string | null
          on_sale_date?: string | null
          page_count?: number | null
          series_id?: number | null
          title?: string | null
        }
        Relationships: []
      }
      gcd_series: {
        Row: {
          format: string | null
          id: number
          is_current: boolean | null
          issue_count: number | null
          language_id: number | null
          last_number: number | null
          live_checked_at: string | null
          name: string | null
          publisher: string | null
          year_began: number | null
          year_ended: number | null
        }
        ComputedFields: never
        Insert: {
          format?: string | null
          id: number
          is_current?: boolean | null
          issue_count?: number | null
          language_id?: number | null
          last_number?: number | null
          live_checked_at?: string | null
          name?: string | null
          publisher?: string | null
          year_began?: number | null
          year_ended?: number | null
        }
        Update: {
          format?: string | null
          id?: number
          is_current?: boolean | null
          issue_count?: number | null
          language_id?: number | null
          last_number?: number | null
          live_checked_at?: string | null
          name?: string | null
          publisher?: string | null
          year_began?: number | null
          year_ended?: number | null
        }
        Relationships: []
      }
      global_action_quotas: {
        Row: {
          action_count: number
          kind: string
          window_started_at: string
        }
        ComputedFields: never
        Insert: {
          action_count: number
          kind: string
          window_started_at: string
        }
        Update: {
          action_count?: number
          kind?: string
          window_started_at?: string
        }
        Relationships: []
      }
      loans: {
        Row: {
          book_id: string
          borrowed_at: string | null
          created_at: string
          deleted_at: string | null
          due_at: string | null
          end_reason: Database["public"]["Enums"]["loan_end_reason"] | null
          ended_at: string | null
          id: string
          lender_kind: Database["public"]["Enums"]["loan_lender_kind"] | null
          lender_name: string | null
          reading_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          book_id: string
          borrowed_at?: string | null
          created_at?: string
          deleted_at?: string | null
          due_at?: string | null
          end_reason?: Database["public"]["Enums"]["loan_end_reason"] | null
          ended_at?: string | null
          id?: string
          lender_kind?: Database["public"]["Enums"]["loan_lender_kind"] | null
          lender_name?: string | null
          reading_id?: string | null
          user_id: string
        }
        Update: {
          book_id?: string
          borrowed_at?: string | null
          created_at?: string
          deleted_at?: string | null
          due_at?: string | null
          end_reason?: Database["public"]["Enums"]["loan_end_reason"] | null
          ended_at?: string | null
          id?: string
          lender_kind?: Database["public"]["Enums"]["loan_lender_kind"] | null
          lender_name?: string | null
          reading_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "loans_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["book_id"]
          },
          {
            foreignKeyName: "loans_reading_id_fkey"
            columns: ["reading_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_reading_id_fkey"
            columns: ["reading_id"]
            isOneToOne: false
            referencedRelation: "readings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loans_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      lookup_rate_limits: {
        Row: {
          kind: string
          lookup_count: number
          user_id: string
          window_started_at: string
        }
        ComputedFields: never
        Insert: {
          kind?: string
          lookup_count: number
          user_id: string
          window_started_at: string
        }
        Update: {
          kind?: string
          lookup_count?: number
          user_id?: string
          window_started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lookup_rate_limits_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      monthly_objectives: {
        Row: {
          created_at: string
          id: string
          month: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          month: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          month?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "monthly_objectives_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      monthly_picks: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["pick_kind"]
          month: string
          reading_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          kind: Database["public"]["Enums"]["pick_kind"]
          month: string
          reading_id: string
          user_id: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["pick_kind"]
          month?: string
          reading_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "monthly_picks_reading_id_fkey"
            columns: ["reading_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "monthly_picks_reading_id_fkey"
            columns: ["reading_id"]
            isOneToOne: false
            referencedRelation: "readings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "monthly_picks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      monthly_reports: {
        Row: {
          computed_at: string
          fact_version: number
          month: string
          report: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          computed_at?: string
          fact_version: number
          month: string
          report: NonNullable<Json>
          user_id: string
        }
        Update: {
          computed_at?: string
          fact_version?: number
          month?: string
          report?: NonNullable<Json>
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "monthly_reports_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      monthly_reveals: {
        Row: {
          month: string
          revealed_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          month: string
          revealed_at?: string
          user_id: string
        }
        Update: {
          month?: string
          revealed_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "monthly_reveals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      objective_targets: {
        Row: {
          category: Database["public"]["Enums"]["book_category"]
          id: string
          objective_id: string
          target_count: number
        }
        ComputedFields: never
        Insert: {
          category: Database["public"]["Enums"]["book_category"]
          id?: string
          objective_id: string
          target_count: number
        }
        Update: {
          category?: Database["public"]["Enums"]["book_category"]
          id?: string
          objective_id?: string
          target_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "objective_targets_objective_id_fkey"
            columns: ["objective_id"]
            isOneToOne: false
            referencedRelation: "monthly_objectives"
            referencedColumns: ["id"]
          },
        ]
      }
      ownerships: {
        Row: {
          book_id: string
          created_at: string
          declared_at: string
          deleted_at: string | null
          disposed_at: string | null
          id: string
          owned_since: string | null
          reopened_after: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          book_id: string
          created_at?: string
          declared_at?: string
          deleted_at?: string | null
          disposed_at?: string | null
          id?: string
          owned_since?: string | null
          reopened_after?: string | null
          user_id: string
        }
        Update: {
          book_id?: string
          created_at?: string
          declared_at?: string
          deleted_at?: string | null
          disposed_at?: string | null
          id?: string
          owned_since?: string | null
          reopened_after?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ownerships_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ownerships_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["book_id"]
          },
          {
            foreignKeyName: "ownerships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          circle_joined_at: string | null
          created_at: string
          display_name: string
          display_name_confirmed_at: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          circle_joined_at?: string | null
          created_at?: string
          display_name: string
          display_name_confirmed_at?: string | null
          id: string
        }
        Update: {
          avatar_url?: string | null
          circle_joined_at?: string | null
          created_at?: string
          display_name?: string
          display_name_confirmed_at?: string | null
          id?: string
        }
        Relationships: []
      }
      purchases: {
        Row: {
          book_id: string
          created_at: string
          deleted_at: string | null
          id: string
          purchased_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          book_id: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          purchased_at: string
          user_id: string
        }
        Update: {
          book_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          purchased_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchases_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchases_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["book_id"]
          },
          {
            foreignKeyName: "purchases_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reading_events: {
        Row: {
          id: number
          occurred_at: string | null
          reading_id: string
          status: Database["public"]["Enums"]["reading_status"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: never
          occurred_at?: string | null
          reading_id: string
          status: Database["public"]["Enums"]["reading_status"]
          user_id: string
        }
        Update: {
          id?: never
          occurred_at?: string | null
          reading_id?: string
          status?: Database["public"]["Enums"]["reading_status"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reading_events_reading_id_fkey"
            columns: ["reading_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reading_events_reading_id_fkey"
            columns: ["reading_id"]
            isOneToOne: false
            referencedRelation: "readings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reading_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      readings: {
        Row: {
          book_id: string
          comment: string | null
          created_at: string
          deleted_at: string | null
          finished_at: string | null
          id: string
          rating: number | null
          started_at: string | null
          status: Database["public"]["Enums"]["reading_status"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          book_id: string
          comment?: string | null
          created_at?: string
          deleted_at?: string | null
          finished_at?: string | null
          id?: string
          rating?: number | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["reading_status"]
          user_id: string
        }
        Update: {
          book_id?: string
          comment?: string | null
          created_at?: string
          deleted_at?: string | null
          finished_at?: string | null
          id?: string
          rating?: number | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["reading_status"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "readings_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "readings_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["book_id"]
          },
          {
            foreignKeyName: "readings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      scan_inbox: {
        Row: {
          barcode_raw: string | null
          barcode_type: string | null
          borrowed_at: string | null
          completed_at: string | null
          cover_url: string | null
          created_at: string
          deleted_at: string | null
          due_at: string | null
          finished_at: string | null
          id: string
          intent: Database["public"]["Enums"]["scan_intent"]
          lender_kind: Database["public"]["Enums"]["loan_lender_kind"] | null
          lender_name: string | null
          owned_since: string | null
          resolved_metadata: Json | null
          status: Database["public"]["Enums"]["scan_inbox_status"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          barcode_raw?: string | null
          barcode_type?: string | null
          borrowed_at?: string | null
          completed_at?: string | null
          cover_url?: string | null
          created_at?: string
          deleted_at?: string | null
          due_at?: string | null
          finished_at?: string | null
          id?: string
          intent: Database["public"]["Enums"]["scan_intent"]
          lender_kind?: Database["public"]["Enums"]["loan_lender_kind"] | null
          lender_name?: string | null
          owned_since?: string | null
          resolved_metadata?: Json | null
          status?: Database["public"]["Enums"]["scan_inbox_status"]
          user_id: string
        }
        Update: {
          barcode_raw?: string | null
          barcode_type?: string | null
          borrowed_at?: string | null
          completed_at?: string | null
          cover_url?: string | null
          created_at?: string
          deleted_at?: string | null
          due_at?: string | null
          finished_at?: string | null
          id?: string
          intent?: Database["public"]["Enums"]["scan_intent"]
          lender_kind?: Database["public"]["Enums"]["loan_lender_kind"] | null
          lender_name?: string | null
          owned_since?: string | null
          resolved_metadata?: Json | null
          status?: Database["public"]["Enums"]["scan_inbox_status"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scan_inbox_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      series: {
        Row: {
          anilist_searched_at: string | null
          category: Database["public"]["Enums"]["book_category"]
          created_at: string
          created_by: string | null
          fact_confirmed_at: string | null
          fact_confirmed_by: string | null
          fact_declared_at: string | null
          fact_declared_by: string | null
          fact_locked_at: string | null
          fact_source: string
          human_declared_at: string | null
          human_declared_by: string | null
          human_is_ongoing: boolean | null
          human_total_volumes: number | null
          id: string
          is_ongoing: boolean
          name: string
          name_normalized: string
          total_volumes: number | null
        }
        ComputedFields: never
        Insert: {
          anilist_searched_at?: string | null
          category: Database["public"]["Enums"]["book_category"]
          created_at?: string
          created_by?: string | null
          fact_confirmed_at?: string | null
          fact_confirmed_by?: string | null
          fact_declared_at?: string | null
          fact_declared_by?: string | null
          fact_locked_at?: string | null
          fact_source?: string
          human_declared_at?: string | null
          human_declared_by?: string | null
          human_is_ongoing?: boolean | null
          human_total_volumes?: number | null
          id?: string
          is_ongoing?: boolean
          name: string
          name_normalized: string
          total_volumes?: number | null
        }
        Update: {
          anilist_searched_at?: string | null
          category?: Database["public"]["Enums"]["book_category"]
          created_at?: string
          created_by?: string | null
          fact_confirmed_at?: string | null
          fact_confirmed_by?: string | null
          fact_declared_at?: string | null
          fact_declared_by?: string | null
          fact_locked_at?: string | null
          fact_source?: string
          human_declared_at?: string | null
          human_declared_by?: string | null
          human_is_ongoing?: boolean | null
          human_total_volumes?: number | null
          id?: string
          is_ongoing?: boolean
          name?: string
          name_normalized?: string
          total_volumes?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "series_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "series_fact_declared_by_fkey"
            columns: ["fact_declared_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "series_human_declared_by_fkey"
            columns: ["human_declared_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      series_events: {
        Row: {
          created_at: string
          id: string
          is_ongoing: boolean | null
          kind: string
          merged_series_id: string | null
          new_name: string | null
          old_name: string | null
          previous_is_ongoing: boolean | null
          previous_total_volumes: number | null
          series_id: string
          source: string | null
          total_volumes: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_ongoing?: boolean | null
          kind: string
          merged_series_id?: string | null
          new_name?: string | null
          old_name?: string | null
          previous_is_ongoing?: boolean | null
          previous_total_volumes?: number | null
          series_id: string
          source?: string | null
          total_volumes?: number | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          is_ongoing?: boolean | null
          kind?: string
          merged_series_id?: string | null
          new_name?: string | null
          old_name?: string | null
          previous_is_ongoing?: boolean | null
          previous_total_volumes?: number | null
          series_id?: string
          source?: string | null
          total_volumes?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "series_events_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "series"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "series_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      series_external_ids: {
        Row: {
          created_at: string
          external_id: string
          known_max: number | null
          known_max_checked_at: string | null
          known_max_label: string | null
          series_id: string
          source: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          external_id: string
          known_max?: number | null
          known_max_checked_at?: string | null
          known_max_label?: string | null
          series_id: string
          source: string
        }
        Update: {
          created_at?: string
          external_id?: string
          known_max?: number | null
          known_max_checked_at?: string | null
          known_max_label?: string | null
          series_id?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "series_external_ids_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "series"
            referencedColumns: ["id"]
          },
        ]
      }
      user_fact_versions: {
        Row: {
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          user_id: string
          version?: number
        }
        Update: {
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "user_fact_versions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      wishlist_items: {
        Row: {
          book_id: string
          close_reason:
            | Database["public"]["Enums"]["wishlist_close_reason"]
            | null
          closed_at: string | null
          created_at: string
          deleted_at: string | null
          id: string
          origin: Database["public"]["Enums"]["wishlist_origin"]
          purchase_id: string | null
          user_id: string
          wished_at: string
        }
        ComputedFields: never
        Insert: {
          book_id: string
          close_reason?:
            | Database["public"]["Enums"]["wishlist_close_reason"]
            | null
          closed_at?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          origin: Database["public"]["Enums"]["wishlist_origin"]
          purchase_id?: string | null
          user_id: string
          wished_at: string
        }
        Update: {
          book_id?: string
          close_reason?:
            | Database["public"]["Enums"]["wishlist_close_reason"]
            | null
          closed_at?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          origin?: Database["public"]["Enums"]["wishlist_origin"]
          purchase_id?: string | null
          user_id?: string
          wished_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "wishlist_items_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wishlist_items_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["book_id"]
          },
          {
            foreignKeyName: "wishlist_items_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wishlist_items_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      yearly_picks: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          reading_id: string
          user_id: string
          year: number
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          reading_id: string
          user_id: string
          year: number
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          reading_id?: string
          user_id?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "yearly_picks_reading_id_fkey"
            columns: ["reading_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "yearly_picks_reading_id_fkey"
            columns: ["reading_id"]
            isOneToOne: false
            referencedRelation: "readings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "yearly_picks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      journal_entries: {
        Row: {
          book_id: string | null
          category: Database["public"]["Enums"]["book_category"] | null
          comment: string | null
          cover_url: string | null
          created_at: string | null
          finished_at: string | null
          id: string | null
          issue_number: string | null
          journal_date: string | null
          journal_month: string | null
          journal_rank: number | null
          page_count: number | null
          published_date: string | null
          rating: number | null
          search_text: string | null
          series_name: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["reading_status"] | null
          title: string | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "readings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      catalog_like_fragment: { Args: { value: string }; Returns: string }
      catalog_search_key: { Args: { value: string }; Returns: string }
      consume_action_quota: { Args: { action_kind: string }; Returns: boolean }
      consume_global_quota: { Args: { action_kind: string }; Returns: boolean }
      count_pending_friend_requests: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      declare_series_fact: {
        Args: {
          p_is_ongoing?: boolean
          p_series_id: string
          p_total_volumes?: number
        }
        Returns: undefined
      }
      declare_series_fact_from_source: {
        Args: {
          p_is_ongoing?: boolean
          p_series_id: string
          p_source: string
          p_total_volumes?: number
        }
        Returns: string
      }
      find_or_create_series: {
        Args: {
          p_bnf_series_id?: string
          p_category: Database["public"]["Enums"]["book_category"]
          p_gcd_series_id?: string
          p_name: string
        }
        Returns: string
      }
      gcd_series_max_issue_numbers: {
        Args: { p_series_ids: number[] }
        Returns: {
          max_number: number
          series_id: number
        }[]
      }
      get_circle_monthly_picks: {
        Args: Record<PropertyKey, never>
        Returns: {
          kind: Database["public"]["Enums"]["pick_kind"]
          month: string
          reading_id: string
          user_id: string
        }[]
      }
      get_circle_monthly_reports: {
        Args: Record<PropertyKey, never>
        Returns: {
          computed_at: string
          month: string
          report: Json
          revealed: boolean
          user_id: string
        }[]
      }
      get_circle_profiles: {
        Args: Record<PropertyKey, never>
        Returns: {
          avatar_url: string
          display_name: string
          id: string
        }[]
      }
      get_cover_contributions: {
        Args: { target_barcode: string }
        Returns: {
          contributor_label: string
          cover_url: string
          created_at: string
        }[]
      }
      is_circle_member: { Args: { member_id: string }; Returns: boolean }
      is_month_revealed: {
        Args: { owner_id: string; report_month: string }
        Returns: boolean
      }
      link_book_series: {
        Args: { p_book_id: string; p_series_id?: string }
        Returns: undefined
      }
      merge_books: {
        Args: { keep_book_id: string; merge_book_id: string }
        Returns: undefined
      }
      merge_series: {
        Args: { keep_series_id: string; merge_series_id: string }
        Returns: undefined
      }
      normalize_series_name: { Args: { name: string }; Returns: string }
      rename_series: {
        Args: { p_name: string; p_series_id: string }
        Returns: undefined
      }
      search_barcode_cache: {
        Args: { p_query: string }
        Returns: {
          authors: string
          barcode: string
          cover_url: string
          issue_number: string
          page_count: number
          published_date: string
          publisher: string
          series_name: string
          source: Database["public"]["Enums"]["metadata_source"]
          title: string
        }[]
      }
      search_circle_profiles: {
        Args: { prefix: string }
        Returns: {
          avatar_url: string
          display_name: string
          id: string
        }[]
      }
      search_gcd_series: {
        Args: { p_query: string }
        Returns: {
          id: number
          issue_count: number
          language_id: number
          name: string
          publisher: string
          year_began: number
        }[]
      }
      sync_series_facts_from_gcd: {
        Args: Record<PropertyKey, never>
        Returns: {
          confirmed: number
          declared_ongoing: number
          declared_total: number
          overridden: number
          unchanged: number
        }[]
      }
    }
    Enums: {
      barcode_type: "isbn" | "upc"
      book_category: "issue" | "manga" | "bd" | "comics" | "omnibus" | "roman"
      loan_end_reason: "started" | "returned" | "acquired"
      loan_lender_kind: "library" | "person"
      metadata_source:
        | "gcd"
        | "bnf"
        | "google_books"
        | "metron"
        | "manual"
        | "open_library"
      pick_kind: "favorite" | "good_surprise" | "bad_surprise"
      reading_status: "reading" | "finished" | "abandoned"
      scan_inbox_status: "pending" | "completed"
      scan_intent: "own" | "own_read" | "read" | "purchase" | "loan"
      wishlist_close_reason: "purchased" | "owned" | "dropped"
      wishlist_origin:
        | "scan"
        | "title_search"
        | "manual"
        | "release"
        | "import"
        | "loan"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      barcode_type: ["isbn", "upc"],
      book_category: ["issue", "manga", "bd", "comics", "omnibus", "roman"],
      loan_end_reason: ["started", "returned", "acquired"],
      loan_lender_kind: ["library", "person"],
      metadata_source: [
        "gcd",
        "bnf",
        "google_books",
        "metron",
        "manual",
        "open_library",
      ],
      pick_kind: ["favorite", "good_surprise", "bad_surprise"],
      reading_status: ["reading", "finished", "abandoned"],
      scan_inbox_status: ["pending", "completed"],
      scan_intent: ["own", "own_read", "read", "purchase", "loan"],
      wishlist_close_reason: ["purchased", "owned", "dropped"],
      wishlist_origin: [
        "scan",
        "title_search",
        "manual",
        "release",
        "import",
        "loan",
      ],
    },
  },
} as const
