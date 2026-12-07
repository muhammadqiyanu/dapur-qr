'use client';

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
  return desc.replace(BEST_SELLER_TAG, '').replace(/^s*•s*|s*•s*$/g, '').trim();
}

function OrderContent() {
  const params = useParams();
  const rawTable = Array.isArray(params?.table) ? params.table[0] : params?.table;
  const decodedTable = decodeURIComponent(String(rawTable || '1')).trim();
  const tableNumber = decodedTable.replace(/^0+(?=d)/, '') || '1';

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
      .channel(`table-orders-${tableNumber}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'orders',
          filter: `table_number=eq.${tableNumber}`,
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
    const activeTable = String(tableNumber || '1').trim().replace(/^0+(?=d)/, '') || '1';
    setHelpToast(`Mengirim "${requestLabel}" dari Meja #${activeTable} ke staf...`);

    try {
      const { error } = await supabase.from('orders').insert({
        table_number: activeTable,
        customer_name: `🔔 BANTUAN: ${requestLabel}`,
        payment_method: 'CASH',
        payment_status: 'PAID',
        order_status: 'PENDING',
        total_amount: 0,
      });

      if (error) throw error;
      setHelpToast(`✓ Permintaan "${requestLabel}" dari Meja #${activeTable} sudah masuk ke layar staf!`);
    } catch {
      setHelpToast(`Gagal mengirim panggilan dari Meja #${activeTable}. Coba lagi.`);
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
              ? `[Promo ${appliedPromo.code}: -${formatRupiah(discountAmount)}]`
              : '',
            index === 0 ? `[PB1 10%: +${formatRupiah(taxAmount)}]` : '',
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
                          className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                            ord.payment_status === 'PAID'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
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
              className={`px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition ${
                selectedCategory === cat
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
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
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                                isSelected
                                  ? 'bg-slate-900 text-white'
                                  : 'bg-white border border-slate-200 text-slate-600 hover:border-slate-400'
                              }`}
                            >
                              {isSelected ? `✓ ${tag}` : `+ ${tag}`}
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
                    className={`text-[11px] font-semibold ${
                      promoMsg.type === 'ok' ? 'text-emerald-700' : 'text-rose-600'
                    }`}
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
                    className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition ${
                      paymentMethod === 'QRIS'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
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
                    className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition ${
                      paymentMethod === 'CASH'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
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
                src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=DAPURQR-MEJA-${tableNumber}-${totalAmount}`}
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
