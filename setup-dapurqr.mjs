import fs from 'fs';
import path from 'path';

const customerPageCode = `'use client';

import React, { useEffect, useState, useMemo, Suspense } from 'react';
import { useParams } from 'next/navigation';
import { supabase, MenuItem, Order, formatRupiah } from '@/lib/supabase';
import {
  Search,
  ShoppingBag,
  Plus,
  Minus,
  X,
  CheckCircle2,
  Clock,
  ChefHat,
  Utensils,
  QrCode,
  Wallet,
  Bell,
  Sparkles,
  Tag,
  Receipt,
  Printer,
  Layers,
} from 'lucide-react';

interface CartEntry {
  menu: MenuItem;
  quantity: number;
  notes: string;
}

interface ReceiptSnapshot {
  orderId: string;
  tableNumber: string;
  customerName: string;
  paymentMethod: 'QRIS' | 'CASH';
  paymentStatus: 'UNPAID' | 'PAID';
  createdAt: string;
  items: { name: string; qty: number; subtotal: number; notes?: string }[];
  subtotal: number;
  tax: number;
  discount: number;
  promoCode?: string;
  total: number;
}

const QUICK_VARIANTS: Record<string, string[]> = {
  Coffee: ['Ice', 'Hot', 'Less Sugar', 'Extra Shot'],
  'Non-Coffee': ['Ice', 'Hot', 'Less Sugar'],
  Food: ['Tidak Pedas', 'Sedang', 'Pedas', 'Pisah Sambal'],
  Snack: ['Extra Saus', 'Tanpa Mayo'],
};

const BEST_SELLER_NAMES = [
  'Kopi Susu Gula Aren',
  'Chicken Katsu Curry Rice',
  'Matcha Oat Latte',
  'Beef Gyudon Rice Bowl',
];

const BEST_SELLER_TAG = '⭐ Best Seller';

function isMenuBestSeller(menu: MenuItem): boolean {
  const byTag = (menu.description || '').includes(BEST_SELLER_TAG);
  const byLegacy = BEST_SELLER_NAMES.some(
    (b) => b.toLowerCase() === menu.name.toLowerCase()
  );
  return byTag || byLegacy;
}

function cleanMenuDescription(desc: string | null): string {
  if (!desc) return '';
  return desc.replace(BEST_SELLER_TAG, '').replace(/^\s*•\s*|\s*•\s*$/g, '').trim();
}

function OrderContent() {
  const params = useParams();
  const rawTable = Array.isArray(params?.table) ? params.table[0] : params?.table;
  const decodedTable = decodeURIComponent(String(rawTable || '1')).trim();
  const tableNumber = decodedTable.replace(/^0+(?=\d)/, '') || '1';

  const [menus, setMenus] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');

  // State Keranjang, Pajak PB1, Promo & Checkout
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'QRIS' | 'CASH'>('QRIS');
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{ code: string; discount: number } | null>(null);
  const [promoMsg, setPromoMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showQrisModal, setShowQrisModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // State Panggil Pelayan / Bantuan Meja
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [helpToast, setHelpToast] = useState('');

  // State Multi-Order Meja Aktif & Struk Digital Pelanggan
  const [tableOrders, setTableOrders] = useState<Order[]>([]);
  const [receiptSnapshots, setReceiptSnapshots] = useState<Record<string, ReceiptSnapshot>>({});
  const [activeReceiptId, setActiveReceiptId] = useState<string | null>(null);

  // Ambil daftar pesanan aktif di meja ini
  const fetchTableOrders = async () => {
    const { data, error } = await supabase
      .from('orders')
      .select('*, order_items(*)')
      .eq('table_number', tableNumber)
      .order('created_at', { ascending: false })
      .limit(10);

    if (!error && data) {
      const validOrders = (data as Order[]).filter(
        (o) => !o.customer_name?.startsWith('🔔 BANTUAN:') && o.order_status !== 'SERVED'
      );
      setTableOrders(validOrders);
    }
  };

  // 1. Ambil daftar menu & pesanan meja aktif dari Supabase
  useEffect(() => {
    async function initCustomerData() {
      setLoading(true);
      setFetchError('');
      const { data, error } = await supabase
        .from('menus')
        .select('*')
        .order('category', { ascending: true });

      if (error) {
        setFetchError(error.message);
      } else if (data) {
        setMenus(data as MenuItem[]);
      }
      await fetchTableOrders();
      setLoading(false);
    }
    initCustomerData();
  }, [tableNumber]);

  // 2. Subscribe semua perubahan pesanan pada meja ini secara Real-Time
  useEffect(() => {
    const channel = supabase
      .channel(\`table-orders-\${tableNumber}\`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'orders',
          filter: \`table_number=eq.\${tableNumber}\`,
        },
        (payload) => {
          if (payload.eventType === 'UPDATE') {
            const updated = payload.new as Order;
            setReceiptSnapshots((prev) =>
              prev[updated.id]
                ? {
                    ...prev,
                    [updated.id]: { ...prev[updated.id], paymentStatus: updated.payment_status },
                  }
                : prev
            );
          }
          fetchTableOrders();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [tableNumber]);

  // Filter menu berdasarkan kategori dan pencarian
  const filteredMenus = useMemo(() => {
    return menus.filter((m) => {
      const matchCategory = selectedCategory === 'All' || m.category === selectedCategory;
      const matchSearch = m.name.toLowerCase().includes(searchQuery.toLowerCase());
      return matchCategory && matchSearch;
    });
  }, [menus, selectedCategory, searchQuery]);

  const addToCart = (menu: MenuItem) => {
    if (!menu.is_available) return;
    setCart((prev) => {
      const existing = prev.find((item) => item.menu.id === menu.id);
      if (existing) {
        return prev.map((item) =>
          item.menu.id === menu.id ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [...prev, { menu, quantity: 1, notes: '' }];
    });
  };

  const updateQty = (menuId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.menu.id === menuId ? { ...item, quantity: item.quantity + delta } : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const updateNotes = (menuId: string, notes: string) => {
    setCart((prev) =>
      prev.map((item) => (item.menu.id === menuId ? { ...item, notes } : item))
    );
  };

  // Toggle chip varian cepat (Ice, Hot, Less Sugar, dll)
  const toggleVariantTag = (menuId: string, tag: string) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.menu.id !== menuId) return item;
        const parts = item.notes
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const exists = parts.some((p) => p.toLowerCase() === tag.toLowerCase());
        const nextParts = exists
          ? parts.filter((p) => p.toLowerCase() !== tag.toLowerCase())
          : [...parts, tag];
        return { ...item, notes: nextParts.join(', ') };
      })
    );
  };

  const totalItems = cart.reduce((sum, item) => sum + item.quantity, 0);
  const subtotalAmount = cart.reduce((sum, item) => sum + item.menu.price * item.quantity, 0);
  const discountAmount = appliedPromo ? Math.min(appliedPromo.discount, subtotalAmount) : 0;
  const taxableAmount = Math.max(0, subtotalAmount - discountAmount);
  const taxAmount = Math.round(taxableAmount * 0.1);
  const totalAmount = taxableAmount + taxAmount;

  // Validasi kode voucher promo
  const handleApplyPromo = () => {
    const code = promoInput.trim().toUpperCase();
    if (!code) return;

    if (code === 'NGOPI10') {
      setAppliedPromo({ code: 'NGOPI10', discount: 5000 });
      setPromoMsg({ type: 'ok', text: 'Voucher NGOPI10 aktif! Hemat Rp 5.000.' });
    } else if (code === 'HEMAT15') {
      if (subtotalAmount < 40000) {
        setAppliedPromo(null);
        setPromoMsg({ type: 'err', text: 'Minimal belanja Rp 40.000 untuk kode HEMAT15.' });
      } else {
        setAppliedPromo({ code: 'HEMAT15', discount: 10000 });
        setPromoMsg({ type: 'ok', text: 'Voucher HEMAT15 aktif! Hemat Rp 10.000.' });
      }
    } else {
      setAppliedPromo(null);
      setPromoMsg({ type: 'err', text: 'Kode tidak valid. Coba: NGOPI10 atau HEMAT15' });
    }
  };

  // Kirim permintaan bantuan meja ke tabel orders Supabase
  const triggerTableAssistance = async (requestLabel: string) => {
    setIsHelpOpen(false);
    const activeTable = String(tableNumber || '1').trim().replace(/^0+(?=\d)/, '') || '1';
    setHelpToast(\`Mengirim "\${requestLabel}" dari Meja #\${activeTable} ke staf...\`);

    try {
      const { error } = await supabase.from('orders').insert({
        table_number: activeTable,
        customer_name: \`🔔 BANTUAN: \${requestLabel}\`,
        payment_method: 'CASH',
        payment_status: 'PAID',
        order_status: 'PENDING',
        total_amount: 0,
      });

      if (error) throw error;
      setHelpToast(\`✓ Permintaan "\${requestLabel}" dari Meja #\${activeTable} sudah masuk ke layar staf!\`);
    } catch {
      setHelpToast(\`Gagal mengirim panggilan dari Meja #\${activeTable}. Coba lagi.\`);
    }

    setTimeout(() => setHelpToast(''), 5000);
  };

  const handleInitiateCheckout = () => {
    setErrorMsg('');
    if (!customerName.trim()) {
      setErrorMsg('Silakan masukkan nama pemesan terlebih dahulu.');
      return;
    }
    if (cart.length === 0) return;

    if (paymentMethod === 'QRIS') {
      setShowQrisModal(true);
    } else {
      submitOrderToDatabase('UNPAID');
    }
  };

  const submitOrderToDatabase = async (initialPaymentStatus: 'UNPAID' | 'PAID') => {
    try {
      setSubmitting(true);
      setErrorMsg('');

      const { data: orderData, error: orderError } = await supabase
        .from('orders')
        .insert({
          table_number: tableNumber,
          customer_name: customerName.trim(),
          payment_method: paymentMethod,
          payment_status: initialPaymentStatus,
          order_status: 'PENDING',
          total_amount: totalAmount,
        })
        .select()
        .single();

      if (orderError || !orderData) throw orderError;

      const itemsPayload = cart.map((entry, index) => ({
        order_id: orderData.id,
        menu_id: entry.menu.id,
        menu_name: entry.menu.name,
        quantity: entry.quantity,
        notes:
          [
            entry.notes.trim(),
            index === 0 && appliedPromo
              ? \`[Promo \${appliedPromo.code}: -\${formatRupiah(discountAmount)}]\`
              : '',
            index === 0 ? \`[PB1 10%: +\${formatRupiah(taxAmount)}]\` : '',
          ]
            .filter(Boolean)
            .join(' • ') || null,
        subtotal: entry.menu.price * entry.quantity,
      }));

      const { error: itemsError } = await supabase.from('order_items').insert(itemsPayload);
      if (itemsError) throw itemsError;

      // Simpan snapshot struk digital pelanggan dan buka struk otomatis
      const snapshot: ReceiptSnapshot = {
        orderId: orderData.id,
        tableNumber,
        customerName: customerName.trim(),
        paymentMethod,
        paymentStatus: initialPaymentStatus,
        createdAt: orderData.created_at || new Date().toISOString(),
        items: cart.map((entry) => ({
          name: entry.menu.name,
          qty: entry.quantity,
          subtotal: entry.menu.price * entry.quantity,
          notes: entry.notes.trim() || undefined,
        })),
        subtotal: subtotalAmount,
        tax: taxAmount,
        discount: discountAmount,
        promoCode: appliedPromo?.code,
        total: totalAmount,
      };

      setReceiptSnapshots((prev) => ({ ...prev, [orderData.id]: snapshot }));
      setActiveReceiptId(orderData.id);
      await fetchTableOrders();
      setCart([]);
      setAppliedPromo(null);
      setPromoInput('');
      setPromoMsg(null);
      setIsCartOpen(false);
      setShowQrisModal(false);
    } catch (err) {
      console.error(err);
      setErrorMsg('Gagal mengirim pesanan. Pastikan koneksi Supabase sudah terkonfigurasi.');
    } finally {
      setSubmitting(false);
    }
  };

  // Buka struk dari riwayat pesanan aktif meja ini
  const openReceiptForOrder = (ord: Order) => {
    if (!receiptSnapshots[ord.id]) {
      const itemsList =
        ord.order_items?.map((i) => ({
          name: i.menu_name,
          qty: i.quantity,
          subtotal: i.subtotal,
          notes: i.notes || undefined,
        })) || [];
      const itemsSub = itemsList.reduce((s, i) => s + i.subtotal, 0);
      setReceiptSnapshots((prev) => ({
        ...prev,
        [ord.id]: {
          orderId: ord.id,
          tableNumber: ord.table_number,
          customerName: ord.customer_name,
          paymentMethod: ord.payment_method,
          paymentStatus: ord.payment_status,
          createdAt: ord.created_at,
          items: itemsList,
          subtotal: itemsSub || ord.total_amount,
          tax: Math.max(0, ord.total_amount - itemsSub),
          discount: 0,
          total: ord.total_amount,
        },
      }));
    }
    setActiveReceiptId(ord.id);
  };

  const currentReceipt = activeReceiptId ? receiptSnapshots[activeReceiptId] : null;
  const tableCombinedTotal = tableOrders.reduce((sum, o) => sum + o.total_amount, 0);

  const categories = ['All', 'Coffee', 'Non-Coffee', 'Food', 'Snack'];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 pb-28">
      {/* Sticky Header */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200 px-4 py-3.5">
        <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-600">
              DapurQR Self-Order
            </span>
            <h1 className="text-base font-extrabold text-slate-900">Meja #{tableNumber}</h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsHelpOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold transition"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Panggil Staf</span>
            </button>
            <span className="hidden sm:inline-block px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
              ● Live
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 pt-4 space-y-5">
        {/* Notifikasi Panggil Staf */}
        {helpToast && (
          <div className="p-3.5 rounded-2xl bg-amber-600 text-white text-xs font-bold flex items-center justify-between gap-3 shadow-md">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 shrink-0" />
              <span>{helpToast}</span>
            </div>
            <button onClick={() => setHelpToast('')} className="text-white/80 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Multi-Order Active Tracker untuk Meja Ini */}
        {tableOrders.length > 0 && (
          <div className="p-4 rounded-2xl bg-slate-900 text-white shadow-md space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-400">
                <Layers className="w-3.5 h-3.5" />
                <span>Pesanan Aktif Meja #{tableNumber} ({tableOrders.length})</span>
              </div>
              <span className="text-xs font-extrabold text-white">
                Total: {formatRupiah(tableCombinedTotal)}
              </span>
            </div>

            <div className="space-y-2.5">
              {tableOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="p-3 rounded-xl bg-white/10 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {ord.order_status === 'PENDING' && (
                      <Clock className="w-6 h-6 text-amber-400 shrink-0" />
                    )}
                    {ord.order_status === 'COOKING' && (
                      <ChefHat className="w-6 h-6 text-sky-400 shrink-0 animate-bounce" />
                    )}
                    {ord.order_status === 'SERVED' && (
                      <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="font-bold text-xs truncate">
                          {ord.order_status === 'PENDING' && 'Diterima Kasir'}
                          {ord.order_status === 'COOKING' && 'Sedang Dimasak'}
                          {ord.order_status === 'SERVED' && 'Siap / Diantar'}
                        </p>
                        <span
                          className={\`text-[10px] px-2 py-0.5 rounded-full font-bold \${
                            ord.payment_status === 'PAID'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }\`}
                        >
                          {ord.payment_status === 'PAID' ? 'LUNAS' : 'KASIR'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 mt-0.5 truncate">
                        {ord.customer_name} • {formatRupiah(ord.total_amount)}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => openReceiptForOrder(ord)}
                    className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold flex items-center gap-1 shrink-0 transition"
                  >
                    <Receipt className="w-3 h-3" /> Struk
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Search Bar */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari kopi, matcha, makanan..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:border-slate-900"
          />
        </div>

        {/* Category Filter */}
        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={\`px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition \${
                selectedCategory === cat
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }\`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Menu List */}
        {loading ? (
          <div className="text-center py-12 text-sm text-slate-500">Memuat daftar menu...</div>
        ) : fetchError ? (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
            Gagal memuat menu: {fetchError}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredMenus.map((menu) => {
              const inCart = cart.find((c) => c.menu.id === menu.id);
              const isBestSeller = isMenuBestSeller(menu);
              const displayDesc = cleanMenuDescription(menu.description);
              return (
                <div
                  key={menu.id}
                  className="p-3.5 bg-white rounded-2xl border border-slate-200 flex gap-3.5 items-center shadow-2xs"
                >
                  <img
                    src={
                      menu.image_url ||
                      'https://placehold.co/200x200/e2e8f0/475569?text=Menu'
                    }
                    alt={menu.name}
                    className="w-20 h-20 rounded-xl object-cover shrink-0 bg-slate-100"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-bold uppercase text-amber-700 bg-amber-50 px-2 py-0.5 rounded">
                        {menu.category}
                      </span>
                      {isBestSeller && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-purple-700 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded">
                          <Sparkles className="w-2.5 h-2.5" /> Best Seller
                        </span>
                      )}
                      {!menu.is_available && (
                        <span className="text-[10px] font-bold uppercase text-rose-700 bg-rose-50 px-2 py-0.5 rounded">
                          Habis
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-sm text-slate-900 mt-1 truncate">{menu.name}</h3>
                    <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">
                      {displayDesc}
                    </p>
                    <div className="flex items-center justify-between mt-2">
                      <span className="font-extrabold text-sm text-slate-900">
                        {formatRupiah(menu.price)}
                      </span>

                      {inCart ? (
                        <div className="flex items-center gap-2 bg-slate-100 rounded-xl p-1">
                          <button
                            onClick={() => updateQty(menu.id, -1)}
                            className="w-6 h-6 rounded-lg bg-white flex items-center justify-center shadow-2xs"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="text-xs font-extrabold px-1">{inCart.quantity}</span>
                          <button
                            onClick={() => updateQty(menu.id, 1)}
                            className="w-6 h-6 rounded-lg bg-slate-900 text-white flex items-center justify-center"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          disabled={!menu.is_available}
                          onClick={() => addToCart(menu)}
                          className="px-3 py-1.5 rounded-xl bg-slate-900 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold hover:bg-amber-600 transition"
                        >
                          + Tambah
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Modal Bantuan Meja / Panggil Pelayan */}
      {isHelpOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full max-w-sm rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div>
                <h3 className="font-extrabold text-base text-slate-900">Bantuan Meja #{tableNumber}</h3>
                <p className="text-xs text-slate-500">Pilih kebutuhan yang diperlukan di mejamu</p>
              </div>
              <button
                onClick={() => setIsHelpOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {[
                'Panggil Pelayan',
                'Minta Alat Makan / Tisu',
                'Bersihkan Meja',
                'Minta Air Mineral',
              ].map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => triggerTableAssistance(item)}
                  className="p-3.5 rounded-2xl border border-slate-200 hover:border-amber-500 hover:bg-amber-50/50 text-left text-xs font-bold text-slate-800 transition"
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Floating Cart Bar */}
      {totalItems > 0 && (
        <div className="fixed bottom-4 inset-x-4 z-30 max-w-lg mx-auto">
          <button
            onClick={() => setIsCartOpen(true)}
            className="w-full py-3.5 px-5 rounded-2xl bg-slate-900 text-white flex items-center justify-between shadow-xl hover:bg-slate-800 transition"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-amber-500 text-slate-950 font-extrabold text-xs flex items-center justify-center">
                {totalItems}
              </div>
              <span className="text-sm font-bold">Lihat Keranjang</span>
            </div>
            <span className="text-sm font-extrabold">{formatRupiah(totalAmount)} →</span>
          </button>
        </div>
      )}

      {/* Cart & Checkout Drawer */}
      {isCartOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl p-5 max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-amber-600" />
                <h2 className="font-extrabold text-base">Pesanan Meja #{tableNumber}</h2>
              </div>
              <button
                onClick={() => setIsCartOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {cart.map((entry) => {
                const variants = QUICK_VARIANTS[entry.menu.category] || [];
                const activeTags = entry.notes
                  .split(',')
                  .map((s) => s.trim().toLowerCase())
                  .filter(Boolean);

                return (
                  <div
                    key={entry.menu.id}
                    className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5"
                  >
                    <div className="flex justify-between items-center">
                      <div>
                        <p className="text-sm font-bold text-slate-900">{entry.menu.name}</p>
                        <p className="text-xs text-slate-500">
                          {formatRupiah(entry.menu.price * entry.quantity)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => updateQty(entry.menu.id, -1)}
                          className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="text-xs font-bold">{entry.quantity}</span>
                        <button
                          onClick={() => updateQty(entry.menu.id, 1)}
                          className="w-7 h-7 rounded-lg bg-slate-900 text-white flex items-center justify-center"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Quick Varian / Add-on Chips */}
                    {variants.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {variants.map((tag) => {
                          const isSelected = activeTags.includes(tag.toLowerCase());
                          return (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => toggleVariantTag(entry.menu.id, tag)}
                              className={\`px-2.5 py-1 rounded-lg text-[11px] font-bold transition \${
                                isSelected
                                  ? 'bg-slate-900 text-white'
                                  : 'bg-white border border-slate-200 text-slate-600 hover:border-slate-400'
                              }\`}
                            >
                              {isSelected ? \`✓ \${tag}\` : \`+ \${tag}\`}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <input
                      type="text"
                      value={entry.notes}
                      onChange={(e) => updateNotes(entry.menu.id, e.target.value)}
                      placeholder="Catatan tambahan (opsional)..."
                      className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs focus:outline-none focus:border-slate-900"
                    />
                  </div>
                );
              })}
            </div>

            <div className="space-y-3 pt-2">
              {/* Input Kode Promo */}
              <div className="p-3 rounded-2xl bg-amber-50/60 border border-amber-200/80 space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                  <Tag className="w-3.5 h-3.5" /> Punya Kode Promo?
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value)}
                    placeholder="Coba: NGOPI10 atau HEMAT15"
                    className="flex-1 px-3 py-2 rounded-xl bg-white border border-amber-200 text-xs uppercase font-semibold focus:outline-none focus:border-slate-900"
                  />
                  <button
                    type="button"
                    onClick={handleApplyPromo}
                    className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition"
                  >
                    Pakai
                  </button>
                </div>
                {promoMsg && (
                  <p
                    className={\`text-[11px] font-semibold \${
                      promoMsg.type === 'ok' ? 'text-emerald-700' : 'text-rose-600'
                    }\`}
                  >
                    {promoMsg.text}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama Pemesan *
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Masukkan nama kamu..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Metode Pembayaran
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('QRIS')}
                    className={\`p-3 rounded-xl border text-left flex items-center gap-2.5 transition \${
                      paymentMethod === 'QRIS'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }\`}
                  >
                    <QrCode className="w-4 h-4 shrink-0" />
                    <div>
                      <div className="text-xs font-bold">QRIS Instan</div>
                      <div className="text-[10px] opacity-75">Langsung diproses</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPaymentMethod('CASH')}
                    className={\`p-3 rounded-xl border text-left flex items-center gap-2.5 transition \${
                      paymentMethod === 'CASH'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }\`}
                  >
                    <Wallet className="w-4 h-4 shrink-0" />
                    <div>
                      <div className="text-xs font-bold">Bayar di Kasir</div>
                      <div className="text-[10px] opacity-75">Tunai / Debit</div>
                    </div>
                  </button>
                </div>
              </div>
            </div>

            {errorMsg && (
              <p className="text-xs font-semibold text-rose-600 bg-rose-50 p-2.5 rounded-xl">
                {errorMsg}
              </p>
            )}

            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="flex justify-between text-xs text-slate-500">
                <span>Subtotal Menu</span>
                <span>{formatRupiah(subtotalAmount)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-xs text-emerald-700 font-bold">
                  <span>Diskon Voucher ({appliedPromo?.code})</span>
                  <span>- {formatRupiah(discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-xs text-slate-500">
                <span>Pajak Resto (PB1 10%)</span>
                <span>{formatRupiah(taxAmount)}</span>
              </div>
              <div className="flex items-center justify-between pt-1">
                <div>
                  <span className="text-xs text-slate-500 block">Total Pembayaran</span>
                  <span className="text-lg font-extrabold text-slate-900">
                    {formatRupiah(totalAmount)}
                  </span>
                </div>
                <button
                  disabled={submitting}
                  onClick={handleInitiateCheckout}
                  className="px-6 py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold transition shadow-sm"
                >
                  {submitting ? 'Memproses...' : 'Pesan Sekarang'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Pembayaran QRIS */}
      {showQrisModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl p-6 text-center space-y-4 shadow-2xl">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-50 text-sky-700 text-xs font-bold">
              <Utensils className="w-3.5 h-3.5" /> QRIS Payment Gateway
            </div>
            <h3 className="text-lg font-extrabold text-slate-900">Scan QRIS untuk Membayar</h3>
            <p className="text-2xl font-extrabold text-amber-600">{formatRupiah(totalAmount)}</p>

            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 inline-block">
              <img
                src={\`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=DAPURQR-MEJA-\${tableNumber}-\${totalAmount}\`}
                alt="QRIS Code"
                className="w-44 h-44 mx-auto rounded-lg"
              />
            </div>

            <p className="text-xs text-slate-500">
              Simulasi Demo: Klik tombol konfirmasi di bawah setelah memindai QRIS.
            </p>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setShowQrisModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
              >
                Batal
              </button>
              <button
                disabled={submitting}
                onClick={() => submitOrderToDatabase('PAID')}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                {submitting ? 'Mengirim...' : 'Saya Sudah Bayar ✓'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal E-Receipt / Struk Digital Pelanggan */}
      {currentReceipt && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl p-6 space-y-4 shadow-2xl font-mono text-xs text-slate-800">
            <div className="text-center border-b border-dashed border-slate-300 pb-3">
              <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-sans font-bold text-[11px] mb-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> Bukti Pesanan Resmi
              </div>
              <h3 className="font-sans font-extrabold text-base text-slate-900">DAPURQR CAFE</h3>
              <p className="text-[11px] text-slate-500 font-sans">Self-Order Digital Receipt</p>
            </div>

            <div className="space-y-1 text-[11px] border-b border-dashed border-slate-300 pb-3">
              <div className="flex justify-between">
                <span className="text-slate-500">No. Order</span>
                <span className="font-bold">#{currentReceipt.orderId.slice(0, 8).toUpperCase()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Meja / Nama</span>
                <span className="font-bold">
                  Meja #{currentReceipt.tableNumber} • {currentReceipt.customerName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Waktu</span>
                <span>
                  {new Date(currentReceipt.createdAt).toLocaleString('id-ID', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Pembayaran</span>
                <span className="font-bold">
                  {currentReceipt.paymentMethod} ({currentReceipt.paymentStatus === 'PAID' ? 'LUNAS' : 'KASIR'})
                </span>
              </div>
            </div>

            <div className="space-y-2 border-b border-dashed border-slate-300 pb-3">
              {currentReceipt.items.map((item, idx) => (
                <div key={idx}>
                  <div className="flex justify-between">
                    <span>
                      {item.qty}x {item.name}
                    </span>
                    <span className="font-bold">{formatRupiah(item.subtotal)}</span>
                  </div>
                  {item.notes && (
                    <p className="text-[10px] text-slate-500 pl-3">* {item.notes}</p>
                  )}
                </div>
              ))}
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-slate-500">
                <span>Subtotal</span>
                <span>{formatRupiah(currentReceipt.subtotal)}</span>
              </div>
              {currentReceipt.discount > 0 && (
                <div className="flex justify-between text-emerald-700 font-bold">
                  <span>Diskon ({currentReceipt.promoCode})</span>
                  <span>- {formatRupiah(currentReceipt.discount)}</span>
                </div>
              )}
              {currentReceipt.tax > 0 && (
                <div className="flex justify-between text-slate-500">
                  <span>Pajak Resto (PB1 10%)</span>
                  <span>{formatRupiah(currentReceipt.tax)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-1">
                <span>TOTAL</span>
                <span>{formatRupiah(currentReceipt.total)}</span>
              </div>
            </div>

            <div className="flex gap-2 pt-2 font-sans">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 font-bold flex items-center justify-center gap-1.5 transition"
              >
                <Printer className="w-3.5 h-3.5" /> Cetak / PDF
              </button>
              <button
                type="button"
                onClick={() => setActiveReceiptId(null)}
                className="flex-1 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold transition"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CustomerOrderPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-slate-500">Memuat halaman meja...</div>}>
      <OrderContent />
    </Suspense>
  );
}
`;

