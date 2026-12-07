'use client';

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
              onChange={(e) => setTableInput(e.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, ''))}
              placeholder="No. Meja"
              className="w-full sm:w-32 px-4 py-3 rounded-xl border border-slate-300 font-bold text-center text-sm focus:outline-none focus:border-slate-900"
            />
            <Link
              href={`/order/${tableInput || '1'}`}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold transition shadow-sm"
            >
              <Smartphone className="w-4 h-4" />
              {tableInput ? `${copy.tryCustomer} (${copy.tableWord} ${tableInput})` : copy.tryCustomer}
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
