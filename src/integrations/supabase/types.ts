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
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      api_quota_daily: {
        Row: {
          blocked: number
          caller: string
          day: string
          domains: number
          first_seen: string
          requests: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          blocked?: number
          caller: string
          day: string
          domains?: number
          first_seen?: string
          requests?: number
          updated_at?: string
        }
        Update: {
          blocked?: number
          caller?: string
          day?: string
          domains?: number
          first_seen?: string
          requests?: number
          updated_at?: string
        }
        Relationships: []
      }
      cron_heartbeats: {
        Row: {
          job_name: string
          last_run_at: string
          rows_affected: number | null
        }
        ComputedFields: never
        Insert: {
          job_name: string
          last_run_at: string
          rows_affected?: number | null
        }
        Update: {
          job_name?: string
          last_run_at?: string
          rows_affected?: number | null
        }
        Relationships: []
      }
      domain_cache: {
        Row: {
          available: boolean
          checked_via: string
          created_at: string
          domain: string
          expires_at: string
          id: string
          rdap_data: Json | null
        }
        ComputedFields: never
        Insert: {
          available: boolean
          checked_via?: string
          created_at?: string
          domain: string
          expires_at?: string
          id?: string
          rdap_data?: Json | null
        }
        Update: {
          available?: boolean
          checked_via?: string
          created_at?: string
          domain?: string
          expires_at?: string
          id?: string
          rdap_data?: Json | null
        }
        Relationships: []
      }
      domain_favorites: {
        Row: {
          created_at: string
          domain: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          domain: string
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          domain?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      fastly_spend_daily: {
        Row: {
          blocked: number
          brand: number
          calls: number
          co_me: number
          day: string
          other: number
          premium: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          blocked?: number
          brand?: number
          calls?: number
          co_me?: number
          day: string
          other?: number
          premium?: number
          updated_at?: string
        }
        Update: {
          blocked?: number
          brand?: number
          calls?: number
          co_me?: number
          day?: string
          other?: number
          premium?: number
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      registrar_prices: {
        Row: {
          affiliate_url: string | null
          created_at: string
          icann_fee: number | null
          id: string
          promo_code: string | null
          reg_price: number
          registrar: string
          renew_price: number
          supported: boolean
          tld: string
          transfer_price: number | null
          updated_at: string
          verified_at: string | null
          whois_privacy: boolean | null
        }
        ComputedFields: never
        Insert: {
          affiliate_url?: string | null
          created_at?: string
          icann_fee?: number | null
          id?: string
          promo_code?: string | null
          reg_price: number
          registrar: string
          renew_price: number
          supported?: boolean
          tld: string
          transfer_price?: number | null
          updated_at?: string
          verified_at?: string | null
          whois_privacy?: boolean | null
        }
        Update: {
          affiliate_url?: string | null
          created_at?: string
          icann_fee?: number | null
          id?: string
          promo_code?: string | null
          reg_price?: number
          registrar?: string
          renew_price?: number
          supported?: boolean
          tld?: string
          transfer_price?: number | null
          updated_at?: string
          verified_at?: string | null
          whois_privacy?: boolean | null
        }
        Relationships: []
      }
      site_events: {
        Row: {
          cheapest: boolean | null
          created_at: string
          device: string
          env: string
          event: string
          id: string
          lane: string | null
          layout: string | null
          marketplace: string | null
          ms: number | null
          offer: string | null
          page: string
          position: number | null
          query_length: number | null
          registrar: string | null
          session_id: string
          shown_registrars: string[] | null
          shown_tlds: string[] | null
          signed_in: boolean | null
          source: string | null
          target: string | null
          tld: string | null
          tld_count: number | null
          tld_typed: boolean | null
        }
        ComputedFields: never
        Insert: {
          cheapest?: boolean | null
          created_at?: string
          device: string
          env: string
          event: string
          id?: string
          lane?: string | null
          layout?: string | null
          marketplace?: string | null
          ms?: number | null
          offer?: string | null
          page: string
          position?: number | null
          query_length?: number | null
          registrar?: string | null
          session_id: string
          shown_registrars?: string[] | null
          shown_tlds?: string[] | null
          signed_in?: boolean | null
          source?: string | null
          target?: string | null
          tld?: string | null
          tld_count?: number | null
          tld_typed?: boolean | null
        }
        Update: {
          cheapest?: boolean | null
          created_at?: string
          device?: string
          env?: string
          event?: string
          id?: string
          lane?: string | null
          layout?: string | null
          marketplace?: string | null
          ms?: number | null
          offer?: string | null
          page?: string
          position?: number | null
          query_length?: number | null
          registrar?: string | null
          session_id?: string
          shown_registrars?: string[] | null
          shown_tlds?: string[] | null
          signed_in?: boolean | null
          source?: string | null
          target?: string | null
          tld?: string | null
          tld_count?: number | null
          tld_typed?: boolean | null
        }
        Relationships: []
      }
      waitlist: {
        Row: {
          created_at: string
          email: string
          id: string
          note: string | null
          source: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          note?: string | null
          source?: string | null
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          note?: string | null
          source?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      api_quota_add: {
        Args: {
          n_blocked?: number
          n_domains?: number
          n_requests?: number
          p_caller: string
        }
        Returns: {
          domains: number
          requests: number
        }[]
      }
      fastly_spend_add: {
        Args: {
          n_blocked?: number
          n_brand?: number
          n_calls: number
          n_co_me?: number
          n_other?: number
          n_premium?: number
        }
        Returns: number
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
