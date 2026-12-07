'use client';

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
  return String(val || '1').trim().replace(/^0+(?=d)/, '') || '1';
}

function formatElapsedSla(createdAt: string, nowMs: number) {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(createdAt).getTime()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  const label = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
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
                ? `🚨 Panggilan Bantuan dari Meja #${incoming.table_number}: ${incoming.customer_name.replace('🔔 BANTUAN: ', '')}!`
                : `Pesanan baru masuk dari Meja #${incoming.table_number} (${incoming.customer_name})!`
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
    const finalDesc = newIsBestSeller ? `${BEST_SELLER_TAG} • ${baseDesc}` : baseDesc;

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
      .replace(/^s*•s*|s*•s*$/g, '')
      .trim();
    const nextDesc = currentlyBest
      ? cleaned || 'Menu spesial DapurQR'
      : cleaned
      ? `${BEST_SELLER_TAG} • ${cleaned}`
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
    link.download = `QR-Meja-${activeQrTable}.png`;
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
          o.order_items?.map((i) => `${i.quantity}x ${i.menu_name}`).join(' | ') || '-';
        const formattedDate = new Date(o.created_at)
          .toLocaleString('id-ID', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
          .replace(',', '');

        return `<tr>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">#${o.id.slice(0, 8).toUpperCase()}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">${formattedDate}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">Meja #${o.table_number}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">${o.customer_name}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">${o.payment_method}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">${o.payment_status}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">${o.order_status}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;text-align:right;mso-number-format:'\#\,\#\#0';" x:num="${o.total_amount}">${o.total_amount}</td>
          <td style="border:1px solid #cbd5e1;padding:6px 10px;">${itemsText}</td>
        </tr>`;
      })
      .join('');

    const totalAllAmount = targetOrders.reduce((sum, o) => sum + o.total_amount, 0);
    const totalPaidAmount = targetOrders
      .filter((o) => o.payment_status === 'PAID')
      .reduce((sum, o) => sum + o.total_amount, 0);
    const lastDataRow = Math.max(2, targetOrders.length + 1);

    const tableHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head><meta charset="utf-8" /></head>
      <body>
        <table style="border-collapse:collapse;font-family:Calibri,sans-serif;font-size:11pt;">
          <thead>
            <tr>
              ${headers
                .map(
                  (h) =>
                    `<th style="border:1px solid #94a3b8;background-color:#0f172a;color:#ffffff;font-weight:bold;padding:8px 12px;text-align:left;">${h}</th>`
                )
                .join('')}
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
            <tr>
              <td colspan="7" style="border:1px solid #94a3b8;background-color:#f1f5f9;font-weight:bold;padding:8px 10px;text-align:right;">TOTAL SEMUA ORDER (${targetOrders.length} Transaksi)</td>
              <td style="border:1px solid #94a3b8;background-color:#f1f5f9;font-weight:bold;padding:8px 10px;text-align:right;mso-number-format:'\#\,\#\#0';" x:num="${totalAllAmount}" x:fmla="=SUM(H2:H${lastDataRow})">${totalAllAmount}</td>
              <td style="border:1px solid #94a3b8;background-color:#f1f5f9;padding:8px 10px;"></td>
            </tr>
            <tr>
              <td colspan="7" style="border:1px solid #94a3b8;background-color:#ecfdf5;color:#065f46;font-weight:bold;padding:8px 10px;text-align:right;">TOTAL OMSET BERSIH (STATUS PAID / LUNAS)</td>
              <td style="border:1px solid #94a3b8;background-color:#ecfdf5;color:#065f46;font-weight:bold;padding:8px 10px;text-align:right;mso-number-format:'\#\,\#\#0';" x:num="${totalPaidAmount}" x:fmla='=SUMIF(F2:F${lastDataRow},"PAID",H2:H${lastDataRow})'>${totalPaidAmount}</td>
              <td style="border:1px solid #94a3b8;background-color:#ecfdf5;padding:8px 10px;"></td>
            </tr>
          </tbody>
        </table>
      </body>
    </html>`;

    const blob = new Blob([tableHtml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const suffix = reportScope === 'TODAY' ? 'Hari-Ini' : 'Semua-Riwayat';
    link.download = `Laporan-Penjualan-DapurQR-${suffix}-${new Date().toISOString().slice(0, 10)}.xls`;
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
                className={`w-3.5 h-3.5 rounded-full transition ${
                  pinInput.length > idx ? 'bg-slate-900 scale-110' : 'bg-slate-200'
                }`}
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
                className={`p-2 rounded-xl border text-xs font-bold transition ${
                  soundEnabled
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-slate-100 border-slate-200 text-slate-400'
                }`}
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
              className={`hidden sm:inline-flex p-2 rounded-xl border text-xs font-bold transition ${
                soundEnabled
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-slate-100 border-slate-200 text-slate-400'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            {/* Navigation Tabs (Full Width Grid di HP, Inline di Desktop) */}
            <div className="grid grid-cols-4 sm:flex items-center gap-1 bg-slate-100 p-1 rounded-xl w-full sm:w-auto">
              <button
                onClick={() => setActiveTab('orders')}
                className={`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition ${
                  activeTab === 'orders' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                <ChefHat className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Order ({activeCount})</span>
              </button>
              <button
                onClick={() => setActiveTab('tables')}
                className={`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition ${
                  activeTab === 'tables' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Meja</span>
              </button>
              <button
                onClick={() => setActiveTab('menus')}
                className={`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition ${
                  activeTab === 'menus' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                <UtensilsCrossed className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Menu</span>
              </button>
              <button
                onClick={() => setActiveTab('qr')}
                className={`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition ${
                  activeTab === 'qr' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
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
                  className={`px-2 py-0.5 rounded-md transition ${
                    reportScope === 'TODAY' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  onClick={() => setReportScope('ALL')}
                  className={`px-2 py-0.5 rounded-md transition ${
                    reportScope === 'ALL' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }`}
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
                      style={{ width: `${item.pct}%` }}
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
                { key: 'ALL', label: `Semua (${foodOrders.length})` },
                { key: 'ACTIVE', label: `Perlu Diproses (${activeCount})` },
                {
                  key: 'UNPAID',
                  label: `Belum Bayar (${foodOrders.filter((o) => o.payment_status === 'UNPAID').length})`,
                },
                {
                  key: 'SERVED',
                  label: `Selesai (${foodOrders.filter((o) => o.order_status === 'SERVED').length})`,
                },
              ].map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setOrderFilter(tab.key as typeof orderFilter)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition ${
                    orderFilter === tab.key
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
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
                      className={`p-5 rounded-2xl border bg-white flex flex-col justify-between space-y-4 ${
                        !isActiveOrder
                          ? 'border-slate-200 opacity-75'
                          : sla.isLate
                          ? 'border-rose-400 ring-2 ring-rose-100 shadow-xs'
                          : 'border-slate-300 shadow-xs'
                      }`}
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
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-mono font-extrabold ${
                                  sla.isLate
                                    ? 'bg-rose-100 text-rose-700 animate-pulse'
                                    : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {sla.isLate && <AlertTriangle className="w-3 h-3" />}
                                {sla.label}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                                order.payment_status === 'PAID'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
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
                    className={`p-4 rounded-2xl border-2 transition space-y-2.5 ${
                      statusState === 'ASSIST'
                        ? 'bg-rose-50 border-rose-400'
                        : statusState === 'OCCUPIED'
                        ? 'bg-amber-50/70 border-amber-300'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-sm text-slate-900">Meja #{num}</span>
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                          statusState === 'ASSIST'
                            ? 'bg-rose-600 text-white'
                            : statusState === 'OCCUPIED'
                            ? 'bg-amber-500 text-white'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {statusState === 'ASSIST'
                          ? 'BANTUAN'
                          : statusState === 'OCCUPIED'
                          ? `${activeTableOrders.length} AKTIF`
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
                        href={`/order/${num}`}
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
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                        menuCategoryFilter === cat
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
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
                      className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition ${
                        isBest
                          ? 'bg-purple-50 text-purple-700 border border-purple-200'
                          : 'bg-slate-50 text-slate-500 border border-slate-200 hover:text-purple-700'
                      }`}
                    >
                      <Star className={`w-3.5 h-3.5 ${isBest ? 'fill-purple-600 text-purple-600' : ''}`} />
                      <span className="hidden sm:inline">Best</span>
                    </button>
                    <button
                      onClick={() => toggleMenuStock(menu)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                        menu.is_available
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}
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
                onChange={(e) => setQrTable(e.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, ''))}
                placeholder="Ketik nomor meja (contoh: 20)"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 font-bold text-center text-base focus:outline-none focus:border-slate-900"
              />
            </div>

            <div
              ref={qrWrapperRef}
              className="p-6 bg-slate-50 rounded-2xl border border-slate-200 inline-flex flex-col items-center"
            >
              <QRCodeCanvas
                value={`${baseUrl}/order/${activeQrTable}`}
                size={200}
                bgColor="#ffffff"
                fgColor="#0f172a"
                level="H"
              />
              <span className="mt-3 font-extrabold text-sm text-slate-900">
                {qrTable ? `MEJA #${qrTable} — SCAN UNTUK PESAN` : 'KETIK NOMOR MEJA DI ATAS'}
              </span>
              <span className="text-[11px] text-slate-400 mt-0.5 break-all">
                {qrTable ? `${baseUrl}/order/${qrTable}` : `${baseUrl}/order/...`}
              </span>
            </div>

            <button
              type="button"
              disabled={!qrTable}
              onClick={downloadQrPng}
              className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center justify-center gap-2 transition"
            >
              <Download className="w-4 h-4" />{' '}
              {qrTable ? `Download QR PNG (Meja #${qrTable})` : 'Download QR PNG'}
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