const adminPageCode = `'use client';

import React, { useEffect, useState, useRef, useMemo } from 'react';
import Link from 'next/link';
import { QRCodeCanvas } from 'qrcode.react';
import { supabase, MenuItem, Order, formatRupiah } from '@/lib/supabase';
import {
  ChefHat,
  QrCode,
  UtensilsCrossed,
  CheckCircle2,
  Clock,
  Plus,
  Trash2,
  Download,
  ArrowLeft,
  BellRing,
  Bell,
  Check,
  Volume2,
  VolumeX,
  Pencil,
  Lock,
  Unlock,
  Printer,
  FileSpreadsheet,
  LayoutGrid,
  Search,
  X,
  Flame,
  AlertTriangle,
  Ban,
  Star,
} from 'lucide-react';

const STAFF_PIN = '1234';
const BEST_SELLER_TAG = '⭐ Best Seller';
const LEGACY_BEST_SELLERS = [
  'Kopi Susu Gula Aren',
  'Chicken Katsu Curry Rice',
  'Matcha Oat Latte',
  'Beef Gyudon Rice Bowl',
];

function checkMenuBestSeller(menu: MenuItem): boolean {
  return (
    (menu.description || '').includes(BEST_SELLER_TAG) ||
    LEGACY_BEST_SELLERS.some((b) => b.toLowerCase() === menu.name.toLowerCase())
  );
}

const TABLE_NUMBERS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];

function normalizeTableNum(val: string) {
  return String(val || '1').trim().replace(/^0+(?=\d)/, '') || '1';
}

function formatElapsedSla(createdAt: string, nowMs: number) {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(createdAt).getTime()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  const label = \`\${String(mins).padStart(2, '0')}:\${String(secs).padStart(2, '0')}\`;
  return { mins, label, isLate: mins >= 10 };
}

export default function AdminDashboardPage() {
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  const [activeTab, setActiveTab] = useState<'orders' | 'tables' | 'menus' | 'qr'>('orders');
  const [orderFilter, setOrderFilter] = useState<'ALL' | 'ACTIVE' | 'UNPAID' | 'SERVED'>('ALL');
  const [orders, setOrders] = useState<Order[]>([]);
  const [menus, setMenus] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [realtimeBanner, setRealtimeBanner] = useState<string>('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [nowTick, setNowTick] = useState<number>(0);

  // Filter Tanggal Laporan Excel & Modal Konfirmasi Batal Order
  const [reportScope, setReportScope] = useState<'TODAY' | 'ALL'>('TODAY');
  const [cancelTargetOrder, setCancelTargetOrder] = useState<Order | null>(null);

  // Modal Struk Kasir
  const [printOrder, setPrintOrder] = useState<Order | null>(null);

  // Filter & Pencarian Kelola Menu
  const [menuSearch, setMenuSearch] = useState('');
  const [menuCategoryFilter, setMenuCategoryFilter] = useState('All');

  // Form Tambah Menu
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<'Coffee' | 'Non-Coffee' | 'Food' | 'Snack'>('Coffee');
  const [newPrice, setNewPrice] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newImg, setNewImg] = useState('');
  const [newIsBestSeller, setNewIsBestSeller] = useState(false);

  // State Edit Harga Cepat
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [editingPriceVal, setEditingPriceVal] = useState<string>('');

  // State QR Generator (dimulai kosong agar bebas diketik)
  const [qrTable, setQrTable] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://dapur-qr.vercel.app');
  const qrWrapperRef = useRef<HTMLDivElement>(null);
  const activeQrTable = qrTable || '1';

  // Helper bunyi notifikasi via Web Audio API
  const playChime = (forcePlay = false) => {
    if ((!soundEnabled && !forcePlay) || typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.15);
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
    } catch {
      // Abaikan jika browser memblokir autoplay audio sebelum interaksi
    }
  };

  useEffect(() => {
    setNowTick(Date.now());
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setBaseUrl(window.location.origin);
      if (sessionStorage.getItem('dapurqr_staff_unlocked') === 'true') {
        setIsUnlocked(true);
      }
    }
    fetchInitialData();

    const orderChannel = supabase
      .channel('admin-realtime-orders')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const incoming = payload.new as Order;
            const isAssist = incoming.customer_name?.startsWith('🔔 BANTUAN:');
            setRealtimeBanner(
              isAssist
                ? \`🚨 Panggilan Bantuan dari Meja #\${incoming.table_number}: \${incoming.customer_name.replace('🔔 BANTUAN: ', '')}!\`
                : \`Pesanan baru masuk dari Meja #\${incoming.table_number} (\${incoming.customer_name})!\`
            );
            playChime();
            setTimeout(() => setRealtimeBanner(''), 6000);
          }
          fetchOrdersWithItems();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(orderChannel);
    };
  }, []);

  async function fetchInitialData() {
    setLoading(true);
    await Promise.all([fetchOrdersWithItems(), fetchMenus()]);
    setLoading(false);
  }

  async function fetchOrdersWithItems() {
    const { data, error } = await supabase
      .from('orders')
      .select('*, order_items(*)')
      .order('created_at', { ascending: false });

    if (!error && data) {
      setOrders(data as Order[]);
    }
  }

  async function fetchMenus() {
    const { data, error } = await supabase
      .from('menus')
      .select('*')
      .order('created_at', { ascending: false });

    if (!error && data) {
      setMenus(data as MenuItem[]);
    }
  }

  async function markOrderAsPaid(orderId: string) {
    await supabase.from('orders').update({ payment_status: 'PAID' }).eq('id', orderId);
    fetchOrdersWithItems();
  }

  async function updateOrderStatus(orderId: string, nextStatus: 'COOKING' | 'SERVED') {
    await supabase.from('orders').update({ order_status: nextStatus }).eq('id', orderId);
    fetchOrdersWithItems();
  }

  async function resolveAssistanceCall(orderId: string) {
    await supabase.from('orders').delete().eq('id', orderId);
    fetchOrdersWithItems();
  }

  async function confirmCancelOrder() {
    if (!cancelTargetOrder) return;
    await supabase.from('orders').delete().eq('id', cancelTargetOrder.id);
    setCancelTargetOrder(null);
    fetchOrdersWithItems();
  }

  async function handleAddMenu(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || !newPrice) return;

    const baseDesc = newDesc.trim() || 'Menu spesial DapurQR';
    const finalDesc = newIsBestSeller ? \`\${BEST_SELLER_TAG} • \${baseDesc}\` : baseDesc;

    await supabase.from('menus').insert({
      name: newName.trim(),
      category: newCategory,
      price: parseInt(newPrice, 10),
      description: finalDesc,
      image_url:
        newImg.trim() ||
        'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=600&q=80',
      is_available: true,
    });

    setNewName('');
    setNewPrice('');
    setNewDesc('');
    setNewImg('');
    setNewIsBestSeller(false);
    fetchMenus();
  }

  async function toggleMenuBestSeller(menu: MenuItem) {
    const currentlyBest = (menu.description || '').includes(BEST_SELLER_TAG);
    const cleaned = (menu.description || '')
      .replace(BEST_SELLER_TAG, '')
      .replace(/^\s*•\s*|\s*•\s*$/g, '')
      .trim();
    const nextDesc = currentlyBest
      ? cleaned || 'Menu spesial DapurQR'
      : cleaned
      ? \`\${BEST_SELLER_TAG} • \${cleaned}\`
      : BEST_SELLER_TAG;

    await supabase.from('menus').update({ description: nextDesc }).eq('id', menu.id);
    fetchMenus();
  }

  async function saveUpdatedPrice(menuId: string) {
    const parsed = parseInt(editingPriceVal, 10);
    if (!isNaN(parsed) && parsed >= 0) {
      await supabase.from('menus').update({ price: parsed }).eq('id', menuId);
      fetchMenus();
    }
    setEditingPriceId(null);
  }

  async function toggleMenuStock(menu: MenuItem) {
    await supabase
      .from('menus')
      .update({ is_available: !menu.is_available })
      .eq('id', menu.id);
    fetchMenus();
  }

  async function deleteMenu(menuId: string) {
    await supabase.from('menus').delete().eq('id', menuId);
    fetchMenus();
  }

  function downloadQrPng() {
    const canvas = qrWrapperRef.current?.querySelector('canvas');
    if (!canvas) return;
    const pngUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = pngUrl;
    link.download = \`QR-Meja-\${activeQrTable}.png\`;
    link.click();
  }

  // Export Laporan Penjualan ke Excel (.xls) dengan filter Hari Ini / Semua Riwayat
  function exportOrdersExcel() {
    const todayStr = new Date().toDateString();
    const targetOrders =
      reportScope === 'TODAY'
        ? foodOrders.filter((o) => new Date(o.created_at).toDateString() === todayStr)
        : foodOrders;

    const headers = [
      'ID Order',
      'Waktu',
      'Meja',
      'Pelanggan',
      'Metode Bayar',
      'Status Bayar',
      'Status Dapur',
      'Total (Rp)',
      'Rincian Item',
    ];

    const rowsHtml = targetOrders
      .map((o) => {
        const itemsText =
          o.order_items?.map((i) => \`\${i.quantity}x \${i.menu_name}\`).join(' | ') || '-';
        const formattedDate = new Date(o.created_at)
          .toLocaleString('id-ID', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
          .replace(',', '');

        return \`<tr>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">#\${o.id.slice(0, 8).toUpperCase()}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">\${formattedDate}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">Meja #\${o.table_number}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">\${o.customer_name}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">\${o.payment_method}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">\${o.payment_status}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">\${o.order_status}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;text-align:right;mso-number-format:'\\#\\,\\#\\#0';" x:num="\${o.total_amount}">\${o.total_amount}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">\${itemsText}</td>
        </tr>\`;
      })
      .join('');

    const totalAllAmount = targetOrders.reduce((sum, o) => sum + o.total_amount, 0);
    const totalPaidAmount = targetOrders
      .filter((o) => o.payment_status === 'PAID')
      .reduce((sum, o) => sum + o.total_amount, 0);
    const lastDataRow = Math.max(2, targetOrders.length + 1);

    const tableHtml = \`<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head><meta charset="utf-8" /></head>
      <body>
        <table style="border-collapse:collapse;font-family:Calibri,sans-serif;font-size:11pt;">
          <thead>
            <tr>
              \${headers
                .map(
                  (h) =>
                    \`<th style="border:1px solid #94a3b8;background-color:#0f172a;color:#ffffff;font-weight:bold;padding:8px 12px;text-align:left;">\${h}</th>\`
                )
                .join('')}
            </tr>
          </thead>
          <tbody>
            \${rowsHtml}
            <tr>
              <td colspan="7" style="border:1px solid #94a3b8;background-color:#f1f5f9;font-weight:bold;padding:8px 10px;text-align:right;">TOTAL SEMUA ORDER (\${targetOrders.length} Transaksi)</td>
              <td style="border:1px solid #94a3b8;background-color:#f1f5f9;font-weight:bold;padding:8px 10px;text-align:right;mso-number-format:'\\#\\,\\#\\#0';" x:num="\${totalAllAmount}" x:fmla="=SUM(H2:H\${lastDataRow})">\${totalAllAmount}</td>
              <td style="border:1px solid #94a3b8;background-color:#f1f5f9;padding:8px 10px;"></td>
            </tr>
            <tr>
              <td colspan="7" style="border:1px solid #94a3b8;background-color:#ecfdf5;color:#065f46;font-weight:bold;padding:8px 10px;text-align:right;">TOTAL OMSET BERSIH (STATUS PAID / LUNAS)</td>
              <td style="border:1px solid #94a3b8;background-color:#ecfdf5;color:#065f46;font-weight:bold;padding:8px 10px;text-align:right;mso-number-format:'\\#\\,\\#\\#0';" x:num="\${totalPaidAmount}" x:fmla='=SUMIF(F2:F\${lastDataRow},"PAID",H2:H\${lastDataRow})'>\${totalPaidAmount}</td>
              <td style="border:1px solid #94a3b8;background-color:#ecfdf5;padding:8px 10px;"></td>
            </tr>
          </tbody>
        </table>
      </body>
    </html>\`;

    const blob = new Blob([tableHtml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const suffix = reportScope === 'TODAY' ? 'Hari-Ini' : 'Semua-Riwayat';
    link.download = \`Laporan-Penjualan-DapurQR-\${suffix}-\${new Date().toISOString().slice(0, 10)}.xls\`;
    link.click();
    URL.revokeObjectURL(url);
  }

  // Pisahkan panggilan bantuan meja dan pesanan makanan/minuman
  const assistCalls = orders.filter(
    (o) => o.customer_name?.startsWith('🔔 BANTUAN:') && o.order_status !== 'SERVED'
  );
  const foodOrders = orders.filter((o) => !o.customer_name?.startsWith('🔔 BANTUAN:'));

  const paidRevenue = foodOrders
    .filter((o) => o.payment_status === 'PAID')
    .reduce((sum, o) => sum + o.total_amount, 0);
  const activeCount = foodOrders.filter((o) => o.order_status !== 'SERVED').length;

  // Hitung Top 3 Menu Terlaris dari seluruh item pesanan
  const topSellingMenus = useMemo(() => {
    const tally: Record<string, number> = {};
    foodOrders.forEach((o) => {
      o.order_items?.forEach((item) => {
        tally[item.menu_name] = (tally[item.menu_name] || 0) + item.quantity;
      });
    });
    const sorted = Object.entries(tally)
      .map(([name, qty]) => ({ name, qty }))
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 3);
    const maxQty = sorted[0]?.qty || 1;
    return sorted.map((item) => ({ ...item, pct: Math.round((item.qty / maxQty) * 100) }));
  }, [foodOrders]);

  const filteredOrders = foodOrders.filter((o) => {
    if (orderFilter === 'ACTIVE') return o.order_status !== 'SERVED';
    if (orderFilter === 'UNPAID') return o.payment_status === 'UNPAID';
    if (orderFilter === 'SERVED') return o.order_status === 'SERVED';
    return true;
  });

  // Filter daftar menu pada tab Kelola Menu
  const filteredAdminMenus = useMemo(() => {
    return menus.filter((m) => {
      const matchCat = menuCategoryFilter === 'All' || m.category === menuCategoryFilter;
      const matchSearch = m.name.toLowerCase().includes(menuSearch.toLowerCase());
      return matchCat && matchSearch;
    });
  }, [menus, menuCategoryFilter, menuSearch]);

  const handlePinSubmit = (val: string) => {
    if (val === STAFF_PIN) {
      setIsUnlocked(true);
      setPinError(false);
      setPinInput('');
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('dapurqr_staff_unlocked', 'true');
      }
      playChime(true);
    } else {
      setPinError(true);
      setPinInput('');
    }
  };

  const handleDigitClick = (digit: string) => {
    if (pinInput.length >= 4) return;
    const next = pinInput + digit;
    setPinInput(next);
    setPinError(false);
    if (next.length === 4) {
      setTimeout(() => handlePinSubmit(next), 150);
    }
  };

  const handleLockScreen = () => {
    setIsUnlocked(false);
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('dapurqr_staff_unlocked');
    }
  };

  if (!isUnlocked) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white rounded-3xl border border-slate-200 p-7 shadow-lg text-center space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-slate-900 text-white flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-extrabold text-lg text-slate-900">Akses Khusus Staf & Dapur</h1>
            <p className="text-xs text-slate-500 mt-1">
              Masukkan 4-digit PIN kasir untuk membuka dashboard operasional.
            </p>
          </div>

          <div className="flex justify-center gap-3 py-1">
            {[0, 1, 2, 3].map((idx) => (
              <span
                key={idx}
                className={\`w-3.5 h-3.5 rounded-full transition \${
                  pinInput.length > idx ? 'bg-slate-900 scale-110' : 'bg-slate-200'
                }\`}
              />
            ))}
          </div>

          {pinError && (
            <p className="text-xs font-bold text-rose-600">PIN salah. Gunakan PIN demo: 1234</p>
          )}

          <div className="grid grid-cols-3 gap-2.5 pt-1">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  if (key === 'C') {
                    setPinInput('');
                    setPinError(false);
                  } else if (key === '⌫') {
                    setPinInput((prev) => prev.slice(0, -1));
                  } else {
                    handleDigitClick(key);
                  }
                }}
                className="py-3 rounded-2xl bg-slate-50 hover:bg-slate-100 active:scale-95 border border-slate-200 font-extrabold text-base text-slate-800 transition"
              >
                {key}
              </button>
            ))}
          </div>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
            <Link href="/" className="text-slate-500 hover:text-slate-900 font-semibold">
              ← Kembali
            </Link>
            <span className="text-slate-400">
              PIN Demo: <strong className="text-slate-700">1234</strong>
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Top Bar Responsif (2 Baris Rapi di HP, 1 Baris di Tablet/Desktop) */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 sm:py-0 sm:h-16 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Link
                href="/"
                className="w-9 h-9 rounded-xl border border-slate-200 flex items-center justify-center hover:bg-slate-100 shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </Link>
              <div className="min-w-0">
                <h1 className="font-extrabold text-sm sm:text-base text-slate-900 truncate">
                  DapurQR Operational
                </h1>
                <p className="text-[11px] text-emerald-600 font-semibold">● Realtime Sync Active</p>
              </div>
            </div>

            {/* Tombol Kunci & Suara muncul di kanan atas saat di HP */}
            <div className="flex sm:hidden items-center gap-1.5 shrink-0">
              <button
                onClick={handleLockScreen}
                title="Kunci Layar Staf"
                className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-xs font-bold transition"
              >
                <Unlock className="w-4 h-4" />
              </button>

              <button
                onClick={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  if (next) playChime(true);
                }}
                title={soundEnabled ? 'Suara Notifikasi Aktif' : 'Suara Dibisukan'}
                className={\`p-2 rounded-xl border text-xs font-bold transition \${
                  soundEnabled
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-slate-100 border-slate-200 text-slate-400'
                }\`}
              >
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleLockScreen}
              title="Kunci Layar Staf"
              className="hidden sm:inline-flex p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-xs font-bold transition"
            >
              <Unlock className="w-4 h-4" />
            </button>

            <button
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                if (next) playChime(true);
              }}
              title={soundEnabled ? 'Suara Notifikasi Aktif' : 'Suara Dibisukan'}
              className={\`hidden sm:inline-flex p-2 rounded-xl border text-xs font-bold transition \${
                soundEnabled
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-slate-100 border-slate-200 text-slate-400'
              }\`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            {/* Navigation Tabs (Full Width Grid di HP, Inline di Desktop) */}
            <div className="grid grid-cols-4 sm:flex items-center gap-1 bg-slate-100 p-1 rounded-xl w-full sm:w-auto">
              <button
                onClick={() => setActiveTab('orders')}
                className={\`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition \${
                  activeTab === 'orders' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }\`}
              >
                <ChefHat className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Order ({activeCount})</span>
              </button>
              <button
                onClick={() => setActiveTab('tables')}
                className={\`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition \${
                  activeTab === 'tables' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }\`}
              >
                <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Meja</span>
              </button>
              <button
                onClick={() => setActiveTab('menus')}
                className={\`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition \${
                  activeTab === 'menus' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }\`}
              >
                <UtensilsCrossed className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Menu</span>
              </button>
              <button
                onClick={() => setActiveTab('qr')}
                className={\`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition \${
                  activeTab === 'qr' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }\`}
              >
                <QrCode className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">QR</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Notifikasi Realtime Masuk */}
        {realtimeBanner && (
          <div className="p-4 rounded-2xl bg-amber-600 text-white font-bold text-sm flex items-center gap-3 shadow-lg animate-pulse">
            <BellRing className="w-5 h-5 shrink-0" />
            <span>{realtimeBanner}</span>
          </div>
        )}

        {/* Alert Panggilan Bantuan Pelayan dari Meja */}
        {assistCalls.length > 0 && (
          <div className="p-4 rounded-2xl bg-rose-50 border-2 border-rose-300 space-y-2.5 shadow-xs">
            <div className="flex items-center gap-2 text-rose-800 font-extrabold text-xs uppercase tracking-wider">
              <Bell className="w-4 h-4 animate-bounce" />
              <span>Panggilan Bantuan Meja ({assistCalls.length})</span>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {assistCalls.map((call) => (
                <div
                  key={call.id}
                  className="p-3 rounded-xl bg-white border border-rose-200 flex items-center justify-between gap-2 shadow-2xs"
                >
                  <div>
                    <span className="inline-block px-2.5 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-extrabold">
                      Meja #{normalizeTableNum(call.table_number)}
                    </span>
                    <p className="font-bold text-xs text-slate-900 mt-1">
                      {call.customer_name.replace('🔔 BANTUAN: ', '')}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {new Date(call.created_at).toLocaleTimeString('id-ID', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      WIB
                    </p>
                  </div>
                  <button
                    onClick={() => resolveAssistanceCall(call.id)}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1 transition"
                  >
                    <Check className="w-3.5 h-3.5" /> Selesai
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Ringkasan Metrik + Filter Export Excel */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-5 bg-white rounded-2xl border border-slate-200 flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-bold uppercase text-slate-400">Pendapatan Lunas</span>
              <p className="text-2xl font-extrabold text-slate-900 mt-1">
                {formatRupiah(paidRevenue)}
              </p>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setReportScope('TODAY')}
                  className={\`px-2 py-0.5 rounded-md transition \${
                    reportScope === 'TODAY' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }\`}
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  onClick={() => setReportScope('ALL')}
                  className={\`px-2 py-0.5 rounded-md transition \${
                    reportScope === 'ALL' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }\`}
                >
                  Semua
                </button>
              </div>
              <button
                type="button"
                onClick={exportOrdersExcel}
                title="Download Laporan Transaksi Excel"
                className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1 transition"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel
              </button>
            </div>
          </div>
          <div className="p-5 bg-white rounded-2xl border border-slate-200">
            <span className="text-xs font-bold uppercase text-slate-400">Pesanan Aktif Dapur</span>
            <p className="text-2xl font-extrabold text-amber-600 mt-1">{activeCount} Pesanan</p>
          </div>
          <div className="p-5 bg-white rounded-2xl border border-slate-200">
            <span className="text-xs font-bold uppercase text-slate-400">Total Transaksi</span>
            <p className="text-2xl font-extrabold text-slate-900 mt-1">{foodOrders.length} Order</p>
          </div>
        </div>

        {/* Top 3 Menu Terlaris (Best Seller Analytics) */}
        {topSellingMenus.length > 0 && (
          <div className="p-5 bg-white rounded-2xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-amber-600" />
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Top 3 Menu Terlaris
                </h2>
              </div>
              <span className="text-[11px] text-slate-400">Berdasarkan jumlah porsi terjual</span>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              {topSellingMenus.map((item, idx) => (
                <div key={item.name} className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="truncate text-slate-900">
                      #{idx + 1} {item.name}
                    </span>
                    <span className="text-amber-700 shrink-0 ml-2">{item.qty} terjual</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-amber-500 rounded-full transition-all"
                      style={{ width: \`\${item.pct}%\` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================= TAB 1: REAL-TIME ORDERS ================= */}
        {activeTab === 'orders' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {[
                { key: 'ALL', label: \`Semua (\${foodOrders.length})\` },
                { key: 'ACTIVE', label: \`Perlu Diproses (\${activeCount})\` },
                {
                  key: 'UNPAID',
                  label: \`Belum Bayar (\${foodOrders.filter((o) => o.payment_status === 'UNPAID').length})\`,
                },
                {
                  key: 'SERVED',
                  label: \`Selesai (\${foodOrders.filter((o) => o.order_status === 'SERVED').length})\`,
                },
              ].map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setOrderFilter(tab.key as typeof orderFilter)}
                  className={\`px-3.5 py-1.5 rounded-full text-xs font-bold transition \${
                    orderFilter === tab.key
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }\`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {loading ? (
              <p className="text-sm text-slate-500 py-10 text-center">Memuat pesanan...</p>
            ) : filteredOrders.length === 0 ? (
              <div className="p-12 bg-white rounded-3xl border border-slate-200 text-center space-y-2">
                <p className="font-bold text-slate-800">Tidak ada pesanan pada filter ini</p>
                <p className="text-xs text-slate-500">
                  Buka halaman <code>/order/01</code> di tab lain untuk mensimulasikan pesanan pelanggan.
                </p>
              </div>
            ) : (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredOrders.map((order) => {
                  const sla = formatElapsedSla(order.created_at, nowTick);
                  const isActiveOrder = order.order_status !== 'SERVED';

                  return (
                    <div
                      key={order.id}
                      className={\`p-5 rounded-2xl border bg-white flex flex-col justify-between space-y-4 \${
                        !isActiveOrder
                          ? 'border-slate-200 opacity-75'
                          : sla.isLate
                          ? 'border-rose-400 ring-2 ring-rose-100 shadow-xs'
                          : 'border-slate-300 shadow-xs'
                      }\`}
                    >
                      <div>
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                          <div className="flex items-center gap-1.5">
                            <span className="px-3 py-1 rounded-xl bg-slate-900 text-white text-xs font-extrabold">
                              Meja #{order.table_number}
                            </span>
                            {isActiveOrder && (
                              <span
                                title="Durasi antrean dapur"
                                className={\`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-mono font-extrabold \${
                                  sla.isLate
                                    ? 'bg-rose-100 text-rose-700 animate-pulse'
                                    : 'bg-amber-50 text-amber-800'
                                }\`}
                              >
                                {sla.isLate && <AlertTriangle className="w-3 h-3" />}
                                {sla.label}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <span
                              className={\`text-[11px] font-bold px-2 py-0.5 rounded-full \${
                                order.payment_status === 'PAID'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-rose-50 text-rose-700'
                              }\`}
                            >
                              {order.payment_method} • {order.payment_status}
                            </span>
                            <button
                              type="button"
                              onClick={() => setPrintOrder(order)}
                              title="Cetak Struk Kasir"
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setCancelTargetOrder(order)}
                              title="Batalkan / Hapus Order"
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-3">
                          <h3 className="font-extrabold text-sm text-slate-900">
                            {order.customer_name}
                          </h3>
                          <p className="text-[11px] text-slate-400">
                            {new Date(order.created_at).toLocaleTimeString('id-ID', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}{' '}
                            WIB
                          </p>
                        </div>

                        <ul className="mt-3 space-y-2 text-xs">
                          {order.order_items?.map((item, idx) => (
                            <li key={idx} className="p-2 rounded-lg bg-slate-50">
                              <div className="flex justify-between font-bold text-slate-800">
                                <span>
                                  {item.quantity}x {item.menu_name}
                                </span>
                                <span>{formatRupiah(item.subtotal)}</span>
                              </div>
                              {item.notes && (
                                <p className="text-[11px] text-amber-700 mt-0.5 font-medium">
                                  Catatan: {item.notes}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="pt-3 border-t border-slate-100 space-y-2">
                        <div className="flex justify-between items-center text-sm font-extrabold">
                          <span className="text-xs text-slate-500 font-normal">Total</span>
                          <span>{formatRupiah(order.total_amount)}</span>
                        </div>

                        <div className="flex gap-2">
                          {order.payment_status === 'UNPAID' && (
                            <button
                              onClick={() => markOrderAsPaid(order.id)}
                              className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                            >
                              Terima Bayar
                            </button>
                          )}

                          {order.order_status === 'PENDING' && (
                            <button
                              onClick={() => updateOrderStatus(order.id, 'COOKING')}
                              className="flex-1 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center justify-center gap-1 transition"
                            >
                              <Clock className="w-3.5 h-3.5" /> Masak
                            </button>
                          )}

                          {order.order_status === 'COOKING' && (
                            <button
                              onClick={() => updateOrderStatus(order.id, 'SERVED')}
                              className="flex-1 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1 transition"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Selesai Antar
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 2: DENAH STATUS MEJA LIVE ================= */}
        {activeTab === 'tables' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-extrabold text-base text-slate-900">
                  Denah Status Meja Live (#01 – #12)
                </h2>
                <p className="text-xs text-slate-500">
                  Pantau kondisi setiap meja kafe secara langsung dalam satu layar.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold">
                <span className="flex items-center gap-1.5 text-rose-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Panggil Staf
                </span>
                <span className="flex items-center gap-1.5 text-amber-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Pesanan Aktif
                </span>
                <span className="flex items-center gap-1.5 text-slate-500">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-300" /> Kosong / Siap
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {TABLE_NUMBERS.map((num) => {
                const tableAssist = assistCalls.find(
                  (a) => normalizeTableNum(a.table_number) === num
                );
                const activeTableOrders = foodOrders.filter(
                  (o) =>
                    normalizeTableNum(o.table_number) === num &&
                    (o.order_status !== 'SERVED' || o.payment_status === 'UNPAID')
                );

                const statusState = tableAssist
                  ? 'ASSIST'
                  : activeTableOrders.length > 0
                  ? 'OCCUPIED'
                  : 'EMPTY';

                return (
                  <div
                    key={num}
                    className={\`p-4 rounded-2xl border-2 transition space-y-2.5 \${
                      statusState === 'ASSIST'
                        ? 'bg-rose-50 border-rose-400'
                        : statusState === 'OCCUPIED'
                        ? 'bg-amber-50/70 border-amber-300'
                        : 'bg-white border-slate-200'
                    }\`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-sm text-slate-900">Meja #{num}</span>
                      <span
                        className={\`text-[10px] font-extrabold px-2 py-0.5 rounded-full \${
                          statusState === 'ASSIST'
                            ? 'bg-rose-600 text-white'
                            : statusState === 'OCCUPIED'
                            ? 'bg-amber-500 text-white'
                            : 'bg-slate-100 text-slate-500'
                        }\`}
                      >
                        {statusState === 'ASSIST'
                          ? 'BANTUAN'
                          : statusState === 'OCCUPIED'
                          ? \`\${activeTableOrders.length} AKTIF\`
                          : 'KOSONG'}
                      </span>
                    </div>

                    {statusState === 'ASSIST' && tableAssist && (
                      <p className="text-xs font-bold text-rose-700 truncate">
                        {tableAssist.customer_name.replace('🔔 BANTUAN: ', '')}
                      </p>
                    )}

                    {statusState === 'OCCUPIED' && (
                      <div className="text-xs text-slate-700 space-y-0.5">
                        <p className="font-bold truncate">{activeTableOrders[0].customer_name}</p>
                        <p className="text-[11px] text-slate-500">
                          {formatRupiah(
                            activeTableOrders.reduce((s, o) => s + o.total_amount, 0)
                          )}
                        </p>
                      </div>
                    )}

                    {statusState === 'EMPTY' && (
                      <p className="text-xs text-slate-400">Siap menerima pelanggan</p>
                    )}

                    <div className="pt-1 flex gap-1.5">
                      <Link
                        href={\`/order/\${num}\`}
                        target="_blank"
                        className="text-[11px] font-bold text-slate-600 hover:text-slate-900 underline"
                      >
                        Buka Layar Meja ↗
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= TAB 3: KELOLA MENU ================= */}
        {activeTab === 'menus' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleAddMenu}
              className="lg:col-span-4 p-6 bg-white rounded-2xl border border-slate-200 space-y-4 h-fit"
            >
              <h2 className="font-extrabold text-base">Tambah Menu Baru</h2>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Nama Menu</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Contoh: Es Kopi Pandan"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Kategori</label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as MenuItem['category'])}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="Coffee">Coffee</option>
                    <option value="Non-Coffee">Non-Coffee</option>
                    <option value="Food">Food</option>
                    <option value="Snack">Snack</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Harga (Rp)</label>
                  <input
                    type="number"
                    required
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    placeholder="25000"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Deskripsi</label>
                <input
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Deskripsi singkat menu..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  URL Gambar (Opsional)
                </label>
                <input
                  type="url"
                  value={newImg}
                  onChange={(e) => setNewImg(e.target.value)}
                  placeholder="https://images.unsplash.com/..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-purple-50/70 border border-purple-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsBestSeller}
                  onChange={(e) => setNewIsBestSeller(e.target.checked)}
                  className="w-4 h-4 accent-purple-600 rounded"
                />
                <span className="text-xs font-bold text-purple-900 flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 fill-purple-600 text-purple-600" /> Tandai sebagai Best Seller
                </span>
              </label>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Simpan Menu
              </button>
            </form>

            <div className="lg:col-span-8 space-y-3">
              {/* Pencarian & Filter Kategori Menu */}
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={menuSearch}
                    onChange={(e) => setMenuSearch(e.target.value)}
                    placeholder="Cari nama menu..."
                    className="w-full pl-9 pr-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div className="flex gap-1.5 overflow-x-auto">
                  {['All', 'Coffee', 'Non-Coffee', 'Food', 'Snack'].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setMenuCategoryFilter(cat)}
                      className={\`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition \${
                        menuCategoryFilter === cat
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                      }\`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {filteredAdminMenus.map((menu) => {
                const isBest = checkMenuBestSeller(menu);
                return (
                <div
                  key={menu.id}
                  className="p-4 bg-white rounded-2xl border border-slate-200 flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3.5">
                    <img
                      src={
                        menu.image_url ||
                        'https://placehold.co/100x100/e2e8f0/475569?text=Menu'
                      }
                      alt={menu.name}
                      className="w-14 h-14 rounded-xl object-cover bg-slate-100"
                    />
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-bold uppercase text-amber-700 bg-amber-50 px-2 py-0.5 rounded">
                          {menu.category}
                        </span>
                        {isBest && (
                          <span className="text-[10px] font-bold uppercase text-purple-700 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded">
                            ★ Best Seller
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-sm text-slate-900 mt-0.5">{menu.name}</h3>

                      {editingPriceId === menu.id ? (
                        <div className="flex items-center gap-1.5 mt-1">
                          <input
                            type="number"
                            value={editingPriceVal}
                            onChange={(e) => setEditingPriceVal(e.target.value)}
                            className="w-24 px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold"
                          />
                          <button
                            onClick={() => saveUpdatedPrice(menu.id)}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold"
                          >
                            Simpan
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <p className="text-xs font-extrabold text-slate-600">
                            {formatRupiah(menu.price)}
                          </p>
                          <button
                            onClick={() => {
                              setEditingPriceId(menu.id);
                              setEditingPriceVal(String(menu.price));
                            }}
                            title="Ubah Harga"
                            className="text-slate-400 hover:text-slate-700"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleMenuBestSeller(menu)}
                      title={isBest ? 'Hapus Badge Best Seller' : 'Jadikan Best Seller'}
                      className={\`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition \${
                        isBest
                          ? 'bg-purple-50 text-purple-700 border border-purple-200'
                          : 'bg-slate-50 text-slate-500 border border-slate-200 hover:text-purple-700'
                      }\`}
                    >
                      <Star className={\`w-3.5 h-3.5 \${isBest ? 'fill-purple-600 text-purple-600' : ''}\`} />
                      <span className="hidden sm:inline">Best</span>
                    </button>
                    <button
                      onClick={() => toggleMenuStock(menu)}
                      className={\`px-3 py-1.5 rounded-xl text-xs font-bold transition \${
                        menu.is_available
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }\`}
                    >
                      {menu.is_available ? 'Tersedia' : 'Stok Habis'}
                    </button>
                    <button
                      onClick={() => deleteMenu(menu.id)}
                      className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
              })}
            </div>
          </div>
        )}

        {/* ================= TAB 4: QR CODE GENERATOR ================= */}
        {activeTab === 'qr' && (
          <div className="max-w-md mx-auto p-6 bg-white rounded-3xl border border-slate-200 text-center space-y-5 shadow-xs">
            <div>
              <h2 className="font-extrabold text-lg text-slate-900">Generator QR Code Meja</h2>
              <p className="text-xs text-slate-500 mt-1">
                Masukkan nomor meja untuk membuat stiker QR Code siap cetak.
              </p>
            </div>

            <div className="text-left">
              <label className="block text-xs font-bold text-slate-700 mb-1">Nomor Meja</label>
              <input
                type="text"
                inputMode="numeric"
                value={qrTable}
                onChange={(e) => setQrTable(e.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\\d)/, ''))}
                placeholder="Ketik nomor meja (contoh: 20)"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 font-bold text-center text-base focus:outline-none focus:border-slate-900"
              />
            </div>

            <div
              ref={qrWrapperRef}
              className="p-6 bg-slate-50 rounded-2xl border border-slate-200 inline-flex flex-col items-center"
            >
              <QRCodeCanvas
                value={\`\${baseUrl}/order/\${activeQrTable}\`}
                size={200}
                bgColor="#ffffff"
                fgColor="#0f172a"
                level="H"
              />
              <span className="mt-3 font-extrabold text-sm text-slate-900">
                {qrTable ? \`MEJA #\${qrTable} — SCAN UNTUK PESAN\` : 'KETIK NOMOR MEJA DI ATAS'}
              </span>
              <span className="text-[11px] text-slate-400 mt-0.5 break-all">
                {qrTable ? \`\${baseUrl}/order/\${qrTable}\` : \`\${baseUrl}/order/...\`}
              </span>
            </div>

            <button
              type="button"
              disabled={!qrTable}
              onClick={downloadQrPng}
              className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center justify-center gap-2 transition"
            >
              <Download className="w-4 h-4" />{' '}
              {qrTable ? \`Download QR PNG (Meja #\${qrTable})\` : 'Download QR PNG'}
            </button>
          </div>
        )}
      </main>

      {/* Modal Konfirmasi Pembatalan Order */}
      {cancelTargetOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <Ban className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-slate-900">Batalkan Pesanan Ini?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Pesanan dari <strong>{cancelTargetOrder.customer_name}</strong> (Meja #{cancelTargetOrder.table_number}) senilai{' '}
                <strong>{formatRupiah(cancelTargetOrder.total_amount)}</strong> akan dihapus permanen.
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelTargetOrder(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Kembali
              </button>
              <button
                type="button"
                onClick={confirmCancelOrder}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
              >
                Ya, Batalkan Order
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Cetak Struk Kasir */}
      {printOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-xs rounded-3xl p-5 space-y-4 shadow-2xl font-mono text-xs text-slate-800">
            <div className="flex items-center justify-between border-b border-dashed border-slate-300 pb-3 font-sans">
              <div>
                <h3 className="font-extrabold text-sm text-slate-900">DAPURQR POS RECEIPT</h3>
                <p className="text-[11px] text-slate-500">Meja #{printOrder.table_number} • {printOrder.customer_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setPrintOrder(null)}
                className="w-7 h-7 rounded-full bg-slate-100 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 border-b border-dashed border-slate-300 pb-3">
              {printOrder.order_items?.map((item, idx) => (
                <div key={idx} className="flex justify-between">
                  <span>{item.quantity}x {item.menu_name}</span>
                  <span className="font-bold">{formatRupiah(item.subtotal)}</span>
                </div>
              ))}
            </div>

            <div className="flex justify-between text-sm font-extrabold text-slate-900">
              <span>TOTAL ({printOrder.payment_status})</span>
              <span>{formatRupiah(printOrder.total_amount)}</span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-sans font-bold flex items-center justify-center gap-1.5 transition"
              >
                <Printer className="w-4 h-4" /> Cetak Struk Sekarang
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
`;

