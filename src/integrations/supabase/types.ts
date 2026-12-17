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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      admin_team: {
        Row: {
          added_at: string
          added_by: string | null
          had_membership: boolean
          invite_expires_at: string | null
          is_owner: boolean
          last_sent_at: string | null
          org_id: string
          previous_role: string
          removed_at: string | null
          removed_by: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by?: string | null
          had_membership?: boolean
          invite_expires_at?: string | null
          is_owner?: boolean
          last_sent_at?: string | null
          org_id: string
          previous_role?: string
          removed_at?: string | null
          removed_by?: string | null
          status: string
          updated_at?: string
          user_id: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          had_membership?: boolean
          invite_expires_at?: string | null
          is_owner?: boolean
          last_sent_at?: string | null
          org_id?: string
          previous_role?: string
          removed_at?: string | null
          removed_by?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_team_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          actor_role: string | null
          created_at: string
          id: string
          ip: string | null
          is_test: boolean
          meta: NonNullable<Json>
          org_id: string | null
          record_id: string | null
          record_type: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_role?: string | null
          created_at?: string
          id?: string
          ip?: string | null
          is_test?: boolean
          meta?: NonNullable<Json>
          org_id?: string | null
          record_id?: string | null
          record_type?: string | null
          user_agent?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_role?: string | null
          created_at?: string
          id?: string
          ip?: string | null
          is_test?: boolean
          meta?: NonNullable<Json>
          org_id?: string | null
          record_id?: string | null
          record_type?: string | null
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      auth_attempts: {
        Row: {
          email: string
          failures: number
          last_failure_at: string | null
          locked_until: string | null
        }
        ComputedFields: never
        Insert: {
          email: string
          failures?: number
          last_failure_at?: string | null
          locked_until?: string | null
        }
        Update: {
          email?: string
          failures?: number
          last_failure_at?: string | null
          locked_until?: string | null
        }
        Relationships: []
      }
      auth_throttle: {
        Row: {
          failures: number
          key: string
          locked_until: string | null
          updated_at: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          failures?: number
          key: string
          locked_until?: string | null
          updated_at?: string
          window_start?: string
        }
        Update: {
          failures?: number
          key?: string
          locked_until?: string | null
          updated_at?: string
          window_start?: string
        }
        Relationships: []
      }
      course_enrollments: {
        Row: {
          access_source: Database["public"]["Enums"]["access_source"]
          access_status: Database["public"]["Enums"]["access_status"]
          course_id: string
          enrolled_at: string
          id: string
          org_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_source?: Database["public"]["Enums"]["access_source"]
          access_status?: Database["public"]["Enums"]["access_status"]
          course_id: string
          enrolled_at?: string
          id?: string
          org_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          access_source?: Database["public"]["Enums"]["access_source"]
          access_status?: Database["public"]["Enums"]["access_status"]
          course_id?: string
          enrolled_at?: string
          id?: string
          org_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_enrollments_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_enrollments_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          created_at: string
          description: string | null
          id: string
          org_id: string
          position: number
          price_text: string | null
          purchase_url: string | null
          show_when_locked: boolean
          slug: string
          status: Database["public"]["Enums"]["pub_status"]
          thumbnail_url: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          org_id: string
          position?: number
          price_text?: string | null
          purchase_url?: string | null
          show_when_locked?: boolean
          slug: string
          status?: Database["public"]["Enums"]["pub_status"]
          thumbnail_url?: string | null
          title: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          org_id?: string
          position?: number
          price_text?: string | null
          purchase_url?: string | null
          show_when_locked?: boolean
          slug?: string
          status?: Database["public"]["Enums"]["pub_status"]
          thumbnail_url?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "courses_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      deletion_requests: {
        Row: {
          id: string
          org_id: string
          requested_at: string
          resolved_at: string | null
          resolved_by: string | null
          status: string
          user_id: string | null
          visitor_email: string | null
          visitor_id: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          org_id: string
          requested_at?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          user_id?: string | null
          visitor_email?: string | null
          visitor_id?: string | null
        }
        Update: {
          id?: string
          org_id?: string
          requested_at?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          user_id?: string | null
          visitor_email?: string | null
          visitor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deletion_requests_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deletion_requests_visitor_id_fkey"
            columns: ["visitor_id"]
            isOneToOne: false
            referencedRelation: "guide_visitors"
            referencedColumns: ["id"]
          },
        ]
      }
      download_collections: {
        Row: {
          access: string
          cover_url: string | null
          created_at: string
          description: string | null
          id: string
          org_id: string
          position: number
          published: boolean
          show_when_locked: boolean
          title: string
        }
        ComputedFields: never
        Insert: {
          access?: string
          cover_url?: string | null
          created_at?: string
          description?: string | null
          id?: string
          org_id: string
          position?: number
          published?: boolean
          show_when_locked?: boolean
          title: string
        }
        Update: {
          access?: string
          cover_url?: string | null
          created_at?: string
          description?: string | null
          id?: string
          org_id?: string
          position?: number
          published?: boolean
          show_when_locked?: boolean
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "download_collections_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      download_files: {
        Row: {
          collection_id: string
          created_at: string
          description: string | null
          external_url: string | null
          file_path: string | null
          file_type: string | null
          id: string
          org_id: string
          position: number
          title: string
        }
        ComputedFields: never
        Insert: {
          collection_id: string
          created_at?: string
          description?: string | null
          external_url?: string | null
          file_path?: string | null
          file_type?: string | null
          id?: string
          org_id: string
          position?: number
          title: string
        }
        Update: {
          collection_id?: string
          created_at?: string
          description?: string | null
          external_url?: string | null
          file_path?: string | null
          file_type?: string | null
          id?: string
          org_id?: string
          position?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "download_files_collection_id_fkey"
            columns: ["collection_id"]
            isOneToOne: false
            referencedRelation: "download_collections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "download_files_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      event_dates: {
        Row: {
          cancelled_at: string | null
          capacity_in_person: number | null
          capacity_virtual: number | null
          created_at: string
          days: number
          end_time: string
          ends_on: string
          event_id: string
          id: string
          in_person_available: boolean
          note: string | null
          org_id: string
          position: number
          registration_closes_on: string | null
          registration_opens_on: string | null
          sold_out: boolean
          start_time: string
          starts_on: string
          status: string
          timezone: string
          updated_at: string
          virtual_available: boolean
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          capacity_in_person?: number | null
          capacity_virtual?: number | null
          created_at?: string
          days?: number
          end_time?: string
          ends_on: string
          event_id: string
          id?: string
          in_person_available?: boolean
          note?: string | null
          org_id: string
          position?: number
          registration_closes_on?: string | null
          registration_opens_on?: string | null
          sold_out?: boolean
          start_time?: string
          starts_on: string
          status?: string
          timezone?: string
          updated_at?: string
          virtual_available?: boolean
        }
        Update: {
          cancelled_at?: string | null
          capacity_in_person?: number | null
          capacity_virtual?: number | null
          created_at?: string
          days?: number
          end_time?: string
          ends_on?: string
          event_id?: string
          id?: string
          in_person_available?: boolean
          note?: string | null
          org_id?: string
          position?: number
          registration_closes_on?: string | null
          registration_opens_on?: string | null
          sold_out?: boolean
          start_time?: string
          starts_on?: string
          status?: string
          timezone?: string
          updated_at?: string
          virtual_available?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "event_dates_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "program_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_dates_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      event_registrations: {
        Row: {
          attendance: string | null
          attended: string | null
          confirmed_at: string | null
          event_date_id: string | null
          event_id: string
          follow_up_note: string | null
          id: string
          needs_follow_up: boolean
          org_id: string
          purchase_id: string | null
          requested_at: string
          source: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attendance?: string | null
          attended?: string | null
          confirmed_at?: string | null
          event_date_id?: string | null
          event_id: string
          follow_up_note?: string | null
          id?: string
          needs_follow_up?: boolean
          org_id: string
          purchase_id?: string | null
          requested_at?: string
          source?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          attendance?: string | null
          attended?: string | null
          confirmed_at?: string | null
          event_date_id?: string | null
          event_id?: string
          follow_up_note?: string | null
          id?: string
          needs_follow_up?: boolean
          org_id?: string
          purchase_id?: string | null
          requested_at?: string
          source?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_registrations_event_date_id_fkey"
            columns: ["event_date_id"]
            isOneToOne: false
            referencedRelation: "event_dates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_registrations_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "program_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_registrations_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_registrations_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      free_tools_consents: {
        Row: {
          created_at: string
          id: string
          org_id: string
          page_url: string
          phone: string | null
          sms_optin: boolean
          sms_optin_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          org_id: string
          page_url: string
          phone?: string | null
          sms_optin?: boolean
          sms_optin_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          org_id?: string
          page_url?: string
          phone?: string | null
          sms_optin?: boolean
          sms_optin_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "free_tools_consents_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "free_tools_consents_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      free_tools_deliveries: {
        Row: {
          attempts: number
          created_at: string
          destination: string
          email_sent: boolean
          id: string
          next_attempt_at: string
          org_id: string
          payload: NonNullable<Json>
          send_email: boolean
          status: string
          user_id: string
          webhook_sent: boolean
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          destination: string
          email_sent?: boolean
          id?: string
          next_attempt_at?: string
          org_id: string
          payload: NonNullable<Json>
          send_email?: boolean
          status?: string
          user_id: string
          webhook_sent?: boolean
        }
        Update: {
          attempts?: number
          created_at?: string
          destination?: string
          email_sent?: boolean
          id?: string
          next_attempt_at?: string
          org_id?: string
          payload?: NonNullable<Json>
          send_email?: boolean
          status?: string
          user_id?: string
          webhook_sent?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "free_tools_deliveries_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "free_tools_deliveries_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      free_tools_settings: {
        Row: {
          allowed_origins: string[]
          org_id: string
          updated_at: string
          webhook_url: string
        }
        ComputedFields: never
        Insert: {
          allowed_origins?: string[]
          org_id: string
          updated_at?: string
          webhook_url?: string
        }
        Update: {
          allowed_origins?: string[]
          org_id?: string
          updated_at?: string
          webhook_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "free_tools_settings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ghl_connections: {
        Row: {
          connected_at: string | null
          last_verified_at: string | null
          last_verify_result: Json | null
          location_id: string
          org_id: string
          token_ciphertext: string | null
          token_last4: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          connected_at?: string | null
          last_verified_at?: string | null
          last_verify_result?: Json | null
          location_id: string
          org_id: string
          token_ciphertext?: string | null
          token_last4?: string | null
          updated_at?: string
        }
        Update: {
          connected_at?: string | null
          last_verified_at?: string | null
          last_verify_result?: Json | null
          location_id?: string
          org_id?: string
          token_ciphertext?: string | null
          token_last4?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ghl_connections_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ghl_event_mappings: {
        Row: {
          add_tags: string[]
          enabled: boolean
          event: string
          org_id: string
          remove_tags: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          add_tags?: string[]
          enabled?: boolean
          event: string
          org_id: string
          remove_tags?: string[]
          updated_at?: string
        }
        Update: {
          add_tags?: string[]
          enabled?: boolean
          event?: string
          org_id?: string
          remove_tags?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ghl_event_mappings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ghl_outbox: {
        Row: {
          attempts: number
          created_at: string
          dedupe_key: string | null
          event: string
          id: string
          last_error: string | null
          next_attempt_at: string
          org_id: string
          payload: NonNullable<Json>
          processed_at: string | null
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          dedupe_key?: string | null
          event: string
          id?: string
          last_error?: string | null
          next_attempt_at?: string
          org_id: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          status?: string
          user_id?: string | null
        }
        Update: {
          attempts?: number
          created_at?: string
          dedupe_key?: string | null
          event?: string
          id?: string
          last_error?: string | null
          next_attempt_at?: string
          org_id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          status?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ghl_outbox_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      guide_messages: {
        Row: {
          content: string
          created_at: string
          handoff: boolean
          id: string
          org_id: string
          role: string
          safety_category: string | null
          session_id: string
          sources: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          handoff?: boolean
          id?: string
          org_id: string
          role: string
          safety_category?: string | null
          session_id: string
          sources?: NonNullable<Json>
        }
        Update: {
          content?: string
          created_at?: string
          handoff?: boolean
          id?: string
          org_id?: string
          role?: string
          safety_category?: string | null
          session_id?: string
          sources?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "guide_messages_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guide_messages_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "guide_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      guide_sessions: {
        Row: {
          created_at: string
          domain: string | null
          id: string
          ip_hash: string | null
          org_id: string
          question_count: number
          token: string
          updated_at: string
          visitor_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          domain?: string | null
          id?: string
          ip_hash?: string | null
          org_id: string
          question_count?: number
          token: string
          updated_at?: string
          visitor_id?: string | null
        }
        Update: {
          created_at?: string
          domain?: string | null
          id?: string
          ip_hash?: string | null
          org_id?: string
          question_count?: number
          token?: string
          updated_at?: string
          visitor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "guide_sessions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guide_sessions_visitor_id_fkey"
            columns: ["visitor_id"]
            isOneToOne: false
            referencedRelation: "guide_visitors"
            referencedColumns: ["id"]
          },
        ]
      }
      guide_visitors: {
        Row: {
          consent_at: string
          created_at: string
          email: string
          first_name: string | null
          first_seen_at: string
          ghl_contact_id: string | null
          id: string
          landing_page: string | null
          last_name: string | null
          last_seen_at: string
          member_user_id: string | null
          org_id: string
          phone: string | null
          utm: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          consent_at?: string
          created_at?: string
          email: string
          first_name?: string | null
          first_seen_at?: string
          ghl_contact_id?: string | null
          id?: string
          landing_page?: string | null
          last_name?: string | null
          last_seen_at?: string
          member_user_id?: string | null
          org_id: string
          phone?: string | null
          utm?: NonNullable<Json>
        }
        Update: {
          consent_at?: string
          created_at?: string
          email?: string
          first_name?: string | null
          first_seen_at?: string
          ghl_contact_id?: string | null
          id?: string
          landing_page?: string | null
          last_name?: string | null
          last_seen_at?: string
          member_user_id?: string | null
          org_id?: string
          phone?: string | null
          utm?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "guide_visitors_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      guide_widget_settings: {
        Row: {
          allowed_domains: string[]
          enabled: boolean
          free_questions: number
          full_page_url: string
          global_daily_cap: number
          identified_daily_limit: number
          lead_tag: string
          org_id: string
          public_key: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allowed_domains?: string[]
          enabled?: boolean
          free_questions?: number
          full_page_url?: string
          global_daily_cap?: number
          identified_daily_limit?: number
          lead_tag?: string
          org_id: string
          public_key?: string
          updated_at?: string
        }
        Update: {
          allowed_domains?: string[]
          enabled?: boolean
          free_questions?: number
          full_page_url?: string
          global_daily_cap?: number
          identified_daily_limit?: number
          lead_tag?: string
          org_id?: string
          public_key?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "guide_widget_settings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      integration_logs: {
        Row: {
          created_at: string
          direction: string
          duration_ms: number | null
          email: string | null
          error: string | null
          http_status: number | null
          id: string
          org_id: string
          outbox_id: string | null
          status: string
          type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          direction: string
          duration_ms?: number | null
          email?: string | null
          error?: string | null
          http_status?: number | null
          id?: string
          org_id: string
          outbox_id?: string | null
          status: string
          type: string
        }
        Update: {
          created_at?: string
          direction?: string
          duration_ms?: number | null
          email?: string | null
          error?: string | null
          http_status?: number | null
          id?: string
          org_id?: string
          outbox_id?: string | null
          status?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "integration_logs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      job_runs: {
        Row: {
          job: string
          last_run_at: string | null
          ok: boolean | null
          result: NonNullable<Json>
          trigger: string | null
        }
        ComputedFields: never
        Insert: {
          job: string
          last_run_at?: string | null
          ok?: boolean | null
          result?: NonNullable<Json>
          trigger?: string | null
        }
        Update: {
          job?: string
          last_run_at?: string | null
          ok?: boolean | null
          result?: NonNullable<Json>
          trigger?: string | null
        }
        Relationships: []
      }
      lesson_progress: {
        Row: {
          audio_position_seconds: number | null
          completed_at: string | null
          course_id: string
          id: string
          last_viewed_at: string
          lesson_id: string
          org_id: string
          user_id: string
          video_position_seconds: number | null
        }
        ComputedFields: never
        Insert: {
          audio_position_seconds?: number | null
          completed_at?: string | null
          course_id: string
          id?: string
          last_viewed_at?: string
          lesson_id: string
          org_id: string
          user_id: string
          video_position_seconds?: number | null
        }
        Update: {
          audio_position_seconds?: number | null
          completed_at?: string | null
          course_id?: string
          id?: string
          last_viewed_at?: string
          lesson_id?: string
          org_id?: string
          user_id?: string
          video_position_seconds?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "lesson_progress_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_progress_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_progress_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_resources: {
        Row: {
          course_id: string
          created_at: string
          external_url: string | null
          file_path: string | null
          id: string
          lesson_id: string
          name: string
          org_id: string
          position: number
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          external_url?: string | null
          file_path?: string | null
          id?: string
          lesson_id: string
          name: string
          org_id: string
          position?: number
        }
        Update: {
          course_id?: string
          created_at?: string
          external_url?: string | null
          file_path?: string | null
          id?: string
          lesson_id?: string
          name?: string
          org_id?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "lesson_resources_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_resources_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_resources_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      lessons: {
        Row: {
          audio_path: string | null
          content: string | null
          course_id: string
          created_at: string
          id: string
          module_id: string
          org_id: string
          position: number
          status: Database["public"]["Enums"]["pub_status"]
          thumbnail_path: string | null
          title: string
          video_type: Database["public"]["Enums"]["video_type"]
          video_url: string | null
        }
        ComputedFields: never
        Insert: {
          audio_path?: string | null
          content?: string | null
          course_id: string
          created_at?: string
          id?: string
          module_id: string
          org_id: string
          position?: number
          status?: Database["public"]["Enums"]["pub_status"]
          thumbnail_path?: string | null
          title: string
          video_type?: Database["public"]["Enums"]["video_type"]
          video_url?: string | null
        }
        Update: {
          audio_path?: string | null
          content?: string | null
          course_id?: string
          created_at?: string
          id?: string
          module_id?: string
          org_id?: string
          position?: number
          status?: Database["public"]["Enums"]["pub_status"]
          thumbnail_path?: string | null
          title?: string
          video_type?: Database["public"]["Enums"]["video_type"]
          video_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lessons_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lessons_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "modules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lessons_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      member_entitlements: {
        Row: {
          granted_at: string
          granted_via: string | null
          id: string
          org_id: string
          product_id: string
          source: Database["public"]["Enums"]["access_source"]
          status: Database["public"]["Enums"]["access_status"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          granted_via?: string | null
          id?: string
          org_id: string
          product_id: string
          source?: Database["public"]["Enums"]["access_source"]
          status?: Database["public"]["Enums"]["access_status"]
          updated_at?: string
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_via?: string | null
          id?: string
          org_id?: string
          product_id?: string
          source?: Database["public"]["Enums"]["access_source"]
          status?: Database["public"]["Enums"]["access_status"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_entitlements_granted_via_fkey"
            columns: ["granted_via"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_entitlements_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_entitlements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      mend_chunks: {
        Row: {
          chunk_index: number
          content: string
          created_at: string
          embedding: string
          id: string
          org_id: string
          source_id: string
          token_count: number
        }
        ComputedFields: never
        Insert: {
          chunk_index: number
          content: string
          created_at?: string
          embedding: string
          id?: string
          org_id: string
          source_id: string
          token_count?: number
        }
        Update: {
          chunk_index?: number
          content?: string
          created_at?: string
          embedding?: string
          id?: string
          org_id?: string
          source_id?: string
          token_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "mend_chunks_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mend_chunks_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "mend_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      mend_consents: {
        Row: {
          accepted_at: string
          org_id: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          org_id: string
          user_id: string
          version: number
        }
        Update: {
          accepted_at?: string
          org_id?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "mend_consents_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      mend_daily_nudges: {
        Row: {
          day: string
          nudges: number
          org_id: string
        }
        ComputedFields: never
        Insert: {
          day?: string
          nudges?: number
          org_id: string
        }
        Update: {
          day?: string
          nudges?: number
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mend_daily_nudges_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      mend_daily_usage: {
        Row: {
          message_count: number
          org_id: string
          usage_date: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          message_count?: number
          org_id: string
          usage_date?: string
          user_id: string
        }
        Update: {
          message_count?: number
          org_id?: string
          usage_date?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mend_daily_usage_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      mend_feedback: {
        Row: {
          created_at: string
          message_id: string
          org_id: string
          updated_at: string
          user_id: string
          value: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          message_id: string
          org_id: string
          updated_at?: string
          user_id: string
          value: number
        }
        Update: {
          created_at?: string
          message_id?: string
          org_id?: string
          updated_at?: string
          user_id?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "mend_feedback_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "mend_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mend_feedback_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      mend_file_jobs: {
        Row: {
          ai_seconds: number
          attempts: number
          chunks_done: number
          chunks_total: number
          error: string | null
          lease_token: string | null
          lease_until: string | null
          org_id: string
          request_ids: Json | null
          seconds_done: number
          seconds_total: number
          source_id: string
          stage: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_seconds?: number
          attempts?: number
          chunks_done?: number
          chunks_total?: number
          error?: string | null
          lease_token?: string | null
          lease_until?: string | null
          org_id: string
          request_ids?: Json | null
          seconds_done?: number
          seconds_total?: number
          source_id: string
          stage?: string
          updated_at?: string
        }
        Update: {
          ai_seconds?: number
          attempts?: number
          chunks_done?: number
          chunks_total?: number
          error?: string | null
          lease_token?: string | null
          lease_until?: string | null
          org_id?: string
          request_ids?: Json | null
          seconds_done?: number
          seconds_total?: number
          source_id?: string
          stage?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mend_file_jobs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mend_file_jobs_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: true
            referencedRelation: "mend_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      mend_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          org_id: string
          role: string
          safety_category: string | null
          sdk_message_id: string | null
          sources: NonNullable<Json>
          thread_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          org_id: string
          role: string
          safety_category?: string | null
          sdk_message_id?: string | null
          sources?: NonNullable<Json>
          thread_id: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          org_id?: string
          role?: string
          safety_category?: string | null
          sdk_message_id?: string | null
          sources?: NonNullable<Json>
          thread_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mend_messages_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mend_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "mend_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      mend_safety_events: {
        Row: {
          category: string
          created_at: string
          id: string
          org_id: string
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          id?: string
          org_id: string
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mend_safety_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      mend_settings: {
        Row: {
          access_mode: string
          daily_message_limit: number
          display_name: string
          file_queue_pause_reason: string | null
          file_queue_paused: boolean
          guide_failure_at: string | null
          guide_failure_reason: string | null
          guide_failure_surface: string | null
          guide_ok_at: string | null
          icon_url: string | null
          nudge_template: string
          org_id: string
          privacy_notice: string
          privacy_version: number
          programs_dirty: boolean
          suggest_paid_lessons: boolean
          tagline: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_mode?: string
          daily_message_limit?: number
          display_name?: string
          file_queue_pause_reason?: string | null
          file_queue_paused?: boolean
          guide_failure_at?: string | null
          guide_failure_reason?: string | null
          guide_failure_surface?: string | null
          guide_ok_at?: string | null
          icon_url?: string | null
          nudge_template?: string
          org_id: string
          privacy_notice?: string
          privacy_version?: number
          programs_dirty?: boolean
          suggest_paid_lessons?: boolean
          tagline?: string
          updated_at?: string
        }
        Update: {
          access_mode?: string
          daily_message_limit?: number
          display_name?: string
          file_queue_pause_reason?: string | null
          file_queue_paused?: boolean
          guide_failure_at?: string | null
          guide_failure_reason?: string | null
          guide_failure_surface?: string | null
          guide_ok_at?: string | null
          icon_url?: string | null
          nudge_template?: string
          org_id?: string
          privacy_notice?: string
          privacy_version?: number
          programs_dirty?: boolean
          suggest_paid_lessons?: boolean
          tagline?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mend_settings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      mend_source_bodies: {
        Row: {
          content: string
          created_at: string
          org_id: string
          source_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          org_id: string
          source_id: string
        }
        Update: {
          content?: string
          created_at?: string
          org_id?: string
          source_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mend_source_bodies_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mend_source_bodies_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: true
            referencedRelation: "mend_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      mend_sources: {
        Row: {
          access_tier: string
          audience: string
          chunk_count: number
          content_hash: string | null
          created_at: string
          created_by: string | null
          display_title: string | null
          error: string | null
          file_bucket: string
          file_hash: string | null
          file_mime: string | null
          file_path: string | null
          file_size: number | null
          id: string
          lesson_id: string | null
          members_can_open: boolean
          ocr_ai_pages: number
          ocr_lease_until: string | null
          ocr_pages_done: number
          ocr_pages_total: number | null
          ocr_used: boolean
          org_id: string
          original_filename: string | null
          podcast_episode_id: string | null
          product_identifiers: string[]
          source_type: string
          source_url: string | null
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_tier?: string
          audience?: string
          chunk_count?: number
          content_hash?: string | null
          created_at?: string
          created_by?: string | null
          display_title?: string | null
          error?: string | null
          file_bucket?: string
          file_hash?: string | null
          file_mime?: string | null
          file_path?: string | null
          file_size?: number | null
          id?: string
          lesson_id?: string | null
          members_can_open?: boolean
          ocr_ai_pages?: number
          ocr_lease_until?: string | null
          ocr_pages_done?: number
          ocr_pages_total?: number | null
          ocr_used?: boolean
          org_id: string
          original_filename?: string | null
          podcast_episode_id?: string | null
          product_identifiers?: string[]
          source_type: string
          source_url?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          access_tier?: string
          audience?: string
          chunk_count?: number
          content_hash?: string | null
          created_at?: string
          created_by?: string | null
          display_title?: string | null
          error?: string | null
          file_bucket?: string
          file_hash?: string | null
          file_mime?: string | null
          file_path?: string | null
          file_size?: number | null
          id?: string
          lesson_id?: string | null
          members_can_open?: boolean
          ocr_ai_pages?: number
          ocr_lease_until?: string | null
          ocr_pages_done?: number
          ocr_pages_total?: number | null
          ocr_used?: boolean
          org_id?: string
          original_filename?: string | null
          podcast_episode_id?: string | null
          product_identifiers?: string[]
          source_type?: string
          source_url?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mend_sources_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mend_sources_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mend_sources_podcast_episode_id_fkey"
            columns: ["podcast_episode_id"]
            isOneToOne: false
            referencedRelation: "podcast_episodes"
            referencedColumns: ["id"]
          },
        ]
      }
      mend_threads: {
        Row: {
          created_at: string
          id: string
          org_id: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          org_id: string
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          org_id?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mend_threads_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      mfa_recovery_codes: {
        Row: {
          code_hash: string
          created_at: string
          id: string
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          created_at?: string
          id?: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          code_hash?: string
          created_at?: string
          id?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      modules: {
        Row: {
          course_id: string
          created_at: string
          id: string
          org_id: string
          position: number
          title: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          id?: string
          org_id: string
          position?: number
          title: string
        }
        Update: {
          course_id?: string
          created_at?: string
          id?: string
          org_id?: string
          position?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "modules_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modules_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      org_integrations: {
        Row: {
          org_id: string
          updated_at: string
          webhook_secret: string
        }
        ComputedFields: never
        Insert: {
          org_id: string
          updated_at?: string
          webhook_secret?: string
        }
        Update: {
          org_id?: string
          updated_at?: string
          webhook_secret?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_integrations_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      org_members: {
        Row: {
          created_at: string
          ghl_contact_id: string | null
          id: string
          org_id: string
          role: Database["public"]["Enums"]["org_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          ghl_contact_id?: string | null
          id?: string
          org_id: string
          role?: Database["public"]["Enums"]["org_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          ghl_contact_id?: string | null
          id?: string
          org_id?: string
          role?: Database["public"]["Enums"]["org_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_members_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      org_modules: {
        Row: {
          enabled: boolean
          module: string
          org_id: string
          requires_entitlement: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          module: string
          org_id: string
          requires_entitlement?: boolean
          updated_at?: string
        }
        Update: {
          enabled?: boolean
          module?: string
          org_id?: string
          requires_entitlement?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_modules_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_domains: {
        Row: {
          created_at: string
          hostname: string
          id: string
          is_primary: boolean
          organization_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          hostname: string
          id?: string
          is_primary?: boolean
          organization_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          hostname?: string
          id?: string
          is_primary?: boolean
          organization_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_domains_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          accent_color: string | null
          background_color: string
          created_at: string
          favicon_url: string | null
          font_family: string
          heading_font_family: string | null
          id: string
          logo_url: string | null
          name: string
          portal_name: string | null
          primary_color: string | null
          slug: string
          support_email: string | null
          surface_color: string | null
        }
        ComputedFields: never
        Insert: {
          accent_color?: string | null
          background_color?: string
          created_at?: string
          favicon_url?: string | null
          font_family?: string
          heading_font_family?: string | null
          id?: string
          logo_url?: string | null
          name: string
          portal_name?: string | null
          primary_color?: string | null
          slug: string
          support_email?: string | null
          surface_color?: string | null
        }
        Update: {
          accent_color?: string | null
          background_color?: string
          created_at?: string
          favicon_url?: string | null
          font_family?: string
          heading_font_family?: string | null
          id?: string
          logo_url?: string | null
          name?: string
          portal_name?: string | null
          primary_color?: string | null
          slug?: string
          support_email?: string | null
          surface_color?: string | null
        }
        Relationships: []
      }
      payroll_payments: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          org_id: string
          paid_on: string
          period_end: string
          period_start: string
          reference: string | null
          therapist_amount_cents: number
          therapist_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          org_id: string
          paid_on: string
          period_end: string
          period_start: string
          reference?: string | null
          therapist_amount_cents?: number
          therapist_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          org_id?: string
          paid_on?: string
          period_end?: string
          period_start?: string
          reference?: string | null
          therapist_amount_cents?: number
          therapist_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_payments_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_payments_therapist_id_fkey"
            columns: ["therapist_id"]
            isOneToOne: false
            referencedRelation: "therapists"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_settings: {
        Row: {
          default_therapist_pct: number
          org_id: string
          pay_no_shows: boolean
          period_anchor: string
          period_days: number
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          default_therapist_pct?: number
          org_id: string
          pay_no_shows?: boolean
          period_anchor?: string
          period_days?: number
          timezone?: string
          updated_at?: string
        }
        Update: {
          default_therapist_pct?: number
          org_id?: string
          pay_no_shows?: boolean
          period_anchor?: string
          period_days?: number
          timezone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_settings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_admins: {
        Row: {
          bootstrap: boolean | null
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bootstrap?: boolean | null
          created_at?: string
          user_id: string
        }
        Update: {
          bootstrap?: boolean | null
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      podcast_episodes: {
        Row: {
          apple_url: string | null
          artwork_url: string | null
          badge: string | null
          created_at: string
          description: string | null
          id: string
          iheart_url: string | null
          is_bonus: boolean
          key: string
          label: string | null
          libsyn_id: string | null
          number: number | null
          org_id: string
          position: number
          published: boolean
          spotify_url: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          apple_url?: string | null
          artwork_url?: string | null
          badge?: string | null
          created_at?: string
          description?: string | null
          id?: string
          iheart_url?: string | null
          is_bonus?: boolean
          key: string
          label?: string | null
          libsyn_id?: string | null
          number?: number | null
          org_id: string
          position?: number
          published?: boolean
          spotify_url?: string | null
          title: string
        }
        Update: {
          apple_url?: string | null
          artwork_url?: string | null
          badge?: string | null
          created_at?: string
          description?: string | null
          id?: string
          iheart_url?: string | null
          is_bonus?: boolean
          key?: string
          label?: string | null
          libsyn_id?: string | null
          number?: number | null
          org_id?: string
          position?: number
          published?: boolean
          spotify_url?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "podcast_episodes_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      product_collections: {
        Row: {
          collection_id: string
          org_id: string
          product_id: string
        }
        ComputedFields: never
        Insert: {
          collection_id: string
          org_id: string
          product_id: string
        }
        Update: {
          collection_id?: string
          org_id?: string
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_collections_collection_id_fkey"
            columns: ["collection_id"]
            isOneToOne: false
            referencedRelation: "download_collections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_collections_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_collections_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_courses: {
        Row: {
          course_id: string
          org_id: string
          product_id: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          org_id: string
          product_id: string
        }
        Update: {
          course_id?: string
          org_id?: string
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_courses_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_courses_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_courses_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_events: {
        Row: {
          attendance: string
          event_date_id: string | null
          event_id: string
          org_id: string
          product_id: string
        }
        ComputedFields: never
        Insert: {
          attendance?: string
          event_date_id?: string | null
          event_id: string
          org_id: string
          product_id: string
        }
        Update: {
          attendance?: string
          event_date_id?: string | null
          event_id?: string
          org_id?: string
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_events_event_date_id_fkey"
            columns: ["event_date_id"]
            isOneToOne: false
            referencedRelation: "event_dates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_events_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "program_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_events_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_includes: {
        Row: {
          included_product_id: string
          org_id: string
          product_id: string
        }
        ComputedFields: never
        Insert: {
          included_product_id: string
          org_id: string
          product_id: string
        }
        Update: {
          included_product_id?: string
          org_id?: string
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_includes_included_product_id_fkey"
            columns: ["included_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_includes_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_includes_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_session_inclusions: {
        Row: {
          id: string
          org_id: string
          product_id: string
          quantity: number
          session_type_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          org_id: string
          product_id: string
          quantity: number
          session_type_id: string
        }
        Update: {
          id?: string
          org_id?: string
          product_id?: string
          quantity?: number
          session_type_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_session_inclusions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_session_inclusions_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_session_inclusions_session_type_id_fkey"
            columns: ["session_type_id"]
            isOneToOne: false
            referencedRelation: "therapist_session_types"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          audience: string | null
          audience_label: string | null
          compare_at_cents: number | null
          created_at: string
          cta_type: string
          description: string | null
          id: string
          image_url: string | null
          included_overrides: string[] | null
          includes_all_courses: boolean
          includes_podcast: boolean
          most_chosen: boolean
          name: string
          org_id: string
          pay2_cents: number | null
          pay3_cents: number | null
          plan_interval_days: number
          position: number
          price_cents: number | null
          price_text: string | null
          purchase_url: string | null
          session_credits: number
          session_credits_therapist_id: string | null
          slug: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          audience?: string | null
          audience_label?: string | null
          compare_at_cents?: number | null
          created_at?: string
          cta_type?: string
          description?: string | null
          id?: string
          image_url?: string | null
          included_overrides?: string[] | null
          includes_all_courses?: boolean
          includes_podcast?: boolean
          most_chosen?: boolean
          name: string
          org_id: string
          pay2_cents?: number | null
          pay3_cents?: number | null
          plan_interval_days?: number
          position?: number
          price_cents?: number | null
          price_text?: string | null
          purchase_url?: string | null
          session_credits?: number
          session_credits_therapist_id?: string | null
          slug: string
          status?: string
          updated_at?: string
        }
        Update: {
          audience?: string | null
          audience_label?: string | null
          compare_at_cents?: number | null
          created_at?: string
          cta_type?: string
          description?: string | null
          id?: string
          image_url?: string | null
          included_overrides?: string[] | null
          includes_all_courses?: boolean
          includes_podcast?: boolean
          most_chosen?: boolean
          name?: string
          org_id?: string
          pay2_cents?: number | null
          pay3_cents?: number | null
          plan_interval_days?: number
          position?: number
          price_cents?: number | null
          price_text?: string | null
          purchase_url?: string | null
          session_credits?: number
          session_credits_therapist_id?: string | null
          slug?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_session_credits_therapist_id_fkey"
            columns: ["session_credits_therapist_id"]
            isOneToOne: false
            referencedRelation: "therapists"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_path: string | null
          created_at: string
          email: string
          first_name: string | null
          id: string
          last_name: string | null
          phone: string | null
          phone_prompt_skips: number
          preferred_therapist_id: string | null
          sms_consent_page_url: string | null
          sms_optin: boolean
          sms_optin_at: string | null
          source: string | null
          stripe_customer_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_path?: string | null
          created_at?: string
          email: string
          first_name?: string | null
          id: string
          last_name?: string | null
          phone?: string | null
          phone_prompt_skips?: number
          preferred_therapist_id?: string | null
          sms_consent_page_url?: string | null
          sms_optin?: boolean
          sms_optin_at?: string | null
          source?: string | null
          stripe_customer_id?: string | null
          updated_at?: string
        }
        Update: {
          avatar_path?: string | null
          created_at?: string
          email?: string
          first_name?: string | null
          id?: string
          last_name?: string | null
          phone?: string | null
          phone_prompt_skips?: number
          preferred_therapist_id?: string | null
          sms_consent_page_url?: string | null
          sms_optin?: boolean
          sms_optin_at?: string | null
          source?: string | null
          stripe_customer_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_preferred_therapist_id_fkey"
            columns: ["preferred_therapist_id"]
            isOneToOne: false
            referencedRelation: "therapists"
            referencedColumns: ["id"]
          },
        ]
      }
      program_events: {
        Row: {
          audience: string | null
          capacity_in_person: number | null
          capacity_per_weekend: number | null
          capacity_virtual: number | null
          cover_image_url: string | null
          created_at: string
          default_days: number
          default_end_time: string
          default_start_time: string
          default_timezone: string
          description: string | null
          description_html: string | null
          format: string | null
          formats: string
          id: string
          installment_2_cents: number | null
          installment_3_cents: number | null
          installment_interval_days: number
          join_url: string | null
          kind: string
          location: string | null
          next_starts_at: string | null
          org_id: string
          position: number
          prework_checklist: string[]
          price_full_cents: number | null
          program_only: boolean
          published: boolean
          schedule_text: string | null
          slug: string | null
          title: string
          venue_address: string | null
          venue_hotel_url: string | null
          venue_map_url: string | null
          venue_name: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string | null
          capacity_in_person?: number | null
          capacity_per_weekend?: number | null
          capacity_virtual?: number | null
          cover_image_url?: string | null
          created_at?: string
          default_days?: number
          default_end_time?: string
          default_start_time?: string
          default_timezone?: string
          description?: string | null
          description_html?: string | null
          format?: string | null
          formats?: string
          id?: string
          installment_2_cents?: number | null
          installment_3_cents?: number | null
          installment_interval_days?: number
          join_url?: string | null
          kind: string
          location?: string | null
          next_starts_at?: string | null
          org_id: string
          position?: number
          prework_checklist?: string[]
          price_full_cents?: number | null
          program_only?: boolean
          published?: boolean
          schedule_text?: string | null
          slug?: string | null
          title: string
          venue_address?: string | null
          venue_hotel_url?: string | null
          venue_map_url?: string | null
          venue_name?: string | null
        }
        Update: {
          audience?: string | null
          capacity_in_person?: number | null
          capacity_per_weekend?: number | null
          capacity_virtual?: number | null
          cover_image_url?: string | null
          created_at?: string
          default_days?: number
          default_end_time?: string
          default_start_time?: string
          default_timezone?: string
          description?: string | null
          description_html?: string | null
          format?: string | null
          formats?: string
          id?: string
          installment_2_cents?: number | null
          installment_3_cents?: number | null
          installment_interval_days?: number
          join_url?: string | null
          kind?: string
          location?: string | null
          next_starts_at?: string | null
          org_id?: string
          position?: number
          prework_checklist?: string[]
          price_full_cents?: number | null
          program_only?: boolean
          published?: boolean
          schedule_text?: string | null
          slug?: string | null
          title?: string
          venue_address?: string | null
          venue_hotel_url?: string | null
          venue_map_url?: string | null
          venue_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "program_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      purchases: {
        Row: {
          amount_refunded: number
          amount_total: number
          created_at: string
          currency: string
          description: string
          id: string
          installments_paid: number
          installments_total: number | null
          is_test: boolean
          kind: string
          member_id: string
          metadata: NonNullable<Json>
          needs_review: string | null
          org_id: string
          paid_at: string | null
          product_identifier: string
          quantity: number
          receipt_url: string | null
          status: string
          stripe_checkout_session_id: string | null
          stripe_customer_id: string | null
          stripe_payment_intent_id: string | null
          stripe_subscription_id: string | null
          unit_amount: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_refunded?: number
          amount_total: number
          created_at?: string
          currency?: string
          description: string
          id?: string
          installments_paid?: number
          installments_total?: number | null
          is_test?: boolean
          kind: string
          member_id: string
          metadata?: NonNullable<Json>
          needs_review?: string | null
          org_id: string
          paid_at?: string | null
          product_identifier: string
          quantity?: number
          receipt_url?: string | null
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_customer_id?: string | null
          stripe_payment_intent_id?: string | null
          stripe_subscription_id?: string | null
          unit_amount: number
          updated_at?: string
        }
        Update: {
          amount_refunded?: number
          amount_total?: number
          created_at?: string
          currency?: string
          description?: string
          id?: string
          installments_paid?: number
          installments_total?: number | null
          is_test?: boolean
          kind?: string
          member_id?: string
          metadata?: NonNullable<Json>
          needs_review?: string | null
          org_id?: string
          paid_at?: string | null
          product_identifier?: string
          quantity?: number
          receipt_url?: string | null
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_customer_id?: string | null
          stripe_payment_intent_id?: string | null
          stripe_subscription_id?: string | null
          unit_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchases_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_definitions: {
        Row: {
          is_placeholder: boolean
          org_id: string
          questions: NonNullable<Json>
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          is_placeholder?: boolean
          org_id: string
          questions?: NonNullable<Json>
          slug: string
          updated_at?: string
        }
        Update: {
          is_placeholder?: boolean
          org_id?: string
          questions?: NonNullable<Json>
          slug?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_definitions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_result_content: {
        Row: {
          body: NonNullable<Json>
          is_draft: boolean
          org_id: string
          quiz_slug: string
          result_key: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: NonNullable<Json>
          is_draft?: boolean
          org_id: string
          quiz_slug: string
          result_key: string
          title?: string
          updated_at?: string
        }
        Update: {
          body?: NonNullable<Json>
          is_draft?: boolean
          org_id?: string
          quiz_slug?: string
          result_key?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_result_content_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_submissions: {
        Row: {
          answers: NonNullable<Json>
          answers_summary: string
          attribution: NonNullable<Json>
          created_at: string
          id: string
          org_id: string
          quiz_slug: string
          result_key: string
          safety_concern: boolean
          score: number | null
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          answers_summary?: string
          attribution?: NonNullable<Json>
          created_at?: string
          id?: string
          org_id: string
          quiz_slug: string
          result_key: string
          safety_concern?: boolean
          score?: number | null
          source?: string
          user_id: string
        }
        Update: {
          answers?: NonNullable<Json>
          answers_summary?: string
          attribution?: NonNullable<Json>
          created_at?: string
          id?: string
          org_id?: string
          quiz_slug?: string
          result_key?: string
          safety_concern?: boolean
          score?: number | null
          source?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_submissions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quiz_submissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          hits: number
          key: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          hits?: number
          key: string
          window_start: string
        }
        Update: {
          hits?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      resource_access: {
        Row: {
          granted_at: string
          id: string
          org_id: string
          resource_slug: string
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          id?: string
          org_id: string
          resource_slug: string
          source?: string
          user_id: string
        }
        Update: {
          granted_at?: string
          id?: string
          org_id?: string
          resource_slug?: string
          source?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "resource_access_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resource_access_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      resource_assets: {
        Row: {
          audio_path: string | null
          body: NonNullable<Json>
          intro: string
          org_id: string
          pdf_path: string | null
          slug: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          audio_path?: string | null
          body?: NonNullable<Json>
          intro?: string
          org_id: string
          pdf_path?: string | null
          slug: string
          title: string
          updated_at?: string
        }
        Update: {
          audio_path?: string | null
          body?: NonNullable<Json>
          intro?: string
          org_id?: string
          pdf_path?: string | null
          slug?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "resource_assets_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      resource_drafts: {
        Row: {
          content: NonNullable<Json>
          id: string
          org_id: string
          resource_slug: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content?: NonNullable<Json>
          id?: string
          org_id: string
          resource_slug: string
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: NonNullable<Json>
          id?: string
          org_id?: string
          resource_slug?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "resource_drafts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resource_drafts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      security_settings: {
        Row: {
          absolute_session_hours: number
          allow_public_signup: boolean
          idle_minutes_member: number
          idle_minutes_staff: number
          last_audit_export_at: string | null
          last_linter_check_at: string | null
          linter_open_findings: number | null
          mend_retention_days: number
          npp_url: string | null
          org_id: string
          show_hipaa_badge: boolean
          staff_absolute_session_hours: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          absolute_session_hours?: number
          allow_public_signup?: boolean
          idle_minutes_member?: number
          idle_minutes_staff?: number
          last_audit_export_at?: string | null
          last_linter_check_at?: string | null
          linter_open_findings?: number | null
          mend_retention_days?: number
          npp_url?: string | null
          org_id: string
          show_hipaa_badge?: boolean
          staff_absolute_session_hours?: number
          updated_at?: string
        }
        Update: {
          absolute_session_hours?: number
          allow_public_signup?: boolean
          idle_minutes_member?: number
          idle_minutes_staff?: number
          last_audit_export_at?: string | null
          last_linter_check_at?: string | null
          linter_open_findings?: number | null
          mend_retention_days?: number
          npp_url?: string | null
          org_id?: string
          show_hipaa_badge?: boolean
          staff_absolute_session_hours?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "security_settings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      session_credit_ledger: {
        Row: {
          created_at: string
          dedupe_key: string | null
          delta: number
          id: string
          is_test: boolean
          lot_id: string | null
          org_id: string
          product_id: string | null
          reason: string
          session_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dedupe_key?: string | null
          delta: number
          id?: string
          is_test?: boolean
          lot_id?: string | null
          org_id: string
          product_id?: string | null
          reason: string
          session_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          dedupe_key?: string | null
          delta?: number
          id?: string
          is_test?: boolean
          lot_id?: string | null
          org_id?: string
          product_id?: string | null
          reason?: string
          session_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_credit_ledger_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "session_credit_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_credit_ledger_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_credit_ledger_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_credit_ledger_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      session_credit_lots: {
        Row: {
          created_at: string
          dedupe_key: string | null
          id: string
          is_test: boolean
          org_id: string
          product_id: string | null
          purchase_id: string | null
          quantity: number
          session_type_id: string | null
          source: string
          therapist_id: string | null
          unit_price_cents: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dedupe_key?: string | null
          id?: string
          is_test?: boolean
          org_id: string
          product_id?: string | null
          purchase_id?: string | null
          quantity: number
          session_type_id?: string | null
          source?: string
          therapist_id?: string | null
          unit_price_cents: number
          user_id: string
        }
        Update: {
          created_at?: string
          dedupe_key?: string | null
          id?: string
          is_test?: boolean
          org_id?: string
          product_id?: string | null
          purchase_id?: string | null
          quantity?: number
          session_type_id?: string | null
          source?: string
          therapist_id?: string | null
          unit_price_cents?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_credit_lots_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_credit_lots_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_credit_lots_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_credit_lots_session_type_id_fkey"
            columns: ["session_type_id"]
            isOneToOne: false
            referencedRelation: "therapist_session_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_credit_lots_therapist_id_fkey"
            columns: ["therapist_id"]
            isOneToOne: false
            referencedRelation: "therapists"
            referencedColumns: ["id"]
          },
        ]
      }
      session_pricing: {
        Row: {
          checkout_url_pack: string | null
          checkout_url_single: string | null
          list_price_cents: number
          org_id: string
          pack_price_cents: number
          pack_threshold: number
          stripe_checkout_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          checkout_url_pack?: string | null
          checkout_url_single?: string | null
          list_price_cents?: number
          org_id: string
          pack_price_cents?: number
          pack_threshold?: number
          stripe_checkout_enabled?: boolean
          updated_at?: string
        }
        Update: {
          checkout_url_pack?: string | null
          checkout_url_single?: string | null
          list_price_cents?: number
          org_id?: string
          pack_price_cents?: number
          pack_threshold?: number
          stripe_checkout_enabled?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_pricing_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      session_schedule_tasks: {
        Row: {
          created_at: string
          id: string
          is_test: boolean
          lot_id: string
          org_id: string
          reason: string
          session_type_id: string
          sessions_owed: number
          status: string
          therapist_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_test?: boolean
          lot_id: string
          org_id: string
          reason?: string
          session_type_id: string
          sessions_owed: number
          status?: string
          therapist_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_test?: boolean
          lot_id?: string
          org_id?: string
          reason?: string
          session_type_id?: string
          sessions_owed?: number
          status?: string
          therapist_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_schedule_tasks_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: true
            referencedRelation: "session_credit_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_schedule_tasks_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_schedule_tasks_session_type_id_fkey"
            columns: ["session_type_id"]
            isOneToOne: false
            referencedRelation: "therapist_session_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_schedule_tasks_therapist_id_fkey"
            columns: ["therapist_id"]
            isOneToOne: false
            referencedRelation: "therapists"
            referencedColumns: ["id"]
          },
        ]
      }
      session_status_log: {
        Row: {
          actor: string | null
          created_at: string
          from_status: string | null
          id: string
          note: string | null
          org_id: string
          session_id: string
          to_status: string
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          created_at?: string
          from_status?: string | null
          id?: string
          note?: string | null
          org_id: string
          session_id: string
          to_status: string
        }
        Update: {
          actor?: string | null
          created_at?: string
          from_status?: string | null
          id?: string
          note?: string | null
          org_id?: string
          session_id?: string
          to_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_status_log_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_status_log_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      session_types: {
        Row: {
          active: boolean
          created_at: string
          duration_minutes: number
          ghl_calendar_id: string | null
          id: string
          name: string
          org_id: string
          price_cents: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          duration_minutes?: number
          ghl_calendar_id?: string | null
          id?: string
          name: string
          org_id: string
          price_cents?: number
        }
        Update: {
          active?: boolean
          created_at?: string
          duration_minutes?: number
          ghl_calendar_id?: string | null
          id?: string
          name?: string
          org_id?: string
          price_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "session_types_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      session_waitlist: {
        Row: {
          created_at: string
          id: string
          member_id: string
          note: string
          notified_at: string | null
          org_id: string
          preferred_days: number[]
          preferred_times: string[]
          status: string
          therapist_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          member_id: string
          note?: string
          notified_at?: string | null
          org_id: string
          preferred_days?: number[]
          preferred_times?: string[]
          status?: string
          therapist_id: string
        }
        Update: {
          created_at?: string
          id?: string
          member_id?: string
          note?: string
          notified_at?: string | null
          org_id?: string
          preferred_days?: number[]
          preferred_times?: string[]
          status?: string
          therapist_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_waitlist_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_waitlist_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_waitlist_therapist_id_fkey"
            columns: ["therapist_id"]
            isOneToOne: false
            referencedRelation: "therapists"
            referencedColumns: ["id"]
          },
        ]
      }
      sessions: {
        Row: {
          completed_at: string | null
          created_at: string
          ends_at: string | null
          ghl_appointment_id: string
          ghl_calendar_id: string | null
          ghl_contact_id: string | null
          hbt_amount_cents: number | null
          id: string
          is_test: boolean
          join_url: string | null
          member_user_id: string | null
          no_show_marked_at: string | null
          no_show_marked_by: string | null
          org_id: string
          paid_payment_id: string | null
          provider: string
          schedule_task_id: string | null
          session_price_cents: number | null
          session_type_id: string | null
          source: string
          starts_at: string
          status: Database["public"]["Enums"]["session_status"]
          therapist_amount_cents: number | null
          therapist_id: string | null
          therapist_pct: number | null
          therapist_session_type_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          ends_at?: string | null
          ghl_appointment_id?: string
          ghl_calendar_id?: string | null
          ghl_contact_id?: string | null
          hbt_amount_cents?: number | null
          id?: string
          is_test?: boolean
          join_url?: string | null
          member_user_id?: string | null
          no_show_marked_at?: string | null
          no_show_marked_by?: string | null
          org_id: string
          paid_payment_id?: string | null
          provider?: string
          schedule_task_id?: string | null
          session_price_cents?: number | null
          session_type_id?: string | null
          source?: string
          starts_at: string
          status?: Database["public"]["Enums"]["session_status"]
          therapist_amount_cents?: number | null
          therapist_id?: string | null
          therapist_pct?: number | null
          therapist_session_type_id?: string | null
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          ends_at?: string | null
          ghl_appointment_id?: string
          ghl_calendar_id?: string | null
          ghl_contact_id?: string | null
          hbt_amount_cents?: number | null
          id?: string
          is_test?: boolean
          join_url?: string | null
          member_user_id?: string | null
          no_show_marked_at?: string | null
          no_show_marked_by?: string | null
          org_id?: string
          paid_payment_id?: string | null
          provider?: string
          schedule_task_id?: string | null
          session_price_cents?: number | null
          session_type_id?: string | null
          source?: string
          starts_at?: string
          status?: Database["public"]["Enums"]["session_status"]
          therapist_amount_cents?: number | null
          therapist_id?: string | null
          therapist_pct?: number | null
          therapist_session_type_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sessions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_paid_payment_fk"
            columns: ["paid_payment_id"]
            isOneToOne: false
            referencedRelation: "payroll_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_schedule_task_id_fkey"
            columns: ["schedule_task_id"]
            isOneToOne: false
            referencedRelation: "session_schedule_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_session_type_id_fkey"
            columns: ["session_type_id"]
            isOneToOne: false
            referencedRelation: "session_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_therapist_id_fkey"
            columns: ["therapist_id"]
            isOneToOne: false
            referencedRelation: "therapists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_therapist_session_type_id_fkey"
            columns: ["therapist_session_type_id"]
            isOneToOne: false
            referencedRelation: "therapist_session_types"
            referencedColumns: ["id"]
          },
        ]
      }
      stripe_events: {
        Row: {
          attempts: number
          error: string | null
          id: string
          livemode: boolean
          payload: NonNullable<Json>
          processed_at: string | null
          purchase_id: string | null
          received_at: string
          status: string
          type: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          error?: string | null
          id: string
          livemode?: boolean
          payload: NonNullable<Json>
          processed_at?: string | null
          purchase_id?: string | null
          received_at?: string
          status?: string
          type: string
        }
        Update: {
          attempts?: number
          error?: string | null
          id?: string
          livemode?: boolean
          payload?: NonNullable<Json>
          processed_at?: string | null
          purchase_id?: string | null
          received_at?: string
          status?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "stripe_events_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      support_contact: {
        Row: {
          discovery_label: string
          discovery_url: string | null
          email: string | null
          help_text: string | null
          hours: string | null
          org_id: string
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          discovery_label?: string
          discovery_url?: string | null
          email?: string | null
          help_text?: string | null
          hours?: string | null
          org_id: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          discovery_label?: string
          discovery_url?: string | null
          email?: string | null
          help_text?: string | null
          hours?: string | null
          org_id?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_contact_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      therapist_links: {
        Row: {
          meeting_url: string | null
          org_id: string
          therapist_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          meeting_url?: string | null
          org_id: string
          therapist_id: string
          updated_at?: string
        }
        Update: {
          meeting_url?: string | null
          org_id?: string
          therapist_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "therapist_links_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "therapist_links_therapist_id_fkey"
            columns: ["therapist_id"]
            isOneToOne: true
            referencedRelation: "therapists"
            referencedColumns: ["id"]
          },
        ]
      }
      therapist_overrides: {
        Row: {
          created_at: string
          date: string
          hours: NonNullable<Json>
          id: string
          org_id: string
          therapist_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date: string
          hours?: NonNullable<Json>
          id?: string
          org_id: string
          therapist_id: string
        }
        Update: {
          created_at?: string
          date?: string
          hours?: NonNullable<Json>
          id?: string
          org_id?: string
          therapist_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "therapist_overrides_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "therapist_overrides_therapist_id_fkey"
            columns: ["therapist_id"]
            isOneToOne: false
            referencedRelation: "therapists"
            referencedColumns: ["id"]
          },
        ]
      }
      therapist_rates: {
        Row: {
          amount: number
          created_at: string
          effective_from: string
          id: string
          org_id: string
          rate_type: Database["public"]["Enums"]["rate_type"]
          session_type_id: string | null
          therapist_id: string
          therapist_pct: number
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string
          effective_from?: string
          id?: string
          org_id: string
          rate_type?: Database["public"]["Enums"]["rate_type"]
          session_type_id?: string | null
          therapist_id: string
          therapist_pct?: number
        }
        Update: {
          amount?: number
          created_at?: string
          effective_from?: string
          id?: string
          org_id?: string
          rate_type?: Database["public"]["Enums"]["rate_type"]
          session_type_id?: string | null
          therapist_id?: string
          therapist_pct?: number
        }
        Relationships: [
          {
            foreignKeyName: "therapist_rates_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "therapist_rates_session_type_id_fkey"
            columns: ["session_type_id"]
            isOneToOne: false
            referencedRelation: "session_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "therapist_rates_therapist_id_fkey"
            columns: ["therapist_id"]
            isOneToOne: false
            referencedRelation: "therapists"
            referencedColumns: ["id"]
          },
        ]
      }
      therapist_session_types: {
        Row: {
          active: boolean
          booking_mode: string
          bundle_discount_pct: number
          bundle_sizes: number[]
          created_at: string
          ghl_calendar_auto: boolean
          ghl_calendar_error: string | null
          ghl_calendar_id: string | null
          id: string
          is_standard: boolean
          minutes: number
          name: string
          org_id: string
          price_cents: number | null
          price_confirmed: boolean
          slug: string
          sold_separately: boolean
          sort: number
          therapist_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          booking_mode?: string
          bundle_discount_pct?: number
          bundle_sizes?: number[]
          created_at?: string
          ghl_calendar_auto?: boolean
          ghl_calendar_error?: string | null
          ghl_calendar_id?: string | null
          id?: string
          is_standard?: boolean
          minutes: number
          name: string
          org_id: string
          price_cents?: number | null
          price_confirmed?: boolean
          slug: string
          sold_separately?: boolean
          sort?: number
          therapist_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          booking_mode?: string
          bundle_discount_pct?: number
          bundle_sizes?: number[]
          created_at?: string
          ghl_calendar_auto?: boolean
          ghl_calendar_error?: string | null
          ghl_calendar_id?: string | null
          id?: string
          is_standard?: boolean
          minutes?: number
          name?: string
          org_id?: string
          price_cents?: number | null
          price_confirmed?: boolean
          slug?: string
          sold_separately?: boolean
          sort?: number
          therapist_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "therapist_session_types_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "therapist_session_types_therapist_id_fkey"
            columns: ["therapist_id"]
            isOneToOne: false
            referencedRelation: "therapists"
            referencedColumns: ["id"]
          },
        ]
      }
      therapists: {
        Row: {
          active: boolean
          buffer_minutes: number
          bundle_discount_pct: number
          bundle_sizes: number[]
          created_at: string
          display_name: string
          email: string | null
          ghl_calendar_id: string | null
          ghl_user_id: string | null
          id: string
          invite_status: string
          invited_at: string | null
          is_mock: boolean
          max_days_out: number
          min_notice_hours: number
          org_id: string
          photo_url: string | null
          session_minutes: number
          session_price_cents: number | null
          timezone: string
          title: string | null
          updated_at: string
          user_id: string | null
          weekly_hours: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          buffer_minutes?: number
          bundle_discount_pct?: number
          bundle_sizes?: number[]
          created_at?: string
          display_name: string
          email?: string | null
          ghl_calendar_id?: string | null
          ghl_user_id?: string | null
          id?: string
          invite_status?: string
          invited_at?: string | null
          is_mock?: boolean
          max_days_out?: number
          min_notice_hours?: number
          org_id: string
          photo_url?: string | null
          session_minutes?: number
          session_price_cents?: number | null
          timezone?: string
          title?: string | null
          updated_at?: string
          user_id?: string | null
          weekly_hours?: NonNullable<Json>
        }
        Update: {
          active?: boolean
          buffer_minutes?: number
          bundle_discount_pct?: number
          bundle_sizes?: number[]
          created_at?: string
          display_name?: string
          email?: string | null
          ghl_calendar_id?: string | null
          ghl_user_id?: string | null
          id?: string
          invite_status?: string
          invited_at?: string | null
          is_mock?: boolean
          max_days_out?: number
          min_notice_hours?: number
          org_id?: string
          photo_url?: string | null
          session_minutes?: number
          session_price_cents?: number | null
          timezone?: string
          title?: string | null
          updated_at?: string
          user_id?: string | null
          weekly_hours?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "therapists_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_events: {
        Row: {
          action: string | null
          course_identifier: string | null
          created_at: string
          email: string | null
          id: string
          message: string | null
          org_id: string | null
          payload: Json | null
          status: string
        }
        ComputedFields: never
        Insert: {
          action?: string | null
          course_identifier?: string | null
          created_at?: string
          email?: string | null
          id?: string
          message?: string | null
          org_id?: string | null
          payload?: Json | null
          status: string
        }
        Update: {
          action?: string | null
          course_identifier?: string | null
          created_at?: string
          email?: string | null
          id?: string
          message?: string | null
          org_id?: string | null
          payload?: Json | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_receipts: {
        Row: {
          created_at: string
          event_id: string
          org_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id: string
          org_id: string
        }
        Update: {
          created_at?: string
          event_id?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_receipts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      workshop_venue: {
        Row: {
          address: string
          amenities: string[]
          booking_url: string | null
          city: string
          gallery: NonNullable<Json>
          map_url: string | null
          name: string
          note: string | null
          org_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address: string
          amenities?: string[]
          booking_url?: string | null
          city: string
          gallery?: NonNullable<Json>
          map_url?: string | null
          name: string
          note?: string | null
          org_id: string
          updated_at?: string
        }
        Update: {
          address?: string
          amenities?: string[]
          booking_url?: string | null
          city?: string
          gallery?: NonNullable<Json>
          map_url?: string | null
          name?: string
          note?: string | null
          org_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "workshop_venue_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_admin_invite: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      admin_adjust_credits: {
        Args: { _delta: number; _reason: string; _user: string }
        Returns: number
      }
      audit_role: { Args: { _uid: string }; Returns: string }
      belongs_to_org: { Args: { _org: string; _uid: string }; Returns: boolean }
      book_session_tx: {
        Args: {
          _consume: boolean
          _ends: string
          _is_test?: boolean
          _org: string
          _provider: string
          _starts: string
          _therapist: string
          _ttype?: string
          _type: string
          _user: string
        }
        Returns: string
      }
      can_view_profile: {
        Args: { _profile: string; _viewer: string }
        Returns: boolean
      }
      cancel_session_tx: {
        Args: { _refund: boolean; _session: string }
        Returns: boolean
      }
      claim_mend_file_job: {
        Args: { _org: string; _source: string; _token: string }
        Returns: {
          ai_seconds: number
          attempts: number
          chunks_done: number
          chunks_total: number
          error: string | null
          lease_token: string | null
          lease_until: string | null
          org_id: string
          request_ids: Json | null
          seconds_done: number
          seconds_total: number
          source_id: string
          stage: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "mend_file_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_super_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      commit_mend_embedding_batch: {
        Args: {
          _org: string
          _rows: Json
          _source: string
          _start: number
          _token: string
          _total: number
        }
        Returns: boolean
      }
      commit_mend_transcript_batch: {
        Args: {
          _end: number
          _org: string
          _source: string
          _text: string
          _token: string
          _total: number
        }
        Returns: boolean
      }
      consume_session_credits: {
        Args: {
          _n: number
          _org: string
          _product?: string
          _reason: string
          _user: string
        }
        Returns: number
      }
      delete_test_data: { Args: { _org: string }; Returns: number }
      enqueue_ghl_event: {
        Args: {
          _dedupe: string
          _event: string
          _org: string
          _payload: Json
          _user: string
        }
        Returns: undefined
      }
      event_join_urls: {
        Args: Record<PropertyKey, never>
        Returns: {
          event_id: string
          join_url: string
        }[]
      }
      free_tool_auth_lookup: { Args: { _email: string }; Returns: string }
      free_tool_staff_account: { Args: { _uid: string }; Returns: boolean }
      free_tools_counts: { Args: { _org: string }; Returns: Json }
      free_tools_payload_retention: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      grant_all_free_resources: {
        Args: { _org: string; _source: string; _user: string }
        Returns: undefined
      }
      grant_session_lot: {
        Args: {
          _dedupe: string
          _is_test?: boolean
          _org: string
          _product: string
          _qty: number
          _session_type?: string
          _source: string
          _therapist?: string
          _unit_cents: number
          _user: string
        }
        Returns: string
      }
      guide_claim_question: {
        Args: { _limit: number; _session: string }
        Returns: boolean
      }
      guide_widget_retention: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      has_collection_access: {
        Args: { _collection: string; _uid: string }
        Returns: boolean
      }
      has_course_access: {
        Args: { _course: string; _uid: string }
        Returns: boolean
      }
      has_event_access: {
        Args: { _event: string; _uid: string }
        Returns: boolean
      }
      has_free_resources_access: { Args: { _org: string }; Returns: boolean }
      has_podcast_access: {
        Args: { _org: string; _uid: string }
        Returns: boolean
      }
      hit_rate_limit: {
        Args: { _key: string; _limit: number; _window_seconds: number }
        Returns: boolean
      }
      is_org_admin: { Args: { _org: string; _uid: string }; Returns: boolean }
      is_org_member: { Args: { _org: string; _uid: string }; Returns: boolean }
      is_partner: { Args: { _uid: string }; Returns: boolean }
      is_super_admin: { Args: { _uid: string }; Returns: boolean }
      is_therapist: {
        Args: { _therapist: string; _uid: string }
        Returns: boolean
      }
      lot_remaining: { Args: { _lot: string }; Returns: number }
      mark_period_paid: {
        Args: {
          _from: string
          _paid_on: string
          _period_end: string
          _period_start: string
          _reference: string
          _therapist: string
          _to: string
        }
        Returns: string
      }
      match_mend_chunks: {
        Args: { _count?: number; _embedding: string; _org: string }
        Returns: {
          content: string
          id: string
          similarity: number
          source_id: string
        }[]
      }
      match_mend_chunks_scoped: {
        Args: {
          _count: number
          _embedding: string
          _org: string
          _owned: string[]
          _scope: string
          _uid: string
        }
        Returns: {
          content: string
          id: string
          similarity: number
          source_id: string
        }[]
      }
      match_mend_locked_sources: {
        Args: {
          _embedding: string
          _org: string
          _owned: string[]
          _uid: string
        }
        Returns: {
          similarity: number
          source_id: string
        }[]
      }
      mend_admin_usage: { Args: { _org: string }; Returns: Json }
      mend_consume_daily_message: { Args: { _org: string }; Returns: number }
      mend_count_nudge: { Args: { _org: string }; Returns: undefined }
      mend_has_access: {
        Args: { _org: string; _uid: string }
        Returns: boolean
      }
      mend_has_consent: {
        Args: { _org: string; _uid: string }
        Returns: boolean
      }
      mend_owned_products: {
        Args: { _org: string; _uid: string }
        Returns: string[]
      }
      mend_retention_cleanup: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      mend_source_allowed: {
        Args: {
          _lesson: string
          _owned: string[]
          _products: string[]
          _scope: string
          _tier: string
          _uid: string
        }
        Returns: boolean
      }
      mfa_ok: { Args: Record<PropertyKey, never>; Returns: boolean }
      my_credits_by_therapist: {
        Args: { _org: string }
        Returns: {
          booking_mode: string
          display_name: string
          has_calendar: boolean
          is_standard: boolean
          minutes: number
          remaining: number
          session_type_id: string
          therapist_id: string
          type_name: string
        }[]
      }
      my_next_session: {
        Args: Record<PropertyKey, never>
        Returns: {
          ends_at: string
          has_link: boolean
          join_url: string
          session_id: string
          starts_at: string
          therapist_name: string
          timezone: string
        }[]
      }
      my_staff_roles: { Args: Record<PropertyKey, never>; Returns: Json }
      org_module_enabled: {
        Args: { _module: string; _org: string }
        Returns: boolean
      }
      partner_sessions: {
        Args: { _from: string; _to: string }
        Returns: {
          client_email: string
          client_name: string
          ends_at: string
          id: string
          is_test: boolean
          join_url: string
          paid: boolean
          session_type: string
          starts_at: string
          status: Database["public"]["Enums"]["session_status"]
          therapist_amount_cents: number
        }[]
      }
      partner_set_time_off: {
        Args: { _date: string; _off: boolean }
        Returns: undefined
      }
      partner_update_availability: {
        Args: { _meeting_url: string; _tz: string; _weekly: Json }
        Returns: undefined
      }
      public_trust_settings: {
        Args: Record<PropertyKey, never>
        Returns: {
          npp_url: string
          show_hipaa_badge: boolean
        }[]
      }
      public_workshop_dates: {
        Args: { _origin: string; _slug: string }
        Returns: Json
      }
      record_download_access: { Args: { _file: string }; Returns: undefined }
      record_job_run: {
        Args: { _job: string; _ok: boolean; _result: Json; _trigger: string }
        Returns: undefined
      }
      reopen_payroll_payment: { Args: { _payment: string }; Returns: undefined }
      request_workshop_date:
        | { Args: { _date: string; _event: string }; Returns: string }
        | {
            Args: { _attendance: string; _date: string; _event: string }
            Returns: string
          }
      reset_waitlist_notifications: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      resolve_portal_hostname: {
        Args: { _hostname: string }
        Returns: {
          accent_color: string
          background_color: string
          favicon_url: string
          font_family: string
          hostname: string
          logo_url: string
          name: string
          organization_id: string
          portal_name: string
          slug: string
        }[]
      }
      reverse_no_show: {
        Args: { _note?: string; _session: string }
        Returns: boolean
      }
      run_mend_retention_job: { Args: { _trigger?: string }; Returns: number }
      schedule_task_book: {
        Args: {
          _ends: string[]
          _provider?: string
          _starts: string[]
          _task: string
        }
        Returns: string[]
      }
      session_credit_balance: { Args: { _org: string }; Returns: number }
      set_module_requires_entitlement: {
        Args: { _module: string; _org: string; _value: boolean }
        Returns: undefined
      }
      super_admin_exists: { Args: Record<PropertyKey, never>; Returns: boolean }
      team_active_admin_count: { Args: { _org: string }; Returns: number }
      team_add_admin: {
        Args: {
          _actor: string
          _org: string
          _pending: boolean
          _target: string
        }
        Returns: string
      }
      team_is_admin: { Args: { _uid: string }; Returns: boolean }
      team_remove_admin: {
        Args: { _actor: string; _org: string; _target: string }
        Returns: string
      }
      team_resend_invite: {
        Args: { _actor: string; _target: string }
        Returns: undefined
      }
      therapist_set_status: {
        Args: {
          _session: string
          _status: Database["public"]["Enums"]["session_status"]
        }
        Returns: undefined
      }
      therapist_waitlist: {
        Args: Record<PropertyKey, never>
        Returns: {
          client_name: string
          created_at: string
          id: string
          preferred_days: number[]
          preferred_times: string[]
          status: string
          therapist_id: string
        }[]
      }
      verify_cron_token: {
        Args: { _name: string; _token: string }
        Returns: boolean
      }
      workshop_date_bookable: {
        Args: { _attendance: string; _date: string; _user?: string }
        Returns: boolean
      }
      workshop_registration_open: {
        Args: {
          _at?: string
          _closes: string
          _opens: string
          _starts: string
          _timezone: string
        }
        Returns: boolean
      }
      workshop_seats_left: {
        Args: { _attendance: string; _date: string; _except_user?: string }
        Returns: number
      }
    }
    Enums: {
      access_source: "manual" | "ghl" | "migration" | "api" | "stripe"
      access_status: "active" | "revoked"
      org_role: "client_admin" | "member"
      pub_status: "draft" | "published"
      rate_type: "per_session" | "per_hour"
      session_status:
        | "booked"
        | "confirmed"
        | "completed"
        | "no_show"
        | "cancelled"
      video_type: "none" | "upload" | "embed"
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
      access_source: ["manual", "ghl", "migration", "api", "stripe"],
      access_status: ["active", "revoked"],
      org_role: ["client_admin", "member"],
      pub_status: ["draft", "published"],
      rate_type: ["per_session", "per_hour"],
      session_status: [
        "booked",
        "confirmed",
        "completed",
        "no_show",
        "cancelled",
      ],
      video_type: ["none", "upload", "embed"],
    },
  },
} as const
