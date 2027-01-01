export interface UserResponse {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  isPartner: boolean; // shares the weekly profit (Saturday settlement)
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}
