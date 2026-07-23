export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      categories: {
        Row: {
          created_at: string
          id: string
          name: string
          position: number
          room_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          position: number
          room_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          position?: number
          room_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "categories_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_image_upload_reservations: {
        Row: {
          created_at: string
          expires_at: string
          host_user_id: string
          image_id: string
          room_id: string
          state: string
          storage_path: string
        }
        Insert: {
          created_at?: string
          expires_at?: string
          host_user_id: string
          image_id: string
          room_id: string
          state?: string
          storage_path: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          host_user_id?: string
          image_id?: string
          room_id?: string
          state?: string
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "menu_image_upload_reservations_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_images: {
        Row: {
          byte_size: number | null
          created_at: string
          failure_reason: string | null
          height: number | null
          id: string
          mime_type: string
          position: number
          recognition_status: string
          room_id: string
          storage_path: string
          updated_at: string
          width: number | null
        }
        Insert: {
          byte_size?: number | null
          created_at?: string
          failure_reason?: string | null
          height?: number | null
          id?: string
          mime_type?: string
          position: number
          recognition_status?: string
          room_id: string
          storage_path: string
          updated_at?: string
          width?: number | null
        }
        Update: {
          byte_size?: number | null
          created_at?: string
          failure_reason?: string | null
          height?: number | null
          id?: string
          mime_type?: string
          position?: number
          recognition_status?: string
          room_id?: string
          storage_path?: string
          updated_at?: string
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "menu_images_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_items: {
        Row: {
          base_price_twd: number
          category_id: string
          created_at: string
          description: string | null
          id: string
          is_available: boolean
          name: string
          position: number
          room_id: string
          updated_at: string
        }
        Insert: {
          base_price_twd: number
          category_id: string
          created_at?: string
          description?: string | null
          id?: string
          is_available?: boolean
          name: string
          position: number
          room_id: string
          updated_at?: string
        }
        Update: {
          base_price_twd?: number
          category_id?: string
          created_at?: string
          description?: string | null
          id?: string
          is_available?: boolean
          name?: string
          position?: number
          room_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "menu_items_room_category_fkey"
            columns: ["room_id", "category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["room_id", "id"]
          },
          {
            foreignKeyName: "menu_items_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_options: {
        Row: {
          created_at: string
          id: string
          name: string
          option_group_id: string
          position: number
          price_delta_twd: number
          room_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          option_group_id: string
          position: number
          price_delta_twd?: number
          room_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          option_group_id?: string
          position?: number
          price_delta_twd?: number
          room_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "menu_options_room_group_fkey"
            columns: ["room_id", "option_group_id"]
            isOneToOne: false
            referencedRelation: "option_groups"
            referencedColumns: ["room_id", "id"]
          },
          {
            foreignKeyName: "menu_options_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      option_groups: {
        Row: {
          created_at: string
          id: string
          max_select: number
          menu_item_id: string
          min_select: number
          name: string
          position: number
          room_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          max_select?: number
          menu_item_id: string
          min_select?: number
          name: string
          position: number
          room_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          max_select?: number
          menu_item_id?: string
          min_select?: number
          name?: string
          position?: number
          room_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "option_groups_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "option_groups_room_item_fkey"
            columns: ["room_id", "menu_item_id"]
            isOneToOne: false
            referencedRelation: "menu_items"
            referencedColumns: ["room_id", "id"]
          },
        ]
      }
      order_line_options: {
        Row: {
          created_at: string
          option_group_id: string
          option_id: string
          order_line_id: string
          room_id: string
        }
        Insert: {
          created_at?: string
          option_group_id: string
          option_id: string
          order_line_id: string
          room_id: string
        }
        Update: {
          created_at?: string
          option_group_id?: string
          option_id?: string
          order_line_id?: string
          room_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_line_options_room_group_fkey"
            columns: ["room_id", "option_group_id"]
            isOneToOne: false
            referencedRelation: "option_groups"
            referencedColumns: ["room_id", "id"]
          },
          {
            foreignKeyName: "order_line_options_room_group_option_fkey"
            columns: ["room_id", "option_group_id", "option_id"]
            isOneToOne: false
            referencedRelation: "menu_options"
            referencedColumns: ["room_id", "option_group_id", "id"]
          },
          {
            foreignKeyName: "order_line_options_room_line_fkey"
            columns: ["room_id", "order_line_id"]
            isOneToOne: false
            referencedRelation: "order_lines"
            referencedColumns: ["room_id", "id"]
          },
        ]
      }
      order_lines: {
        Row: {
          created_at: string
          id: string
          item_id: string
          option_signature: string
          participant_id: string
          quantity: number
          room_id: string
          unit_price_twd: number
          updated_at: string
          version: number
        }
        Insert: {
          created_at?: string
          id?: string
          item_id: string
          option_signature: string
          participant_id: string
          quantity: number
          room_id: string
          unit_price_twd: number
          updated_at?: string
          version?: number
        }
        Update: {
          created_at?: string
          id?: string
          item_id?: string
          option_signature?: string
          participant_id?: string
          quantity?: number
          room_id?: string
          unit_price_twd?: number
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_lines_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_lines_room_item_fkey"
            columns: ["room_id", "item_id"]
            isOneToOne: false
            referencedRelation: "menu_items"
            referencedColumns: ["room_id", "id"]
          },
          {
            foreignKeyName: "order_lines_room_participant_fkey"
            columns: ["room_id", "participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["room_id", "id"]
          },
        ]
      }
      order_mutations: {
        Row: {
          created_at: string
          kind: string
          mutation_id: string
          participant_id: string
          request_hash: string
          result: Json
          room_id: string
          status: string
        }
        Insert: {
          created_at?: string
          kind: string
          mutation_id: string
          participant_id: string
          request_hash: string
          result: Json
          room_id: string
          status?: string
        }
        Update: {
          created_at?: string
          kind?: string
          mutation_id?: string
          participant_id?: string
          request_hash?: string
          result?: Json
          room_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_mutations_room_participant_fkey"
            columns: ["room_id", "participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["room_id", "id"]
          },
        ]
      }
      participants: {
        Row: {
          created_at: string
          id: string
          nickname: string
          nickname_key: string
          role: string
          room_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          nickname: string
          nickname_key: string
          role: string
          room_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          nickname?: string
          nickname_key?: string
          role?: string
          room_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "participants_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      published_menu_snapshots: {
        Row: {
          menu_version: number
          published_at: string
          room_id: string
          snapshot: Json
        }
        Insert: {
          menu_version: number
          published_at?: string
          room_id: string
          snapshot: Json
        }
        Update: {
          menu_version?: number
          published_at?: string
          room_id?: string
          snapshot?: Json
        }
        Relationships: [
          {
            foreignKeyName: "published_menu_snapshots_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      recognition_jobs: {
        Row: {
          attempt_count: number
          created_at: string
          failure_reason: string | null
          id: string
          image_id: string
          lease_expires_at: string | null
          processing_token: string | null
          raw_result: Json | null
          resolved_warning_indexes: number[]
          room_id: string
          status: string
          updated_at: string
          warnings: Json
          warnings_resolved_at: string | null
        }
        Insert: {
          attempt_count?: number
          created_at?: string
          failure_reason?: string | null
          id?: string
          image_id: string
          lease_expires_at?: string | null
          processing_token?: string | null
          raw_result?: Json | null
          resolved_warning_indexes?: number[]
          room_id: string
          status?: string
          updated_at?: string
          warnings?: Json
          warnings_resolved_at?: string | null
        }
        Update: {
          attempt_count?: number
          created_at?: string
          failure_reason?: string | null
          id?: string
          image_id?: string
          lease_expires_at?: string | null
          processing_token?: string | null
          raw_result?: Json | null
          resolved_warning_indexes?: number[]
          room_id?: string
          status?: string
          updated_at?: string
          warnings?: Json
          warnings_resolved_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "recognition_jobs_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recognition_jobs_room_image_fkey"
            columns: ["room_id", "image_id"]
            isOneToOne: false
            referencedRelation: "menu_images"
            referencedColumns: ["room_id", "id"]
          },
        ]
      }
      rate_limit_buckets: {
        Row: {
          count: number
          key_hash: string
          scope: string
          window_start: string
        }
        Insert: {
          count: number
          key_hash: string
          scope: string
          window_start: string
        }
        Update: {
          count?: number
          key_hash?: string
          scope?: string
          window_start?: string
        }
        Relationships: []
      }
      room_notices: {
        Row: {
          affected_participant_id: string | null
          created_at: string
          id: string
          notice_type: string
          payload: Json
          read_at: string | null
          room_id: string
        }
        Insert: {
          affected_participant_id?: string | null
          created_at?: string
          id?: string
          notice_type: string
          payload?: Json
          read_at?: string | null
          room_id: string
        }
        Update: {
          affected_participant_id?: string | null
          created_at?: string
          id?: string
          notice_type?: string
          payload?: Json
          read_at?: string | null
          room_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_notices_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_notices_room_participant_fkey"
            columns: ["room_id", "affected_participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["room_id", "id"]
          },
        ]
      }
      rooms: {
        Row: {
          code: string
          created_at: string
          currency: string
          expires_at: string
          host_user_id: string
          id: string
          invite_token_hash: string | null
          last_activity_at: string
          locked_at: string | null
          menu_version: number
          retention_claim_token: string | null
          retention_claimed_at: string | null
          status: Database["public"]["Enums"]["room_status"]
          updated_at: string
          version: number
        }
        Insert: {
          code: string
          created_at?: string
          currency?: string
          expires_at?: string
          host_user_id: string
          id?: string
          invite_token_hash?: string | null
          last_activity_at?: string
          locked_at?: string | null
          menu_version?: number
          retention_claim_token?: string | null
          retention_claimed_at?: string | null
          status?: Database["public"]["Enums"]["room_status"]
          updated_at?: string
          version?: number
        }
        Update: {
          code?: string
          created_at?: string
          currency?: string
          expires_at?: string
          host_user_id?: string
          id?: string
          invite_token_hash?: string | null
          last_activity_at?: string
          locked_at?: string | null
          menu_version?: number
          retention_claim_token?: string | null
          retention_claimed_at?: string | null
          status?: Database["public"]["Enums"]["room_status"]
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      abort_menu_image_upload: {
        Args: { p_host_user_id: string; p_image_id: string; p_room_id: string }
        Returns: boolean
      }
      assert_menu_draft_payload: {
        Args: {
          p_categories: Json
          p_resolved_warnings: Json
          p_room_id: string
        }
        Returns: undefined
      }
      claim_expired_rooms: {
        Args: { p_batch_size: number; p_now?: string }
        Returns: {
          claim_token: string
          room_id: string
          status: Database["public"]["Enums"]["room_status"]
          storage_prefix: string
        }[]
      }
      claim_recognition_job: {
        Args: { p_job_id: string }
        Returns: {
          attempt_count: number
          image_id: string
          job_id: string
          outcome: string
          processing_token: string
          room_id: string
          storage_path: string
        }[]
      }
      complete_recognition_job: {
        Args: {
          p_job_id: string
          p_merged_result: Json
          p_processing_token: string
          p_raw_result: Json
        }
        Returns: boolean
      }
      correct_open_menu: {
        Args: {
          p_categories: Json
          p_confirm_affected_line_ids: string[]
          p_expected_version: number
          p_host_user_id: string
          p_room_id: string
        }
        Returns: Json
      }
      create_menu_image_upload: {
        Args: {
          p_byte_size: number
          p_height: number
          p_host_user_id: string
          p_image_id: string
          p_mime_type: string
          p_room_id: string
          p_width: number
        }
        Returns: {
          image_id: string
          job_id: string
          position: number
          status: string
        }[]
      }
      create_room: { Args: never; Returns: string }
      create_room_with_rate_limit: {
        Args: { p_ip_key_hash: string; p_now?: string; p_user_key_hash: string }
        Returns: {
          retry_after_seconds: number | null
          room_id: string | null
        }[]
      }
      consume_join_failure_rate_limit: {
        Args: {
          p_device_key_hash: string
          p_ip_key_hash: string
          p_now?: string
        }
        Returns: {
          allowed: boolean
          retry_after_seconds: number
        }[]
      }
      consume_rate_limit: {
        Args: {
          p_key_hash: string
          p_limit: number
          p_now?: string
          p_scope: string
          p_window_seconds: number
        }
        Returns: {
          allowed: boolean
          count: number
          remaining: number
          retry_after_seconds: number
          window_start: string
        }[]
      }
      current_participant_id: { Args: { p_room_id: string }; Returns: string }
      delete_order_line: {
        Args: {
          p_expected_version: number
          p_mutation_id: string
          p_order_line_id: string
          p_room_id: string
        }
        Returns: Json
      }
      delete_recognition_queue_message: {
        Args: { p_msg_id: number }
        Returns: boolean
      }
      fail_recognition_job: {
        Args: {
          p_failure_reason: string
          p_job_id: string
          p_merged_result: Json
          p_processing_token: string
          p_retryable: boolean
        }
        Returns: string
      }
      finalize_expired_room: {
        Args: { p_claim_token: string; p_room_id: string }
        Returns: boolean
      }
      get_published_menu_snapshot: {
        Args: { p_room_id: string }
        Returns: Json
      }
      is_realtime_topic_member: { Args: { p_topic: string }; Returns: boolean }
      is_room_host: { Args: { p_room_id: string }; Returns: boolean }
      is_room_member: { Args: { p_room_id: string }; Returns: boolean }
      join_room: {
        Args: {
          p_invite_token: string
          p_nickname: string
          p_nickname_key: string
          p_room_code: string
        }
        Returns: {
          member_joined: boolean
          participant_id: string
          room_id: string
          room_version: number
        }[]
      }
      list_recognition_pages: {
        Args: { p_room_id: string }
        Returns: {
          job_id: string
          position: number
          raw_result: Json
          status: string
        }[]
      }
      lock_room: {
        Args: { p_expected_version: number; p_room_id: string }
        Returns: Json
      }
      mark_room_notice_read: {
        Args: { p_notice_id: string; p_room_id: string }
        Returns: Json
      }
      menu_draft_document: { Args: { p_room_id: string }; Returns: Json }
      menu_snapshot_document: { Args: { p_room_id: string }; Returns: Json }
      prepare_menu_image_upload: {
        Args: { p_host_user_id: string; p_image_id: string; p_room_id: string }
        Returns: string
      }
      publish_menu_snapshot: {
        Args: {
          p_expected_version: number
          p_host_user_id: string
          p_room_id: string
        }
        Returns: Json
      }
      publish_room: { Args: { p_room_id: string }; Returns: string }
      read_recognition_queue: {
        Args: never
        Returns: {
          message: Json
          msg_id: number
        }[]
      }
      replace_room_menu_draft: {
        Args: { p_merged_result: Json; p_room_id: string }
        Returns: undefined
      }
      room_snapshot: { Args: { p_room_id: string }; Returns: Json }
      rotate_room_invite: { Args: { p_room_id: string }; Returns: string }
      rotate_room_invite_for_host: {
        Args: { p_host_user_id: string; p_room_id: string }
        Returns: string
      }
      save_menu_draft: {
        Args: {
          p_categories: Json
          p_expected_version: number
          p_host_user_id: string
          p_resolved_warnings: Json
          p_room_id: string
        }
        Returns: Json
      }
      upsert_order_line: {
        Args: {
          p_expected_version: number
          p_item_id: string
          p_mutation_id: string
          p_option_ids: string[]
          p_quantity: number
          p_room_id: string
        }
        Returns: Json
      }
    }
    Enums: {
      room_status:
        | "draft"
        | "recognizing"
        | "reviewing"
        | "open"
        | "locked"
        | "expired"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      room_status: [
        "draft",
        "recognizing",
        "reviewing",
        "open",
        "locked",
        "expired",
      ],
    },
  },
} as const
