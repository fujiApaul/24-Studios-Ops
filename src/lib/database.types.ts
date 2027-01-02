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
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      addons: {
        Row: {
          available_from: string | null
          available_until: string | null
          category: string
          id: string
          is_active: boolean
          name: string
          price: number
          requires_editing: boolean
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          available_from?: string | null
          available_until?: string | null
          category: string
          id?: string
          is_active?: boolean
          name: string
          price: number
          requires_editing?: boolean
          sort_order?: number
        }
        Update: {
          available_from?: string | null
          available_until?: string | null
          category?: string
          id?: string
          is_active?: boolean
          name?: string
          price?: number
          requires_editing?: boolean
          sort_order?: number
        }
        Relationships: []
      }
      attendance_overrides: {
        Row: {
          day_credit: number
          id: string
          is_active: boolean
          multiplier: number
          note: string | null
          status: string
          updated_at: string
          updated_by: string
          user_id: string
          work_date: string
        }
        ComputedFields: never
        Insert: {
          day_credit: number
          id?: string
          is_active?: boolean
          multiplier?: number
          note?: string | null
          status: string
          updated_at?: string
          updated_by: string
          user_id: string
          work_date: string
        }
        Update: {
          day_credit?: number
          id?: string
          is_active?: boolean
          multiplier?: number
          note?: string | null
          status?: string
          updated_at?: string
          updated_by?: string
          user_id?: string
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_overrides_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_overrides_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      backdrops: {
        Row: {
          available_from: string | null
          available_until: string | null
          backdrop_type: string
          hex_color: string
          id: string
          is_active: boolean
          name: string
          sort_order: number
          status: string
        }
        ComputedFields: never
        Insert: {
          available_from?: string | null
          available_until?: string | null
          backdrop_type?: string
          hex_color: string
          id?: string
          is_active?: boolean
          name: string
          sort_order?: number
          status?: string
        }
        Update: {
          available_from?: string | null
          available_until?: string | null
          backdrop_type?: string
          hex_color?: string
          id?: string
          is_active?: boolean
          name?: string
          sort_order?: number
          status?: string
        }
        Relationships: []
      }
      order_backdrops: {
        Row: {
          backdrop_id: string
          backdrop_name_snapshot: string
          id: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          backdrop_id: string
          backdrop_name_snapshot: string
          id?: string
          order_id: string
        }
        Update: {
          backdrop_id?: string
          backdrop_name_snapshot?: string
          id?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_backdrops_backdrop_id_fkey"
            columns: ["backdrop_id"]
            isOneToOne: false
            referencedRelation: "backdrops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_backdrops_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          id: string
          item_id: string
          item_name_snapshot: string
          item_type: string
          line_total: number
          order_id: string
          quantity: number
          unit_price_snapshot: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          item_id: string
          item_name_snapshot: string
          item_type: string
          line_total: number
          order_id: string
          quantity: number
          unit_price_snapshot: number
        }
        Update: {
          id?: string
          item_id?: string
          item_name_snapshot?: string
          item_type?: string
          line_total?: number
          order_id?: string
          quantity?: number
          unit_price_snapshot?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_payments: {
        Row: {
          amount: number
          id: string
          notes: string | null
          order_id: string
          paid_at: string
          payment_kind: string
          payment_method: string
          recorded_by: string
          work_date: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          id?: string
          notes?: string | null
          order_id: string
          paid_at?: string
          payment_kind: string
          payment_method: string
          recorded_by: string
          work_date: string
        }
        Update: {
          amount?: number
          id?: string
          notes?: string | null
          order_id?: string
          paid_at?: string
          payment_kind?: string
          payment_method?: string
          recorded_by?: string
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_payments_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      order_promotions: {
        Row: {
          discount_applied: number
          freebie_snapshot: string | null
          id: string
          order_id: string
          promo_name_snapshot: string
          promo_type_snapshot: string
          promotion_id: string
        }
        ComputedFields: never
        Insert: {
          discount_applied?: number
          freebie_snapshot?: string | null
          id?: string
          order_id: string
          promo_name_snapshot: string
          promo_type_snapshot: string
          promotion_id: string
        }
        Update: {
          discount_applied?: number
          freebie_snapshot?: string | null
          id?: string
          order_id?: string
          promo_name_snapshot?: string
          promo_type_snapshot?: string
          promotion_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_promotions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_promotions_promotion_id_fkey"
            columns: ["promotion_id"]
            isOneToOne: false
            referencedRelation: "promotions"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          amount_paid: number
          booking_type: string
          created_at: string
          created_by: string
          customer_name: string
          discount_amount: number
          eligible_heads: number
          id: string
          id_verified: boolean
          notes: string | null
          order_no: string
          parent_order_id: string | null
          payment_method: string
          payment_status: string
          session_at: string
          subtotal_amount: number
          total_amount: number
          total_pax: number
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
          voucher_notes: string | null
          work_date: string
        }
        ComputedFields: never
        Insert: {
          amount_paid: number
          booking_type?: string
          created_at?: string
          created_by: string
          customer_name: string
          discount_amount?: number
          eligible_heads?: number
          id?: string
          id_verified?: boolean
          notes?: string | null
          order_no: string
          parent_order_id?: string | null
          payment_method: string
          payment_status: string
          session_at?: string
          subtotal_amount: number
          total_amount: number
          total_pax?: number
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
          voucher_notes?: string | null
          work_date: string
        }
        Update: {
          amount_paid?: number
          booking_type?: string
          created_at?: string
          created_by?: string
          customer_name?: string
          discount_amount?: number
          eligible_heads?: number
          id?: string
          id_verified?: boolean
          notes?: string | null
          order_no?: string
          parent_order_id?: string | null
          payment_method?: string
          payment_status?: string
          session_at?: string
          subtotal_amount?: number
          total_amount?: number
          total_pax?: number
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
          voucher_notes?: string | null
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_parent_order_id_fkey"
            columns: ["parent_order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      packages: {
        Row: {
          allow_promotions: boolean
          allowed_backdrop_ids: string[] | null
          available_from: string | null
          available_until: string | null
          badge_label: string | null
          category: string
          duration_mins: number
          id: string
          included_backdrops_limit: number | null
          included_pets: number
          included_polaroids: number
          included_postcards: number
          included_strips: number
          is_active: boolean
          max_pax: number
          min_pax: number
          name: string
          perks_summary: string | null
          price: number
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          allow_promotions?: boolean
          allowed_backdrop_ids?: string[] | null
          available_from?: string | null
          available_until?: string | null
          badge_label?: string | null
          category: string
          duration_mins: number
          id?: string
          included_backdrops_limit?: number | null
          included_pets?: number
          included_polaroids?: number
          included_postcards?: number
          included_strips?: number
          is_active?: boolean
          max_pax?: number
          min_pax?: number
          name: string
          perks_summary?: string | null
          price: number
          sort_order?: number
        }
        Update: {
          allow_promotions?: boolean
          allowed_backdrop_ids?: string[] | null
          available_from?: string | null
          available_until?: string | null
          badge_label?: string | null
          category?: string
          duration_mins?: number
          id?: string
          included_backdrops_limit?: number | null
          included_pets?: number
          included_polaroids?: number
          included_postcards?: number
          included_strips?: number
          is_active?: boolean
          max_pax?: number
          min_pax?: number
          name?: string
          perks_summary?: string | null
          price?: number
          sort_order?: number
        }
        Relationships: []
      }
      payroll_adjustments: {
        Row: {
          amount: number
          created_at: string
          created_by: string
          effective_date: string
          id: string
          is_active: boolean
          reason: string
          type: string
          user_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by: string
          effective_date: string
          id?: string
          is_active?: boolean
          reason: string
          type: string
          user_id: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string
          effective_date?: string
          id?: string
          is_active?: boolean
          reason?: string
          type?: string
          user_id?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payroll_adjustments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_adjustments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_adjustments_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_run_items: {
        Row: {
          additions_total: number
          base_pay: number
          daily_rate_snapshot: number
          deductions_total: number
          full_days_count: number
          half_days_count: number
          id: string
          net_estimated_pay: number
          override_days_count: number
          paid_days_total: number
          run_id: string
          total_worked_hours: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          additions_total?: number
          base_pay?: number
          daily_rate_snapshot: number
          deductions_total?: number
          full_days_count?: number
          half_days_count?: number
          id?: string
          net_estimated_pay?: number
          override_days_count?: number
          paid_days_total?: number
          run_id: string
          total_worked_hours?: number
          user_id: string
        }
        Update: {
          additions_total?: number
          base_pay?: number
          daily_rate_snapshot?: number
          deductions_total?: number
          full_days_count?: number
          half_days_count?: number
          id?: string
          net_estimated_pay?: number
          override_days_count?: number
          paid_days_total?: number
          run_id?: string
          total_worked_hours?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_run_items_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_run_items_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_runs: {
        Row: {
          created_at: string
          finalized_at: string | null
          finalized_by: string | null
          id: string
          notes: string | null
          period_end: string
          period_start: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          finalized_at?: string | null
          finalized_by?: string | null
          id?: string
          notes?: string | null
          period_end: string
          period_start: string
          status?: string
        }
        Update: {
          created_at?: string
          finalized_at?: string | null
          finalized_by?: string | null
          id?: string
          notes?: string | null
          period_end?: string
          period_start?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_runs_finalized_by_fkey"
            columns: ["finalized_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          address: string | null
          avatar_url: string | null
          birthdate: string | null
          created_at: string
          daily_rate: number
          email: string
          emergency_contact_name: string | null
          emergency_contact_phone: string | null
          full_name: string
          hired_at: string | null
          id: string
          is_active: boolean
          job_title: string | null
          phone: string | null
          role: string
          schedule_color: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          avatar_url?: string | null
          birthdate?: string | null
          created_at?: string
          daily_rate?: number
          email: string
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          full_name: string
          hired_at?: string | null
          id: string
          is_active?: boolean
          job_title?: string | null
          phone?: string | null
          role?: string
          schedule_color?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          avatar_url?: string | null
          birthdate?: string | null
          created_at?: string
          daily_rate?: number
          email?: string
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          full_name?: string
          hired_at?: string | null
          id?: string
          is_active?: boolean
          job_title?: string | null
          phone?: string | null
          role?: string
          schedule_color?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      promotions: {
        Row: {
          applies_to_categories: string[] | null
          applies_to_package_ids: string[] | null
          code: string | null
          created_at: string
          discount_value: number
          ends_at: string | null
          freebie_label: string | null
          id: string
          is_active: boolean
          max_redemptions: number | null
          name: string
          promo_type: string
          requires_id: boolean
          requires_paid_booking: boolean
          starts_at: string | null
        }
        ComputedFields: never
        Insert: {
          applies_to_categories?: string[] | null
          applies_to_package_ids?: string[] | null
          code?: string | null
          created_at?: string
          discount_value?: number
          ends_at?: string | null
          freebie_label?: string | null
          id?: string
          is_active?: boolean
          max_redemptions?: number | null
          name: string
          promo_type: string
          requires_id?: boolean
          requires_paid_booking?: boolean
          starts_at?: string | null
        }
        Update: {
          applies_to_categories?: string[] | null
          applies_to_package_ids?: string[] | null
          code?: string | null
          created_at?: string
          discount_value?: number
          ends_at?: string | null
          freebie_label?: string | null
          id?: string
          is_active?: boolean
          max_redemptions?: number | null
          name?: string
          promo_type?: string
          requires_id?: boolean
          requires_paid_booking?: boolean
          starts_at?: string | null
        }
        Relationships: []
      }
      shifts: {
        Row: {
          created_at: string
          created_by: string
          end_time: string
          id: string
          is_active: boolean
          notes: string | null
          role_label: string
          shift_date: string
          start_time: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          end_time: string
          id?: string
          is_active?: boolean
          notes?: string | null
          role_label?: string
          shift_date: string
          start_time: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          end_time?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          role_label?: string
          shift_date?: string
          start_time?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shifts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      studio_settings: {
        Row: {
          auto_create_kanban_on_order: boolean
          currency_code: string
          default_reservation_fee: number
          digital_delivery_sla_hours: number
          full_day_min_hours: number
          half_day_min_hours: number
          id: number
          studio_name: string
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auto_create_kanban_on_order?: boolean
          currency_code?: string
          default_reservation_fee?: number
          digital_delivery_sla_hours?: number
          full_day_min_hours?: number
          half_day_min_hours?: number
          id: number
          studio_name?: string
          timezone?: string
          updated_at?: string
        }
        Update: {
          auto_create_kanban_on_order?: boolean
          currency_code?: string
          default_reservation_fee?: number
          digital_delivery_sla_hours?: number
          full_day_min_hours?: number
          half_day_min_hours?: number
          id?: number
          studio_name?: string
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      task_templates: {
        Row: {
          created_at: string
          created_by: string | null
          days_of_week: number[]
          default_assignee_id: string | null
          description: string | null
          id: string
          is_active: boolean
          priority: string
          sort_order: number
          task_type: string
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          days_of_week?: number[]
          default_assignee_id?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          priority?: string
          sort_order?: number
          task_type?: string
          title: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          days_of_week?: number[]
          default_assignee_id?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          priority?: string
          sort_order?: number
          task_type?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_templates_default_assignee_id_fkey"
            columns: ["default_assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          assignee_id: string | null
          completed_at: string | null
          completed_by: string | null
          created_at: string
          created_by: string
          description: string | null
          due_at: string | null
          id: string
          is_archived: boolean
          order_id: string | null
          position: number
          priority: string
          scheduled_date: string
          shoot_stage: string | null
          status: string
          task_type: string
          template_id: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          assignee_id?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by: string
          description?: string | null
          due_at?: string | null
          id?: string
          is_archived?: boolean
          order_id?: string | null
          position?: number
          priority?: string
          scheduled_date?: string
          shoot_stage?: string | null
          status?: string
          task_type?: string
          template_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          assignee_id?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string
          description?: string | null
          due_at?: string | null
          id?: string
          is_archived?: boolean
          order_id?: string | null
          position?: number
          priority?: string
          scheduled_date?: string
          shoot_stage?: string | null
          status?: string
          task_type?: string
          template_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "task_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      time_logs: {
        Row: {
          admin_note: string | null
          break_mins: number
          clock_in: string
          clock_out: string | null
          created_at: string
          edited_at: string | null
          edited_by: string | null
          id: string
          source: string
          user_id: string
          work_date: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          break_mins?: number
          clock_in?: string
          clock_out?: string | null
          created_at?: string
          edited_at?: string | null
          edited_by?: string | null
          id?: string
          source?: string
          user_id: string
          work_date: string
        }
        Update: {
          admin_note?: string | null
          break_mins?: number
          clock_in?: string
          clock_out?: string | null
          created_at?: string
          edited_at?: string | null
          edited_by?: string | null
          id?: string
          source?: string
          user_id?: string
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "time_logs_edited_by_fkey"
            columns: ["edited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_edit_time_log: {
        Args: {
          p_admin_note?: string
          p_break_mins?: number
          p_clock_in: string
          p_clock_out: string | null
          p_time_log_id: string
        }
        Returns: {
          admin_note: string | null
          break_mins: number
          clock_in: string
          clock_out: string | null
          created_at: string
          edited_at: string | null
          edited_by: string | null
          id: string
          source: string
          user_id: string
          work_date: string
        }
        SetofOptions: {
          from: "*"
          to: "time_logs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      archive_task: {
        Args: { p_task_id: string }
        Returns: undefined
      }
      can_read_order: { Args: { p_order_id: string }; Returns: boolean }
      clear_attendance_override: {
        Args: {
          p_reason?: string
          p_user_id: string
          p_work_date: string
        }
        Returns: undefined
      }
      claim_unassigned_task: {
        Args: { p_task_id: string }
        Returns: {
          archived_at: string | null
          archived_by: string | null
          assignee_id: string | null
          completed_at: string | null
          completed_by: string | null
          created_at: string
          created_by: string
          description: string | null
          due_at: string | null
          id: string
          is_archived: boolean
          order_id: string | null
          position: number
          priority: string
          scheduled_date: string
          shoot_stage: string | null
          status: string
          task_type: string
          template_id: string | null
          title: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "tasks"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      clock_in: {
        Args: { p_source?: string }
        Returns: {
          admin_note: string | null
          break_mins: number
          clock_in: string
          clock_out: string | null
          created_at: string
          edited_at: string | null
          edited_by: string | null
          id: string
          source: string
          user_id: string
          work_date: string
        }
        SetofOptions: {
          from: "*"
          to: "time_logs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      clock_out: {
        Args: { p_break_mins?: number }
        Returns: {
          admin_note: string | null
          break_mins: number
          clock_in: string
          clock_out: string | null
          created_at: string
          edited_at: string | null
          edited_by: string | null
          id: string
          source: string
          user_id: string
          work_date: string
        }
        SetofOptions: {
          from: "*"
          to: "time_logs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      compute_payroll_preview: {
        Args: { p_end: string; p_start: string }
        Returns: Json
      }
      create_payroll_adjustment: {
        Args: {
          p_amount: number
          p_effective_date: string
          p_reason: string
          p_type: string
          p_user_id: string
        }
        Returns: {
          amount: number
          created_at: string
          created_by: string
          effective_date: string
          id: string
          is_active: boolean
          reason: string
          type: string
          user_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "payroll_adjustments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_pos_order: {
        Args: {
          p_addons?: Json
          p_amount_paid?: number
          p_backdrop_ids?: string[]
          p_booking_type?: string
          p_create_task?: boolean
          p_customer_name?: string
          p_due_at?: string
          p_eligible_heads?: number
          p_id_verified?: boolean
          p_manual_discount_amount?: number
          p_notes?: string
          p_package_id?: string
          p_parent_order_id?: string
          p_payment_method?: string
          p_payment_status?: string
          p_promotion_ids?: string[]
          p_session_at?: string
          p_task_assignee_id?: string
          p_total_pax?: number
          p_voucher_notes?: string
        }
        Returns: Json
      }
      finalize_payroll_run: {
        Args: { p_end: string; p_notes?: string; p_start: string }
        Returns: string
      }
      get_active_promotions: {
        Args: Record<PropertyKey, never>
        Returns: {
          applies_to_categories: string[]
          applies_to_package_ids: string[]
          code: string
          discount_value: number
          ends_at: string
          freebie_label: string
          id: string
          max_redemptions: number
          name: string
          promo_type: string
          redemptions_remaining: number
          redemptions_used: number
          requires_id: boolean
          requires_paid_booking: boolean
          starts_at: string
        }[]
      }
      get_daily_attendance_summary: {
        Args: { p_end: string; p_start: string; p_user_id?: string }
        Returns: {
          day_credit: number
          derived_status: string
          full_name: string
          has_open_log: boolean
          is_override: boolean
          multiplier: number
          override_note: string
          user_id: string
          work_date: string
          worked_hours: number
          worked_minutes: number
        }[]
      }
      get_dashboard_summary: {
        Args: { p_end: string; p_start: string }
        Returns: Json
      }
      get_linkable_pos_orders: {
        Args: { p_search?: string }
        Returns: {
          allow_promotions: boolean
          allowed_backdrop_ids: string[] | null
          booking_type: string
          customer_name: string
          existing_backdrop_ids: string[]
          existing_extra_backdrop_qty: number
          id: string
          included_backdrops_limit: number | null
          order_no: string
          package_id: string | null
          package_name: string | null
          payment_status: string
          session_at: string
          total_pax: number
          work_date: string
        }[]
      }
      get_staff_directory: {
        Args: Record<PropertyKey, never>
        Returns: {
          full_name: string
          id: string
          is_active: boolean
          role: string
          schedule_color: string | null
        }[]
      }
      has_payroll_item_in_run: { Args: { p_run_id: string }; Returns: boolean }
      is_active_user: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_date_in_finalized_payroll: {
        Args: { p_date: string }
        Returns: boolean
      }
      move_task_status: {
        Args: {
          p_position?: number
          p_shoot_stage?: string
          p_status: string
          p_task_id: string
        }
        Returns: {
          archived_at: string | null
          archived_by: string | null
          assignee_id: string | null
          completed_at: string | null
          completed_by: string | null
          created_at: string
          created_by: string
          description: string | null
          due_at: string | null
          id: string
          is_archived: boolean
          order_id: string | null
          position: number
          priority: string
          scheduled_date: string
          shoot_stage: string | null
          status: string
          task_type: string
          template_id: string | null
          title: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "tasks"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      record_order_payment: {
        Args: {
          p_additional_amount: number
          p_notes?: string
          p_order_id: string
          p_payment_method: string
        }
        Returns: Json
      }
      spawn_daily_tasks: { Args: { p_target_date?: string }; Returns: Json }
      studio_today: { Args: Record<PropertyKey, never>; Returns: string }
      studio_tz: { Args: Record<PropertyKey, never>; Returns: string }
      update_backdrop_status: {
        Args: { p_backdrop_id: string; p_status: string }
        Returns: undefined
      }
      update_my_profile: {
        Args: {
          p_address?: string | null
          p_avatar_url?: string | null
          p_birthdate?: string | null
          p_clear_avatar?: boolean
          p_emergency_contact_name?: string | null
          p_emergency_contact_phone?: string | null
          p_full_name: string
          p_phone?: string | null
        }
        Returns: {
          address: string | null
          avatar_url: string | null
          birthdate: string | null
          created_at: string
          daily_rate: number
          email: string
          emergency_contact_name: string | null
          emergency_contact_phone: string | null
          full_name: string
          hired_at: string | null
          id: string
          is_active: boolean
          job_title: string | null
          phone: string | null
          role: string
          schedule_color: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_staff_schedule_color: {
        Args: { p_color: string | null; p_user_id: string }
        Returns: undefined
      }
      upsert_attendance_override: {
        Args: {
          p_day_credit: number
          p_multiplier?: number
          p_note?: string
          p_status: string
          p_user_id: string
          p_work_date: string
        }
        Returns: {
          day_credit: number
          id: string
          is_active: boolean
          multiplier: number
          note: string | null
          status: string
          updated_at: string
          updated_by: string
          user_id: string
          work_date: string
        }
        SetofOptions: {
          from: "*"
          to: "attendance_overrides"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      void_order: {
        Args: { p_order_id: string; p_void_reason: string }
        Returns: undefined
      }
      void_payroll_adjustment: {
        Args: { p_adjustment_id: string; p_void_reason?: string }
        Returns: {
          amount: number
          created_at: string
          created_by: string
          effective_date: string
          id: string
          is_active: boolean
          reason: string
          type: string
          user_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "payroll_adjustments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