const homePageCode = `'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { QrCode, ChefHat, Smartphone, Zap, ArrowRight, Globe } from 'lucide-react';

export default function HomePage() {
  const [lang, setLang] = useState<'id' | 'en'>('id');
  const [tableInput, setTableInput] = useState('');

  const copy = {
    id: {
      badge: 'Full-Stack Real-Time Web App',
      title: 'Pesan Menu Cafe dari Meja, Terhubung Langsung ke Dapur.',
      subtitle:
        'Sistem pemesanan mandiri berbasis QR Code meja tanpa perlu instal aplikasi atau daftar akun. Dilengkapi sinkronisasi real-time untuk Kasir dan Dapur.',
      tryCustomer: 'Simulasi Pelanggan',
      tableWord: 'Meja',
      openAdmin: 'Buka Dashboard Kasir & Dapur',
      feat1Title: 'Zero-Friction QR Order',
      feat1Desc: 'Scan QR meja, pilih menu, tambahkan catatan, dan bayar via QRIS atau Kasir dalam hitungan detik.',
      feat2Title: 'Real-Time Kitchen Sync',
      feat2Desc: 'Pesanan masuk otomatis muncul di layar dapur dan kasir tanpa refresh halaman menggunakan Supabase Realtime.',
      feat3Title: 'Auto QR Table Generator',
      feat3Desc: 'Buat dan unduh QR Code unik untuk setiap nomor meja kafe secara otomatis siap cetak.',
    },
    en: {
      badge: 'Full-Stack Real-Time Web App',
      title: 'Order Cafe Menus from Your Table, Synced Live to the Kitchen.',
      subtitle:
        'A frictionless QR table ordering platform requiring zero app downloads or sign-ups. Powered by real-time synchronization for Cashiers and Kitchen staff.',
      tryCustomer: 'Try Customer View',
      tableWord: 'Table',
      openAdmin: 'Open Cashier & Kitchen Dashboard',
      feat1Title: 'Zero-Friction QR Order',
      feat1Desc: 'Scan table QR, customize items, and pay via QRIS or Cashier counter in seconds.',
      feat2Title: 'Real-Time Kitchen Sync',
      feat2Desc: 'Incoming orders appear instantly on kitchen & cashier screens without page reloads via Supabase Realtime.',
      feat3Title: 'Auto QR Table Generator',
      feat3Desc: 'Generate and download print-ready QR Codes uniquely mapped to every cafe table number.',
    },
  }[lang];

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-slate-900 flex flex-col justify-between">
      <header className="border-b border-slate-200 bg-white/80 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <QrCode className="w-5 h-5" />
            </div>
            <span className="font-extrabold text-lg tracking-tight">DapurQR</span>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setLang(lang === 'id' ? 'en' : 'id')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold hover:bg-slate-100 transition"
            >
              <Globe className="w-3.5 h-3.5" />
              {lang === 'id' ? 'ID' : 'EN'}
            </button>
            <Link
              href="/admin"
              className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition"
            >
              Staff Dashboard
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-16">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold mb-6">
          <Zap className="w-3.5 h-3.5" />
          <span>{copy.badge}</span>
        </div>

        <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900 max-w-3xl leading-[1.15]">
          {copy.title}
        </h1>
        <p className="mt-4 text-base sm:text-lg text-slate-600 max-w-2xl leading-relaxed">
          {copy.subtitle}
        </p>

        <div className="mt-10 p-6 bg-white rounded-3xl border border-slate-200 shadow-sm max-w-2xl">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
            {lang === 'id' ? 'Pilih Nomor Meja Simulasi' : 'Select Simulation Table Number'}
          </label>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              inputMode="numeric"
              value={tableInput}
              onChange={(e) => setTableInput(e.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\\d)/, ''))}
              placeholder="No. Meja"
              className="w-full sm:w-32 px-4 py-3 rounded-xl border border-slate-300 font-bold text-center text-sm focus:outline-none focus:border-slate-900"
            />
            <Link
              href={\`/order/\${tableInput || '1'}\`}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold transition shadow-sm"
            >
              <Smartphone className="w-4 h-4" />
              {tableInput ? \`\${copy.tryCustomer} (\${copy.tableWord} \${tableInput})\` : copy.tryCustomer}
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between">
            <span className="text-xs text-slate-500">
              {lang === 'id'
                ? 'Buka dashboard di tab terpisah untuk melihat pesanan masuk real-time:'
                : 'Open dashboard in another tab to watch real-time incoming orders:'}
            </span>
            <Link
              href="/admin"
              target="_blank"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 hover:text-amber-600 transition"
            >
              <ChefHat className="w-4 h-4" />
              {copy.openAdmin} ↗
            </Link>
          </div>
        </div>

        <div className="grid md:grid-cols-3 gap-6 mt-14">
          <div className="p-6 bg-white rounded-2xl border border-slate-200">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center mb-4">
              <QrCode className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-base text-slate-900">{copy.feat1Title}</h3>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">{copy.feat1Desc}</p>
          </div>

          <div className="p-6 bg-white rounded-2xl border border-slate-200">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center mb-4">
              <ChefHat className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-base text-slate-900">{copy.feat2Title}</h3>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">{copy.feat2Desc}</p>
          </div>

          <div className="p-6 bg-white rounded-2xl border border-slate-200">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-900 flex items-center justify-center mb-4">
              <Zap className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-base text-slate-900">{copy.feat3Title}</h3>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">{copy.feat3Desc}</p>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 py-6 text-center text-xs text-slate-500">
        Built by <strong>Muhammad Qiyanu Fikkiya</strong> • Next.js + TypeScript + Supabase Realtime
      </footer>
    </div>
  );
}
`;

const updates = [
  { file: 'src/app/page.tsx', code: homePageCode },
  { file: 'src/app/order/[table]/page.tsx', code: customerPageCode },
  { file: 'src/app/admin/page.tsx', code: adminPageCode },
];

for (const item of updates) {
  const targetPath = path.join(process.cwd(), item.file);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, item.code, 'utf8');
  console.log('✅ Updated: ' + item.file);
}

console.log('\n🎉 Export Excel dengan Header Tebal + Semua Fitur berhasil diterapkan!');