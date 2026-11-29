export interface RoleRow {
  id: string;
  key: string;
  name: string;
  description: string;
  is_system: boolean | number;
  created_at: string | Date;
  updated_at: string | Date;
}
