// Generated from the hosted Supabase schema (Supabase MCP generate_typescript_types).
// Regenerate after each migration; don't edit by hand.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
	__InternalSupabase: {
		PostgrestVersion: '17.1';
	};
	public: {
		Tables: {
			bookings: {
				Row: {
					cancelled_at: string | null;
					created_at: string;
					created_by: string | null;
					excuse_reason: string | null;
					id: string;
					member_id: string;
					session_id: string;
					status: Database['public']['Enums']['booking_status'];
					waitlist_position: number | null;
				};
				Insert: {
					cancelled_at?: string | null;
					created_at?: string;
					created_by?: string | null;
					excuse_reason?: string | null;
					id?: string;
					member_id: string;
					session_id: string;
					status: Database['public']['Enums']['booking_status'];
					waitlist_position?: number | null;
				};
				Update: {
					cancelled_at?: string | null;
					created_at?: string;
					created_by?: string | null;
					excuse_reason?: string | null;
					id?: string;
					member_id?: string;
					session_id?: string;
					status?: Database['public']['Enums']['booking_status'];
					waitlist_position?: number | null;
				};
				Relationships: [
					{
						foreignKeyName: 'bookings_member_id_fkey';
						columns: ['member_id'];
						isOneToOne: false;
						referencedRelation: 'members';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'bookings_session_id_fkey';
						columns: ['session_id'];
						isOneToOne: false;
						referencedRelation: 'sessions';
						referencedColumns: ['id'];
					}
				];
			};
			ledger_entries: {
				Row: {
					amount_cents: number;
					booking_id: string | null;
					created_at: string;
					created_by: string | null;
					id: string;
					member_id: string;
					note: string | null;
					payment_method: Database['public']['Enums']['payment_method'] | null;
					type: Database['public']['Enums']['ledger_entry_type'];
				};
				Insert: {
					amount_cents: number;
					booking_id?: string | null;
					created_at?: string;
					created_by?: string | null;
					id?: string;
					member_id: string;
					note?: string | null;
					payment_method?: Database['public']['Enums']['payment_method'] | null;
					type: Database['public']['Enums']['ledger_entry_type'];
				};
				Update: never;
				Relationships: [
					{
						foreignKeyName: 'ledger_entries_booking_id_fkey';
						columns: ['booking_id'];
						isOneToOne: false;
						referencedRelation: 'bookings';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'ledger_entries_member_id_fkey';
						columns: ['member_id'];
						isOneToOne: false;
						referencedRelation: 'members';
						referencedColumns: ['id'];
					}
				];
			};
			member_pricing: {
				Row: {
					coaching_rate_cents: number | null;
					member_id: string;
					rate_cents: number;
					updated_at: string;
					weekly_deal: boolean;
				};
				Insert: {
					coaching_rate_cents?: number | null;
					member_id: string;
					rate_cents?: number;
					updated_at?: string;
					weekly_deal?: boolean;
				};
				Update: {
					coaching_rate_cents?: number | null;
					member_id?: string;
					rate_cents?: number;
					updated_at?: string;
					weekly_deal?: boolean;
				};
				Relationships: [
					{
						foreignKeyName: 'member_pricing_member_id_fkey';
						columns: ['member_id'];
						isOneToOne: true;
						referencedRelation: 'members';
						referencedColumns: ['id'];
					}
				];
			};
			members: {
				Row: {
					active: boolean;
					created_at: string;
					full_name: string;
					id: string;
					phone: string | null;
					user_id: string | null;
				};
				Insert: {
					active?: boolean;
					created_at?: string;
					full_name: string;
					id?: string;
					phone?: string | null;
					user_id?: string | null;
				};
				Update: {
					active?: boolean;
					created_at?: string;
					full_name?: string;
					id?: string;
					phone?: string | null;
					user_id?: string | null;
				};
				Relationships: [];
			};
			profiles: {
				Row: {
					created_at: string;
					email: string | null;
					full_name: string | null;
					role: Database['public']['Enums']['app_role'];
					user_id: string;
				};
				Insert: {
					created_at?: string;
					email?: string | null;
					full_name?: string | null;
					role?: Database['public']['Enums']['app_role'];
					user_id: string;
				};
				Update: {
					created_at?: string;
					email?: string | null;
					full_name?: string | null;
					role?: Database['public']['Enums']['app_role'];
					user_id?: string;
				};
				Relationships: [];
			};
			session_series: {
				Row: {
					price_cents: number | null;
					active: boolean;
					capacity: number;
					created_at: string;
					end_time: string;
					id: string;
					location: string | null;
					squad_id: string | null;
					start_time: string;
					weekday: number;
				};
				Insert: {
					price_cents?: number | null;
					active?: boolean;
					capacity: number;
					created_at?: string;
					end_time: string;
					id?: string;
					location?: string | null;
					squad_id?: string | null;
					start_time: string;
					weekday: number;
				};
				Update: {
					price_cents?: number | null;
					active?: boolean;
					capacity?: number;
					created_at?: string;
					end_time?: string;
					id?: string;
					location?: string | null;
					squad_id?: string | null;
					start_time?: string;
					weekday?: number;
				};
				Relationships: [
					{
						foreignKeyName: 'session_series_squad_id_fkey';
						columns: ['squad_id'];
						isOneToOne: false;
						referencedRelation: 'squads';
						referencedColumns: ['id'];
					}
				];
			};
			sessions: {
				Row: {
					deleted_at: string | null;
					cancel_reason: string | null;
					cancelled_at: string | null;
					price_cents: number | null;
					capacity: number;
					created_at: string;
					ends_at: string;
					id: string;
					location: string | null;
					series_id: string | null;
					squad_id: string | null;
					starts_at: string;
				};
				Insert: {
					deleted_at?: string | null;
					cancel_reason?: string | null;
					cancelled_at?: string | null;
					price_cents?: number | null;
					capacity: number;
					created_at?: string;
					ends_at: string;
					id?: string;
					location?: string | null;
					series_id?: string | null;
					squad_id?: string | null;
					starts_at: string;
				};
				Update: {
					deleted_at?: string | null;
					cancel_reason?: string | null;
					cancelled_at?: string | null;
					price_cents?: number | null;
					capacity?: number;
					created_at?: string;
					ends_at?: string;
					id?: string;
					location?: string | null;
					series_id?: string | null;
					squad_id?: string | null;
					starts_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'sessions_series_id_fkey';
						columns: ['series_id'];
						isOneToOne: false;
						referencedRelation: 'session_series';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'sessions_squad_id_fkey';
						columns: ['squad_id'];
						isOneToOne: false;
						referencedRelation: 'squads';
						referencedColumns: ['id'];
					}
				];
			};
			session_coaches: {
				Row: {
					created_at: string;
					created_by: string | null;
					credit_entry_id: string;
					hourly_rate_cents: number;
					member_id: string;
					minutes: number;
					pay_cents: number;
					session_id: string;
				};
				Insert: {
					created_at?: string;
					created_by?: string | null;
					credit_entry_id: string;
					hourly_rate_cents: number;
					member_id: string;
					minutes: number;
					pay_cents: number;
					session_id: string;
				};
				Update: {
					created_at?: string;
					created_by?: string | null;
					credit_entry_id?: string;
					hourly_rate_cents?: number;
					member_id?: string;
					minutes?: number;
					pay_cents?: number;
					session_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'session_coaches_member_id_fkey';
						columns: ['member_id'];
						isOneToOne: false;
						referencedRelation: 'members';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'session_coaches_session_id_fkey';
						columns: ['session_id'];
						isOneToOne: false;
						referencedRelation: 'sessions';
						referencedColumns: ['id'];
					}
				];
			};
			squad_members: {
				Row: {
					member_id: string;
					squad_id: string;
				};
				Insert: {
					member_id: string;
					squad_id: string;
				};
				Update: {
					member_id?: string;
					squad_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'squad_members_member_id_fkey';
						columns: ['member_id'];
						isOneToOne: false;
						referencedRelation: 'members';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'squad_members_squad_id_fkey';
						columns: ['squad_id'];
						isOneToOne: false;
						referencedRelation: 'squads';
						referencedColumns: ['id'];
					}
				];
			};
			squads: {
				Row: {
					created_at: string;
					id: string;
					name: string;
				};
				Insert: {
					created_at?: string;
					id?: string;
					name: string;
				};
				Update: {
					created_at?: string;
					id?: string;
					name?: string;
				};
				Relationships: [];
			};
			weekly_deal_applied: {
				Row: {
					created_at: string;
					created_by: string | null;
					ledger_entry_id: string | null;
					member_id: string;
					week_start: string;
				};
				Insert: {
					created_at?: string;
					created_by?: string | null;
					ledger_entry_id?: string | null;
					member_id: string;
					week_start: string;
				};
				Update: {
					created_at?: string;
					created_by?: string | null;
					ledger_entry_id?: string | null;
					member_id?: string;
					week_start?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'weekly_deal_applied_member_id_fkey';
						columns: ['member_id'];
						isOneToOne: false;
						referencedRelation: 'members';
						referencedColumns: ['id'];
					}
				];
			};
		};
		Views: {
			member_balances: {
				Row: {
					active: boolean | null;
					balance_cents: number | null;
					full_name: string | null;
					member_id: string | null;
				};
				Relationships: [];
			};
		};
		Functions: {
			delete_series: { Args: { p_series_id: string }; Returns: Json };
			delete_session: { Args: { p_session_id: string }; Returns: undefined };
			cancel_session: { Args: { p_reason?: string; p_session_id: string }; Returns: Json };
			restore_session: { Args: { p_session_id: string }; Returns: undefined };
			add_session_coach: {
				Args: { p_hourly_rate_cents?: number; p_member_id: string; p_session_id: string };
				Returns: number;
			};
			remove_session_coach: { Args: { p_member_id: string; p_session_id: string }; Returns: number };
			set_series_capacity: { Args: { p_capacity: number; p_series_id: string }; Returns: Json };
			set_session_capacity: { Args: { p_capacity: number; p_session_id: string }; Returns: Json };
			book_session: { Args: { p_member_id?: string; p_session_id: string }; Returns: Json };
			cancel_booking: { Args: { p_booking_id: string }; Returns: Json };
			coach_post: { Args: { p: Json }; Returns: undefined };
			current_member_id: { Args: Record<PropertyKey, never>; Returns: string };
			generate_sessions: {
				Args: { p_from: string; p_series_id: string; p_to: string };
				Returns: number;
			};
			is_coach: { Args: Record<PropertyKey, never>; Returns: boolean };
			session_spots: {
				Args: { p_from: string; p_to: string };
				Returns: { session_id: string; taken: number; waiting: number }[];
			};
		};
		Enums: {
			app_role: 'member' | 'coach';
			booking_status: 'booked' | 'waitlisted' | 'cancelled' | 'late_cancelled' | 'attended' | 'no_show' | 'excused';
			ledger_entry_type: 'charge' | 'payment' | 'credit' | 'adjustment';
			payment_method: 'cash' | 'transfer';
		};
		CompositeTypes: {
			[_ in never]: never;
		};
	};
};

type PublicSchema = Database['public'];
export type Tables<T extends keyof (PublicSchema['Tables'] & PublicSchema['Views'])> = (PublicSchema['Tables'] &
	PublicSchema['Views'])[T]['Row'];
export type Enums<T extends keyof PublicSchema['Enums']> = PublicSchema['Enums'][T];
