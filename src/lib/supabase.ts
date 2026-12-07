import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export interface MenuItem {
  id: string;
  name: string;
  category: 'Coffee' | 'Non-Coffee' | 'Food' | 'Snack';
  price: number;
  description: string | null;
  image_url: string | null;
  is_available: boolean;
  created_at?: string;
}

export interface OrderItem {
  id?: string;
  order_id?: string;
  menu_id: string;
  menu_name: string;
  quantity: number;
  notes?: string;
  subtotal: number;
}

export interface Order {
  id: string;
  table_number: string;
  customer_name: string;
  payment_method: 'QRIS' | 'CASH';
  payment_status: 'UNPAID' | 'PAID';
  order_status: 'PENDING' | 'COOKING' | 'SERVED';
  total_amount: number;
  created_at: string;
  order_items?: OrderItem[];
}

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(amount);
}
