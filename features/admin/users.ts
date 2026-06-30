// Shared (client + server safe) constants and types for user management.
export const USER_ROLES = ["customer", "seller", "b2b_buyer", "agent", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ["active", "suspended", "pending"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export type AdminUserRow = {
  user_id: string;
  email: string | null;
  role: UserRole;
  status: UserStatus;
  b2b_verified: boolean;
  created_at: string;
  last_sign_in_at: string | null;
  // Lifetime paid orders for this user (payment_status = 'paid').
  orders_count: number;
  total_spent: number;
};
